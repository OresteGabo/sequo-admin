import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminOperationsWebSocketUrl, createAdminOperationsRealtime } from '../src/adminOperationsRealtime.ts'

const topic = '/topic/admin/operations/changes'

function fixture(t) {
  const sockets = []
  class Socket {
    static CONNECTING = 0
    static OPEN = 1
    static CLOSING = 2
    static CLOSED = 3
    readyState = Socket.CONNECTING
    sent = []

    constructor(url, protocol) {
      this.url = url
      this.protocol = protocol
      sockets.push(this)
    }

    open() {
      this.readyState = Socket.OPEN
      this.onopen?.({})
    }

    send(frame) {
      assert.equal(this.readyState, Socket.OPEN)
      this.sent.push(frame)
    }

    receive(data) {
      this.onmessage?.({ data })
    }

    close() {
      this.readyState = Socket.CLOSING
    }

    finishClose() {
      this.readyState = Socket.CLOSED
      this.onclose?.({})
    }
  }
  const browserWebSocket = globalThis.WebSocket
  globalThis.WebSocket = Socket
  t.after(() => { globalThis.WebSocket = browserWebSocket })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Math, 'random', () => 0)
  let bearer = 'fixture-token'
  const subscribed = []
  const disconnected = []
  const changes = []
  const realtime = createAdminOperationsRealtime({
    url: 'wss://api.sequoservice.com/ws',
    token: () => bearer,
    onSubscribed: () => subscribed.push(sockets.length),
    onDisconnected: () => disconnected.push(sockets.length),
    onAreas: areas => changes.push(areas),
  })
  return { sockets, changes, subscribed, disconnected, realtime, setBearer: value => { bearer = value } }
}

function message(body, destination = topic, subscription = 'admin-operations') {
  return `MESSAGE\ndestination:${destination}\nsubscription:${subscription}\n\n${JSON.stringify(body)}\0`
}

const connected = 'CONNECTED\nversion:1.2\n\n\0'

test('the WebSocket uses the configured API origin and the fixed upgrade path', () => {
  const origin = 'https://admin.sequoservice.com'
  assert.equal(adminOperationsWebSocketUrl('https://api.sequoservice.com?ignored=true', origin),
    'wss://api.sequoservice.com/ws')
  assert.equal(adminOperationsWebSocketUrl('', 'http://127.0.0.1:8080'), 'ws://127.0.0.1:8080/ws')
  assert.equal(adminOperationsWebSocketUrl('https://user:pass@api.sequoservice.com', origin), null)
  assert.equal(adminOperationsWebSocketUrl('file:///tmp/api', origin), null)
})

test('the client sends a bearer via CONNECT and accepts only valid changes after subscribing', t => {
  const { sockets, changes, subscribed, realtime } = fixture(t)
  realtime.start()
  realtime.start()
  assert.equal(sockets.length, 1)
  const [socket] = sockets
  assert.equal(socket.url, 'wss://api.sequoservice.com/ws')
  assert.equal(socket.protocol, 'v12.stomp')
  socket.open()
  assert.match(socket.sent[0], /^CONNECT\n.*\n.*\nAuthorization:Bearer fixture-token\n\n\0$/)
  socket.receive(message({ version: 1, areas: ['ORDERS'] }))
  assert.deepEqual(changes, [])
  socket.receive(connected)
  socket.receive(connected)
  assert.deepEqual(subscribed, [1])
  assert.equal(socket.sent[1], `SUBSCRIBE\nid:admin-operations\ndestination:${topic}\nack:auto\n\n\0`)
  assert.equal(socket.sent.length, 2)

  socket.receive(message({ version: 2, areas: ['ORDERS'] }))
  socket.receive(message({ version: 1, areas: [] }))
  socket.receive(message({ version: 1, areas: ['UNKNOWN'] }))
  socket.receive(message({ version: 1, areas: ['ORDERS'], other: 'ignored' }))
  socket.receive(message({ version: 1, areas: ['ORDERS'] }, '/topic/other'))
  socket.receive(message({ version: 1, areas: ['ORDERS'] }, topic, 'other-subscription'))
  assert.deepEqual(changes, [])

  const payload = message({ version: 1, areas: ['LOCKERS', 'ORDERS', 'LOCKERS'] })
  socket.receive('\n' + payload.slice(0, -1))
  assert.deepEqual(changes, [])
  socket.receive(new TextEncoder().encode('\0' + message({ version: 1, areas: ['DASHBOARD'] })).buffer)
  assert.deepEqual(changes, [['LOCKERS', 'ORDERS'], ['DASHBOARD']])
  realtime.stop()
  assert.equal(socket.sent.at(-1), 'UNSUBSCRIBE\nid:admin-operations\n\n\0')
  assert.equal(socket.readyState, 2)
})

test('reconnect waits for the old socket to close and uses the latest bearer', t => {
  const { sockets, changes, subscribed, disconnected, realtime, setBearer } = fixture(t)
  realtime.start()
  const [old] = sockets
  old.open()
  old.receive(connected)
  const lateMessage = old.onmessage
  const lateError = old.onerror
  setBearer('rotated-token')
  realtime.reconnect()
  realtime.stop()
  realtime.start()
  assert.equal(sockets.length, 1)
  lateMessage({ data: message({ version: 1, areas: ['DELIVERIES'] }) })
  lateError({})
  assert.deepEqual(changes, [])
  assert.deepEqual(disconnected, [1])
  old.finishClose()
  assert.equal(sockets.length, 2)
  const [, next] = sockets
  next.open()
  assert.match(next.sent[0], /Authorization:Bearer rotated-token/)
  next.receive(connected)
  assert.deepEqual(subscribed, [1, 2])
  realtime.stop()
  assert.deepEqual(disconnected, [1, 2])
  next.finishClose()
  t.mock.timers.tick(60_000)
  assert.equal(sockets.length, 2)
})

test('a silent handshake disconnects and retries with backoff until stopped', t => {
  const { sockets, disconnected, realtime } = fixture(t)
  realtime.start()
  const [first] = sockets
  first.open()
  t.mock.timers.tick(8_000)
  assert.equal(first.readyState, 2)
  first.finishClose()
  t.mock.timers.tick(799)
  assert.equal(sockets.length, 1)
  t.mock.timers.tick(1)
  assert.equal(sockets.length, 2)

  sockets[1].finishClose()
  t.mock.timers.tick(1_599)
  assert.equal(sockets.length, 2)
  t.mock.timers.tick(1)
  sockets[2].finishClose()
  realtime.stop()
  t.mock.timers.tick(60_000)
  assert.equal(sockets.length, 3)
  assert.deepEqual(disconnected, [])
})

test('a broker error and a remote close each report a disconnected subscription once', t => {
  const { sockets, subscribed, disconnected, realtime } = fixture(t)
  realtime.start()
  const [first] = sockets
  first.open()
  first.receive(connected)
  first.receive('ERROR\n\n\0')
  assert.deepEqual(disconnected, [1])
  first.finishClose()
  t.mock.timers.tick(800)
  const [, next] = sockets
  next.open()
  next.receive(connected)
  assert.deepEqual(subscribed, [1, 2])
  next.finishClose()
  realtime.stop()
  assert.deepEqual(disconnected, [1, 2])
})
