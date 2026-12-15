import { pollDelay } from './adminPolling.ts'

const Topic = '/topic/admin/operations/changes'
const Subscription = 'admin-operations'
const NotificationQueue = '/user/queue/admin-notification-changes'
const NotificationSubscription = 'admin-notifications'
const HandshakeTimeoutMs = 8_000
const MaxPendingFrameLength = 8_192
const ReconnectBaseMs = 1_000
const ReconnectMaxMs = 30_000
export type AdminOperationsArea = 'ORDERS' | 'DELIVERIES' | 'LOCKERS' | 'DASHBOARD'
const knownAreas: readonly AdminOperationsArea[] = ['ORDERS', 'DELIVERIES', 'LOCKERS', 'DASHBOARD']

type Options = {
  url: string
  token: () => string
  onSubscribed: () => void
  onDisconnected?: () => void
  onAreas: (areas: readonly AdminOperationsArea[]) => void
  notificationsAvailable?: () => boolean
  onNotificationsChanged?: () => void
}

export function adminOperationsWebSocketUrl(apiBaseUrl: string, origin: string): string | null {
  try {
    const url = new URL('/ws', new URL(apiBaseUrl, origin))
    if (url.username || url.password) return null
    if (url.protocol === 'https:') url.protocol = 'wss:'
    else if (url.protocol === 'http:') url.protocol = 'ws:'
    else return null
    return url.href
  } catch {
    return null
  }
}

function isArea(area: unknown): area is AdminOperationsArea {
  return knownAreas.some(known => known === area)
}

function affectedAreas(body: string): AdminOperationsArea[] | undefined {
  try {
    const message = JSON.parse(body) as { version?: unknown; areas?: unknown } | null
    const areas = message?.areas
    if (message?.version !== 1 || Object.keys(message).length !== 2 ||
        !Array.isArray(areas) || !areas.length || !areas.every(isArea)) return undefined
    return [...new Set(areas)]
  } catch {
    return undefined
  }
}

function isNotificationChange(body: string): boolean {
  try {
    const message = JSON.parse(body) as { version?: unknown } | null
    return message?.version === 1 && Object.keys(message).length === 1
  } catch {
    return false
  }
}

function parseFrame(source: string) {
  const boundary = /\r?\n\r?\n/.exec(source)
  if (!boundary) return undefined
  const [command, ...lines] = source.slice(0, boundary.index).split(/\r?\n/)
  const headers = new Map<string, string>()
  for (const line of lines) {
    const colon = line.indexOf(':')
    if (colon < 1) return undefined
    const name = line.slice(0, colon)
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1))
  }
  return { command, headers, body: source.slice(boundary.index + boundary[0].length) }
}

