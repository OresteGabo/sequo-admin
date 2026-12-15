import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminOperationsWebSocketUrl, createAdminOperationsRealtime } from '../src/adminOperationsRealtime.ts'

const topic = '/topic/admin/operations/changes'
const notificationQueue = '/user/queue/admin-notification-changes'
const partnerApplicationsTopic = '/topic/admin/partner-applications/changes'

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
  let notificationsAvailable = false
  let partnerApplicationChangesAvailable = false
  const notificationChanges = []
  const partnerApplicationChanges = []
  const subscribed = []
  const disconnected = []
  const changes = []
  const realtime = createAdminOperationsRealtime({
    url: 'wss://api.sequoservice.com/ws',
    token: () => bearer,
    onSubscribed: () => subscribed.push(sockets.length),
    onDisconnected: () => disconnected.push(sockets.length),
    onAreas: areas => changes.push(areas),
    notificationsAvailable: () => notificationsAvailable,
    onNotificationsChanged: () => notificationChanges.push(sockets.length),
    partnerApplicationChangesAvailable: () => partnerApplicationChangesAvailable,
    onPartnerApplicationsChanged: kinds => partnerApplicationChanges.push(kinds),
  })
  return {
    sockets, changes, notificationChanges, partnerApplicationChanges, subscribed, disconnected, realtime,
    setBearer: value => { bearer = value },
    enableNotifications: () => { notificationsAvailable = true },
    enablePartnerApplicationChanges: () => { partnerApplicationChangesAvailable = true },
  }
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

test('private inbox hints use the existing connection after the API reports support', t => {
  const { sockets, changes, notificationChanges, realtime, enableNotifications } = fixture(t)
  const hint = message({ version: 1 }, notificationQueue, 'admin-notifications')
  realtime.start()
  const [socket] = sockets
  socket.open()
  socket.receive(connected)
  assert.equal(realtime.subscribeToNotifications(), false)
  socket.receive(hint)
  assert.deepEqual(notificationChanges, [])

  enableNotifications()
  assert.equal(realtime.subscribeToNotifications(), true)
  assert.equal(realtime.subscribeToNotifications(), false)
  assert.equal(sockets.length, 1)
  assert.equal(socket.sent[2],
    `SUBSCRIBE\nid:admin-notifications\ndestination:${notificationQueue}\nack:auto\n\n\0`)
  socket.receive(message({ version: 1 }, topic, 'admin-notifications'))
  socket.receive(message({ version: 1 }, notificationQueue, 'admin-operations'))
  socket.receive(message({ version: 1, title: 'Private data' }, notificationQueue, 'admin-notifications'))
  socket.receive(message({ version: 2 }, notificationQueue, 'admin-notifications'))
  assert.deepEqual(notificationChanges, [])

  socket.receive(hint)
  socket.receive(message({ version: 1, areas: ['ORDERS'] }))
  assert.deepEqual(notificationChanges, [1])
  assert.deepEqual(changes, [['ORDERS']])
  realtime.reconnect()
  assert.deepEqual(socket.sent.slice(-2), [
    'UNSUBSCRIBE\nid:admin-operations\n\n\0',
    'UNSUBSCRIBE\nid:admin-notifications\n\n\0',
  ])
  socket.finishClose()
  const [, reconnected] = sockets
  reconnected.open()
  reconnected.receive(connected)
  assert.equal(reconnected.sent[2], socket.sent[2])
  reconnected.receive(hint)
  assert.deepEqual(notificationChanges, [1, 2])
  realtime.stop()
  reconnected.finishClose()
})

test('application hints use the shared socket only after staff capability is available', t => {
  const {
    sockets, realtime, changes, partnerApplicationChanges, enablePartnerApplicationChanges, enableNotifications,
  } = fixture(t)
  const subscription = 'admin-partner-applications'
  const hint = message({ version: 1, kinds: ['VENDOR', 'VENDOR', 'RIDER', 'HUB'] }, partnerApplicationsTopic, subscription)
  realtime.start()
  const [socket] = sockets
  socket.open()
  socket.receive(connected)
  assert.equal(realtime.subscribeToPartnerApplications(), false)
  socket.receive(hint)
  assert.deepEqual(partnerApplicationChanges, [])

  enableNotifications()
  enablePartnerApplicationChanges()
  assert.equal(realtime.subscribeToNotifications(), true)
  assert.equal(realtime.subscribeToPartnerApplications(), true)
  assert.equal(realtime.subscribeToPartnerApplications(), false)
  assert.equal(sockets.length, 1)
  assert.equal(socket.sent[3],
    `SUBSCRIBE\nid:${subscription}\ndestination:${partnerApplicationsTopic}\nack:auto\n\n\0`)
  socket.receive(message({ version: 1, kinds: ['VENDOR'], applicationId: 'private' }, partnerApplicationsTopic, subscription))
  socket.receive(message({ version: 1, kinds: [] }, partnerApplicationsTopic, subscription))
  socket.receive(message({ version: 1, kinds: ['VENDOR', 'UNKNOWN'] }, partnerApplicationsTopic, subscription))
  socket.receive(message({ version: 1, kinds: ['VENDOR'] }, topic, subscription))
  socket.receive(message({ version: 1, kinds: ['VENDOR'] }, partnerApplicationsTopic, 'admin-operations'))
  assert.deepEqual(partnerApplicationChanges, [])

  socket.receive(hint)
  assert.deepEqual(partnerApplicationChanges, [['VENDOR', 'RIDER', 'HUB']])
  assert.deepEqual(changes, [])
  realtime.reconnect()
  assert.equal(socket.sent.at(-1), `UNSUBSCRIBE\nid:${subscription}\n\n\0`)
  socket.finishClose()

  const [, reconnected] = sockets
  reconnected.open()
  reconnected.receive(connected)
  assert.equal(reconnected.sent[3], socket.sent[3])
  reconnected.receive(hint)
  assert.deepEqual(partnerApplicationChanges, [['VENDOR', 'RIDER', 'HUB'], ['VENDOR', 'RIDER', 'HUB']])
  realtime.stop()
  reconnected.finishClose()
})
