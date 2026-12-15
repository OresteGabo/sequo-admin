import { pollDelay } from './adminPolling.ts'
import { partnerKinds, type PartnerKind } from './partnerOnboarding.ts'

const Topic = '/topic/admin/operations/changes'
const Subscription = 'admin-operations'
const NotificationQueue = '/user/queue/admin-notification-changes'
const NotificationSubscription = 'admin-notifications'
const PartnerApplicationsTopic = '/topic/admin/partner-applications/changes'
const PartnerApplicationsSubscription = 'admin-partner-applications'
const HandshakeTimeoutMs = 8_000
const MaxPendingFrameLength = 8_192
const ReconnectBaseMs = 1_000
const ReconnectMaxMs = 30_000
const HeartbeatIntervalMs = 15_000
const HeartbeatGraceMs = 5_000
export const adminOperationsAreas = [
  'ORDERS', 'DELIVERIES', 'LOCKERS', 'DASHBOARD', 'RETURNS', 'MERCHANTS', 'CATALOG', 'USERS', 'PAYMENTS',
  'COMMISSIONS', 'NEGOTIATIONS', 'COOPERATIVES', 'BENEFITS', 'AUDIT', 'SETTINGS', 'NOTIFICATION_OUTBOX',
] as const
export type AdminOperationsArea = typeof adminOperationsAreas[number]

type Options = {
  url: string
  token: () => string
  onSubscribed: () => void
  onDisconnected?: () => void
  isVisible?: () => boolean
  onAreas: (areas: readonly AdminOperationsArea[]) => void
  notificationsAvailable?: () => boolean
  onNotificationsChanged?: () => void
  partnerApplicationChangesAvailable?: () => boolean
  onPartnerApplicationsChanged?: (kinds: readonly PartnerKind[]) => void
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
  return adminOperationsAreas.some(known => known === area)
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

function affectedPartnerKinds(body: string): PartnerKind[] | undefined {
  try {
    const message = JSON.parse(body) as { version?: unknown; kinds?: unknown } | null
    const kinds = message?.kinds
    if (message?.version !== 1 || Object.keys(message).length !== 2 ||
        !Array.isArray(kinds) || !kinds.length || !kinds.every(kind => partnerKinds.includes(kind))) return undefined
    return [...new Set<PartnerKind>(kinds)]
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

function readHeartbeat(value: string | undefined) {
  if (!value || !/^\d{1,9},\d{1,9}$/.test(value)) return [0, 0] as const
  const [send, receive] = value.split(',').map(Number)
  return [send ?? 0, receive ?? 0] as const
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
  url, token, onSubscribed, onDisconnected, isVisible, onAreas, notificationsAvailable, onNotificationsChanged,
  partnerApplicationChangesAvailable, onPartnerApplicationsChanged,
}: Options) {
  let running = false
  let socket: WebSocket | undefined
  let closingSocket: WebSocket | undefined
  let subscribed = false
  const optionalSubscriptions = new Set<string>()
  let failures = 0
  let handshakeTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let sendHeartbeatTimer: ReturnType<typeof setTimeout> | undefined
  let receiveHeartbeatTimer: ReturnType<typeof setTimeout> | undefined
  let resetHeartbeatDeadline: (() => void) | undefined
  const decoder = new TextDecoder()

  function closeSocket() {
    clearTimeout(handshakeTimer)
    clearTimeout(sendHeartbeatTimer)
    clearTimeout(receiveHeartbeatTimer)
    resetHeartbeatDeadline = undefined
    const previous = socket
    socket = undefined
    if (!previous) return
    const hadSubscription = subscribed
    subscribed = false
    previous.onopen = previous.onmessage = previous.onerror = previous.onclose = null
    if (previous.readyState === WebSocket.OPEN && hadSubscription) {
      try {
        previous.send(`UNSUBSCRIBE\nid:${Subscription}\n\n\0`)
        for (const id of optionalSubscriptions) previous.send(`UNSUBSCRIBE\nid:${id}\n\n\0`)
      } catch {
        // Closing the connection also removes its subscription at the broker.
      }
    }
    optionalSubscriptions.clear()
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

  function subscribeOptional(id: string, destination: string) {
    if (!socket || !subscribed || optionalSubscriptions.has(id)) return false
    try {
      socket.send(`SUBSCRIBE\nid:${id}\ndestination:${destination}\nack:auto\n\n\0`)
      optionalSubscriptions.add(id)
      return true
    } catch {
      scheduleReconnect()
      closeSocket()
      return false
    }
  }

  function subscribeToNotifications() {
    return Boolean(notificationsAvailable?.() && subscribeOptional(NotificationSubscription, NotificationQueue))
  }

  function subscribeToPartnerApplications() {
    return Boolean(partnerApplicationChangesAvailable?.() &&
      subscribeOptional(PartnerApplicationsSubscription, PartnerApplicationsTopic))
  }

  function negotiateHeartbeat(connection: WebSocket, value: string | undefined, fail: () => void) {
    const [serverSend, serverReceive] = readHeartbeat(value)
    if (serverReceive) {
      const interval = Math.max(serverReceive, HeartbeatIntervalMs)
      const send = () => {
        if (socket !== connection) return
        try {
          connection.send('\n')
          sendHeartbeatTimer = setTimeout(send, interval)
        } catch {
          fail()
        }
      }
      sendHeartbeatTimer = setTimeout(send, interval)
    }
    if (serverSend) {
      const timeout = Math.max(serverSend, HeartbeatIntervalMs) * 2 + HeartbeatGraceMs
      const reset = () => {
        clearTimeout(receiveHeartbeatTimer)
        receiveHeartbeatTimer = setTimeout(() => {
          if (socket !== connection) return
          if (isVisible?.() === false) reset()
          else fail()
        }, timeout)
      }
      resetHeartbeatDeadline = reset
      reset()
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
        connection.send(`CONNECT\naccept-version:1.2\nhost:${new URL(url).hostname}\nheart-beat:${HeartbeatIntervalMs},${HeartbeatIntervalMs}\nAuthorization:Bearer ${bearer}\n\n\0`)
      } catch {
        fail()
      }
    }
    connection.onmessage = ({ data }) => {
      if (socket !== connection) return
      const text = typeof data === 'string' ? data : data instanceof ArrayBuffer ? decoder.decode(data) : ''
      if (text) resetHeartbeatDeadline?.()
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
          negotiateHeartbeat(connection, frame.headers.get('heart-beat'), fail)
          subscribeToNotifications()
          subscribeToPartnerApplications()
          if (socket === connection) onSubscribed()
        }
        if (frame.command === 'MESSAGE' && subscribed && frame.headers.get('destination') === Topic &&
            frame.headers.get('subscription') === Subscription) {
          const areas = affectedAreas(frame.body)
          if (areas) onAreas(areas)
        }
        if (frame.command === 'MESSAGE' && optionalSubscriptions.has(NotificationSubscription) && frame.headers.get('destination') === NotificationQueue &&
            frame.headers.get('subscription') === NotificationSubscription && isNotificationChange(frame.body)) {
          onNotificationsChanged?.()
        }
        if (frame.command === 'MESSAGE' && optionalSubscriptions.has(PartnerApplicationsSubscription) &&
            frame.headers.get('destination') === PartnerApplicationsTopic && frame.headers.get('subscription') === PartnerApplicationsSubscription) {
          const kinds = affectedPartnerKinds(frame.body)
          if (kinds) onPartnerApplicationsChanged?.(kinds)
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
    subscribeToPartnerApplications,
    resumeHeartbeat() {
      resetHeartbeatDeadline?.()
    },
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