export function createAdminOperationsRealtime({
  url, token, onSubscribed, onDisconnected, onAreas, notificationsAvailable, onNotificationsChanged,
}: Options) {
  let running = false
  let socket: WebSocket | undefined
  let closingSocket: WebSocket | undefined
  let subscribed = false
  let notificationsSubscribed = false
  let failures = 0
  let handshakeTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  const decoder = new TextDecoder()

  function closeSocket() {
    clearTimeout(handshakeTimer)
    const previous = socket
    socket = undefined
    if (!previous) return
    const hadSubscription = subscribed
    subscribed = false
    const hadNotificationSubscription = notificationsSubscribed
    notificationsSubscribed = false
    previous.onopen = previous.onmessage = previous.onerror = previous.onclose = null
    if (previous.readyState === WebSocket.OPEN && hadSubscription) {
      try {
        previous.send(`UNSUBSCRIBE\nid:${Subscription}\n\n\0`)
        if (hadNotificationSubscription) previous.send(`UNSUBSCRIBE\nid:${NotificationSubscription}\n\n\0`)
      } catch {
        // Closing the connection also removes its subscription at the broker.
      }
    }
    if (previous.readyState !== WebSocket.CLOSED) {
      closingSocket = previous
      previous.onclose = () => {
        if (closingSocket !== previous) return
        closingSocket = undefined
        previous.onclose = null
        connect()
      }
      previous.close()
    }
    if (hadSubscription) onDisconnected?.()
  }

  function scheduleReconnect() {
    if (!running || reconnectTimer !== undefined) return
    const delay = pollDelay(ReconnectBaseMs, ReconnectMaxMs, failures++)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      connect()
    }, delay * (0.8 + Math.random() * 0.2))
  }

  function subscribeToNotifications() {
    if (!socket || !subscribed || notificationsSubscribed || !notificationsAvailable?.()) return false
    try {
      socket.send(`SUBSCRIBE\nid:${NotificationSubscription}\ndestination:${NotificationQueue}\nack:auto\n\n\0`)
      notificationsSubscribed = true
      return true
    } catch {
      scheduleReconnect()
      closeSocket()
      return false
    }
  }

  function connect() {
    if (!running || socket || closingSocket || reconnectTimer !== undefined) return
    const bearer = token()
    if (!bearer || /[\r\n\0]/.test(bearer)) return

    let connection: WebSocket
    try {
      connection = new WebSocket(url, 'v12.stomp')
    } catch {
      scheduleReconnect()
      return
    }
    socket = connection
    connection.binaryType = 'arraybuffer'
    let pending = ''
    const fail = () => {
      if (socket !== connection) return
      scheduleReconnect()
      closeSocket()
    }
    handshakeTimer = setTimeout(fail, HandshakeTimeoutMs)
    connection.onerror = connection.onclose = fail
    connection.onopen = () => {
      if (socket !== connection) return
      connection.onopen = null
      try {
        connection.send(`CONNECT\naccept-version:1.2\nhost:${new URL(url).hostname}\nAuthorization:Bearer ${bearer}\n\n\0`)
      } catch {
        fail()
      }
    }
    connection.onmessage = ({ data }) => {
      if (socket !== connection) return
      const text = typeof data === 'string' ? data : data instanceof ArrayBuffer ? decoder.decode(data) : ''
      pending += text
      if (pending.length > MaxPendingFrameLength) {
        fail()
        return
      }
      let end = pending.indexOf('\0')
      while (end !== -1 && socket === connection) {
        const frame = parseFrame(pending.slice(0, end).replace(/^[\r\n]+/, ''))
        pending = pending.slice(end + 1)
        end = pending.indexOf('\0')
        if (!frame) continue
        if (frame.command === 'ERROR') {
          fail()
          return
        }
        if (frame.command === 'CONNECTED' && !subscribed && frame.headers.get('version') === '1.2') {
          try {
            connection.send(`SUBSCRIBE\nid:${Subscription}\ndestination:${Topic}\nack:auto\n\n\0`)
          } catch {
            fail()
            return
          }
          clearTimeout(handshakeTimer)
          failures = 0
          subscribed = true
          subscribeToNotifications()
          if (socket === connection) onSubscribed()
        }
        if (frame.command === 'MESSAGE' && subscribed && frame.headers.get('destination') === Topic &&
            frame.headers.get('subscription') === Subscription) {
          const areas = affectedAreas(frame.body)
          if (areas) onAreas(areas)
        }
        if (frame.command === 'MESSAGE' && notificationsSubscribed && frame.headers.get('destination') === NotificationQueue &&
            frame.headers.get('subscription') === NotificationSubscription && isNotificationChange(frame.body)) {
          onNotificationsChanged?.()
        }
      }
      // The simple broker can send standalone line breaks between complete frames.
      pending = pending.replace(/^[\r\n]+/, '')
    }
  }

  function resetConnection() {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    failures = 0
    closeSocket()
  }

  return {
    subscribeToNotifications,
    start() {
      if (running) return
      running = true
      connect()
    },
    stop() {
      running = false
      resetConnection()
    },
    reconnect() {
      if (!running) return
      resetConnection()
      connect()
    },
  }
}
