/* Isolated Chrome sessions against a loopback HTTP and STOMP fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { WebSocketServer } = require('ws')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const topic = '/topic/admin/operations/changes'
const notificationQueue = '/user/queue/admin-notification-changes'
const partnerApplicationsTopic = '/topic/admin/partner-applications/changes'
const partnerApplicationsPath = '/api/admin/web/partner-applications'
const pendingCountsPath = `${partnerApplicationsPath}/pending-counts`
const reviewerToken = 'fixture-live-staff-manager'
const ownerToken = 'fixture-live-owner'
const reviewerTokens = new Set([reviewerToken, ownerToken])
const unreadCountPath = '/api/admin/web/notifications/unread-count'
const attentionCountPath = '/api/admin/web/orders/attention-count'
const sendTestPath = '/api/admin/web/notifications/test'
const inboxPath = '/api/notifications/inbox'
const observerToken = 'fixture-live-observer'
const authorToken = 'fixture-live-author'
const tokens = new Set([observerToken, authorToken, ...reviewerTokens])
const notifications = new Map()
const inspectionCountPath = '/api/admin/web/returns/inspection-count'
const catalogPath = '/api/admin/web/catalog/listings'
const relaySitesPath = '/api/admin/web/relay-sites'
const relaySiteId = 'fixture-locker-hub'
const relaySetupPath = `${relaySitesPath}/${relaySiteId}/setup`
const relayOverduePath = '/api/relay/parcels/overdue'
const overdueParcelReference = encodeReference('PARCEL', '000045')
let overdueParcelAt = 0
const fixtureTimestamp = '2026-03-05T13:00:00Z'
const relaySite = {
  id: relaySiteId, name: 'Fixture locker hub', status: 'ACTIVE', operatorUserId: null,
  latitude: null, longitude: null, city: 'Lomé', neighborhood: null, landmark: null,
  updatedAt: fixtureTimestamp, lockerCounts: { available: 1, occupied: 0, broken: 0, paused: 0 },
}
const relayGrid = { id: 'fixture-grid', relayPointId: relaySiteId, gridCode: 'GRID-01', label: 'Fixture grid', active: true, updatedAt: fixtureTimestamp }
const relayLocker = {
  id: 'fixture-locker', lockerCode: 'A01', relayPointId: relaySiteId, relayLockerGridId: relayGrid.id,
  status: 'AVAILABLE', hasRecordedCustody: false, acceptsDeposits: true, updatedAt: fixtureTimestamp,
}
let scheduledPricingAt = 0
const coverageToken = 'fixture-workspace-coverage'
tokens.add(coverageToken)
let inspectionCount = 0
let rejectedRead
const workspaceCoverage = [
  { page: 'dashboard', areas: ['DASHBOARD'], reads: ['/api/admin/web/overview', '/api/admin/monitoring/operations'] },
  { page: 'relay', areas: ['LOCKERS'], reads: [relaySitesPath, attentionCountPath] },
  { page: 'orders', areas: ['ORDERS'], reads: ['/api/admin/web/orders/queue', attentionCountPath] },
  { page: 'returns', areas: ['RETURNS'], reads: ['/api/returns', inspectionCountPath] },
  { page: 'merchants', areas: ['MERCHANTS'], reads: ['/api/admin/web/merchants/search'] },
  { page: 'catalog', areas: ['CATALOG'], reads: [catalogPath], prepare: 'catalog' },
  { page: 'users', areas: ['USERS'], reads: ['/api/admin/web/users/search'] },
  { page: 'payments', areas: ['PAYMENTS'], reads: ['/api/admin/web/payments'] },
  { page: 'commissions', areas: ['COMMISSIONS'], reads: ['/api/admin/web/commissions'] },
  { page: 'negotiations', areas: ['NEGOTIATIONS'], reads: ['/api/admin/web/bargaining-threads'] },
  { page: 'cooperatives', areas: ['COOPERATIVES'], reads: ['/api/admin/cooperatives'] },
  { page: 'benefits', areas: ['BENEFITS'], reads: ['/api/subscriptions/plans'] },
  { page: 'audit', areas: ['AUDIT'], reads: ['/api/admin/web/activity'] },
  { page: 'settings', areas: ['SETTINGS'], reads: ['/api/admin/web/delivery-pricing', '/api/admin/web/business-parameters'] },
  { page: 'notifications', areas: ['NOTIFICATION_OUTBOX'], reads: ['/api/admin/web/notification-outbox'], prepare: 'outbox' },
]
const emptyDirectory = { items: [], page: 0, limit: 50, hasNext: false }
const workspaceResponses = new Map([
  ['/api/admin/web/orders', []],
  [attentionCountPath, { attentionCount: 0, evaluatedAt: fixtureTimestamp, nextDeadlineAt: null }],
  ['/api/admin/web/orders/queue', { rows: [], page: 0, pageSize: 50, total: 0, pendingCount: 0, attentionCount: 0, evaluatedAt: fixtureTimestamp, nextDeadlineAt: null }],
  ['/api/admin/web/overview', {}],
  ['/api/admin/monitoring/operations', {}],
  ['/api/returns', []],
  ['/api/admin/web/users/search', emptyDirectory],
  [catalogPath, emptyDirectory],
  ['/api/admin/web/payments', { checkouts: [], webhookEvents: [], merchantPayouts: [] }],
  ['/api/admin/web/commissions', { defaultRateBps: 1500, overrides: [] }],
  ['/api/admin/web/bargaining-threads', []],
  ['/api/subscriptions/plans', []],
  ['/api/admin/web/activity', []],
  ['/api/admin/web/notification-outbox', []],
  ['/api/admin/web/delivery-pricing', {
    active: { minimumDeliveryFeeCfa: 700, extraKmFeeCfa: 100, includedKm: 5, profile: 'DEFAULT', effectiveFrom: '2026-03-05T13:00:00Z' },
  }],
  ['/api/admin/web/business-parameters', { defaultCommissionRateBps: 1500, commissionOverrideCount: 0, relayStorageFeeAssessmentCount: 0, parameters: [] }],
])
const renewalCredentials = { previous: '', next: '', refresh: 'fixture-refresh-token' }
const detailPath = '/api/delivery/missions/fixture-live-delivery'
const assignmentPath = `${detailPath}/assign-policy`
const cooperativesPath = '/api/admin/cooperatives'
const rider = {
  id: 'fixture-live-rider', displayName: 'Fixture live rider', status: 'ACTIVE',
  publicReference: encodeReference('COURIER', '000044'), workforceType: 'FREELANCER',
  vehicleType: 'MOTO', dispatchStatus: 'AVAILABLE', paused: false, missions: [], completedMissionCount: 0,
}
const availabilityPath = `/api/delivery/missions/couriers/${rider.id}/availability`
const pauseReason = 'Waiting for a replacement vehicle'
let riderPaused = false
const fallbackInterval = 90_000
const idleObservationMs = process.argv.includes('--observe-idle') ? 65_000 : 1000
const initialPickup = 'Fixture pickup before assignment'
const changedPickup = 'Fixture pickup after assignment'
const missedPickup = 'Fixture pickup after reconnect'
const offlinePickup = 'Fixture pickup after offline recovery'
const stalePickup = 'Fixture pickup after returning to the tab'
const fallbackPickup = 'Fixture pickup after disconnected fallback'
const assignmentReason = 'Assign from the other local Admin session'
const draft = 'Keep this unfinished delivery assignment'
const at = '2026-03-05T13:00:00Z'
const delivery = {
  id: 'fixture-live-delivery', orderId: 'fixture-live-order', status: 'CREATED', deliveryMode: 'STANDARD',
  destinationType: 'CUSTOMER_ADDRESS', courierId: null,
  publicReference: encodeReference('DELIVERY', '000042'), orderReference: encodeReference('ORDER', '000043'),
  createdAt: at, updatedAt: at,
  journey: { pickup: { name: initialPickup }, events: Array.from({ length: 18 }, (_, index) => ({
    kind: index ? 'OFFERED' : 'CREATED', at: new Date(Date.parse(at) + index * 60_000).toISOString(),
  })) },
}
const partnerApplication = {
  id: 'fixture-merchant-application', kind: 'VENDOR', state: 'PENDING',
  submittedAt: at, updatedAt: at, history: [],
  details: { businessName: 'Fixture merchant applicant', displayName: 'Fixture applicant', city: 'Lomé', neighborhood: 'Tokoin' },
}
const applications = [partnerApplication]
const requests = []
const sockets = new Set()
const socketErrors = []
const writes = []
let messageId = 0
let holdObserverDetail = false
let suspendObserverSocket = false
let releaseObserverDetail

const broker = new WebSocketServer({ noServer: true, handleProtocols: protocols => protocols.has('v12.stomp') && 'v12.stomp' })

function send(socket, command, headers = {}, body = '') {
  const lines = Object.entries(headers).map(([name, value]) => `${name}:${value}`)
  socket.send(`${[command, ...lines].join('\n')}\n\n${body}\0`)
}

function publish(areas) {
  const body = JSON.stringify({ version: 1, areas })
  for (const socket of sockets) {
    if (socket.readyState !== socket.OPEN || !socket.subscription) continue
    send(socket, 'MESSAGE', {
      destination: topic, subscription: socket.subscription, 'message-id': ++messageId,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    }, body)
  }
}

function publishNotification(recipientToken) {
  const body = JSON.stringify({ version: 1 })
  for (const socket of sockets) {
    if (socket.readyState !== socket.OPEN || socket.token !== recipientToken || !socket.notificationSubscription) continue
    send(socket, 'MESSAGE', {
      destination: notificationQueue, subscription: socket.notificationSubscription, 'message-id': ++messageId,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    }, body)
  }
}

function publishPartnerApplications(kinds) {
  const body = JSON.stringify({ version: 1, kinds })
  for (const socket of sockets) {
    if (socket.readyState !== socket.OPEN || !socket.partnerApplicationsSubscription) continue
    send(socket, 'MESSAGE', {
      destination: partnerApplicationsTopic, subscription: socket.partnerApplicationsSubscription, 'message-id': ++messageId,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    }, body)
  }
}

broker.on('connection', socket => {
  sockets.add(socket)
  socket.on('close', () => sockets.delete(socket))
  socket.on('message', data => {
    for (const frame of data.toString().split('\0').map(value => value.trim()).filter(Boolean)) {
      const [command, ...lines] = frame.split(/\r?\n\r?\n/, 1)[0].split(/\r?\n/)
      const headers = Object.fromEntries(lines.map(line => {
        const separator = line.indexOf(':')
        return [line.slice(0, separator).toLowerCase(), line.slice(separator + 1)]
      }))
      if (command === 'CONNECT' || command === 'STOMP') {
        const token = headers.authorization?.match(/^Bearer (.+)$/)?.[1]
        if (!tokens.has(token)) return socket.close(1008)
        if (token === observerToken && suspendObserverSocket) return socket.close(1012)
        socket.token = token
        send(socket, 'CONNECTED', { version: '1.2', 'heart-beat': '0,0' })
      } else if (command === 'SUBSCRIBE' && socket.token && headers.destination === topic && headers.id) {
        socket.subscription = headers.id
      } else if (command === 'SUBSCRIBE' && socket.token && headers.destination === notificationQueue && headers.id) {
        socket.notificationSubscription = headers.id
      } else if (command === 'SUBSCRIBE' && socket.token && headers.destination === partnerApplicationsTopic && headers.id) {
        if (!reviewerTokens.has(socket.token)) {
          socketErrors.push('A non-reviewer tried to subscribe to partner applications')
          return socket.close(1008)
        }
        socket.partnerApplicationsSubscription = headers.id
      } else if (command === 'DISCONNECT') {
        if (headers.receipt) send(socket, 'RECEIPT', { 'receipt-id': headers.receipt })
      } else if (command === 'UNSUBSCRIBE' && headers.id === socket.subscription) {
        socket.subscription = undefined
      } else if (command === 'UNSUBSCRIBE' && headers.id === socket.notificationSubscription) {
        socket.notificationSubscription = undefined
      } else if (command === 'UNSUBSCRIBE' && headers.id === socket.partnerApplicationsSubscription) {
        socket.partnerApplicationsSubscription = undefined
      } else {
        socketErrors.push(`Unexpected client STOMP command ${command}`)
      }
    }
  })
})

const server = http.createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
  const json = (body, status = 200) => response.writeHead(status, {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  }).end(JSON.stringify(body))

  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (pathname === '/api/auth/refresh' && request.method === 'POST') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (body.refreshToken !== renewalCredentials.refresh || !renewalCredentials.next) return json({}, 401)
      requests.push({ pathname, method: request.method })
      return json({ accessToken: renewalCredentials.next, refreshToken: 'fixture-rotated-refresh-token' })
    }
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    if (!tokens.has(token)) return json({ message: 'Fixture session missing' }, 401)
    requests.push({ token, pathname, method: request.method })
    if (request.method === 'POST' && pathname === assignmentPath && token === authorToken) {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      writes.push(body)
      delivery.journey.pickup.name = changedPickup
      json({ mission: delivery })
      publish(['DELIVERIES', 'DASHBOARD'])
      publish(['DELIVERIES'])
      publish(['DELIVERIES', 'ORDERS'])
      return
    }
    if (request.method === 'POST' && pathname === sendTestPath) {
      const current = notifications.get(token) || []
      notifications.set(token, [{
        id: `test-notification-${current.length + 1}`,
        eventType: 'ADMIN_LIVE_UPDATE_TEST',
        title: 'Live updates test',
        body: 'This test notification was sent to your Admin inbox.',
        severity: 'INFO',
        createdAt: at,
      }, ...current])
      response.writeHead(204).end()
      publishNotification(token)
      publishNotification(token)
      return
    }
    if (request.method === 'POST' && pathname === '/api/auth/logout') return json({})
    if (pathname === '/api/partner-applications' && request.method === 'POST') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const { id, kind } = JSON.parse(Buffer.concat(chunks).toString())
      applications.push({ ...partnerApplication, id, kind, state: 'PENDING' })
      json({}, 201)
      publishPartnerApplications([kind])
      return
    }
    const reviewedPath = `${partnerApplicationsPath}/${partnerApplication.id}`
    if (pathname === `${reviewedPath}/reject` && request.method === 'POST') {
      if (!reviewerTokens.has(token)) return json({}, 403)
      partnerApplication.state = 'REJECTED'
      partnerApplication.updatedAt = '2026-03-05T13:02:00Z'
      partnerApplication.reviewReason = 'Decision from the other reviewer'
      json({})
      publishPartnerApplications(['VENDOR'])
      publishPartnerApplications(['VENDOR'])
      return
    }
    if (request.method !== 'GET') return json({ message: 'Unexpected write' }, 405)
    if (pathname === '/api/auth/me') {
      const id = token === renewalCredentials.previous || token === renewalCredentials.next ? 'fixture-renewing-admin' : token
      const role = token === reviewerToken ? 'STAFF_MANAGER' : token === ownerToken ? 'SUPER_ADMIN' : 'ADMIN'
      return json({ id, displayName: `Operator ${id}`, active: true, roles: [role] })
    }
    if (pathname === unreadCountPath) return json({ unreadCount: notifications.get(token)?.length || 0, testEnabled: true })
    if (pathname === inboxPath) {
      if (searchParams.get('appFamily') !== 'SEQUO_ADMIN') return json({ message: 'Expected the Admin inbox' }, 400)
      return json(notifications.get(token) || [])
    }
    if (pathname === pendingCountsPath) {
      if (!reviewerTokens.has(token)) return json({}, 403)
      const pending = kind => applications.filter(application => application.kind === kind && application.state === 'PENDING').length
      return json({ HUB: pending('HUB'), RIDER: pending('RIDER'), VENDOR: pending('VENDOR'), changesAvailable: true })
    }
    if (pathname === partnerApplicationsPath || pathname === reviewedPath) {
      if (!reviewerTokens.has(token)) return json({}, 403)
      const kind = searchParams.get('kind')
      const state = searchParams.get('state')
      return json(pathname === reviewedPath ? partnerApplication :
        applications.filter(application => application.kind === kind && application.state === state))
    }
    if (rejectedRead?.token === token && rejectedRead.path === pathname) {
      rejectedRead = null
      return json({ message: 'Temporary fixture error' }, 503)
    }
    if (pathname === inspectionCountPath) return json({ awaitingInspection: inspectionCount })
    if (pathname === relaySitesPath) return json([relaySite])
    if (pathname === relaySetupPath) return json({ site: relaySite, slots: [relayLocker], grids: [relayGrid], history: [] })
    if (pathname === '/api/relay/parcels') return json([])
    if (pathname === relayOverduePath) {
      if (searchParams.get('relayPointId') !== relaySiteId || searchParams.get('includeNextDeadline') !== 'true') {
        return json({ message: 'Expected the scoped Admin deadline request' }, 400)
      }
      const evaluatedAt = Date.now()
      overdueParcelAt ||= evaluatedAt + 2500
      const due = evaluatedAt >= overdueParcelAt
      return json({
        parcels: due ? [{ id: 'fixture-overdue-parcel', publicReference: overdueParcelReference,
          status: 'DEPOSITED', depositedAt: fixtureTimestamp, custody: { reviewDue: true } }] : [],
        nextDeadlineAt: due ? null : new Date(overdueParcelAt).toISOString(),
        evaluatedAt: new Date(evaluatedAt).toISOString(),
      })
    }
    if (pathname === '/api/admin/web/delivery-pricing' && scheduledPricingAt) {
      const currentPricing = workspaceResponses.get(pathname)
      const active = Date.now() >= scheduledPricingAt
      return json(active
        ? { active: { ...currentPricing.active, minimumDeliveryFeeCfa: 941 } }
        : { ...currentPricing, nextEffectiveAt: new Date(scheduledPricingAt).toISOString() })
    }
    if (workspaceResponses.has(pathname)) return json(workspaceResponses.get(pathname))
    if (pathname === '/api/admin/web/merchants/search') return json(emptyDirectory)
    if (pathname === '/api/admin/web/deliveries') return json({ missions: [delivery] })
    if (pathname === '/api/admin/web/couriers') return json([])
    if (pathname === '/api/admin/web/rider-roster') return json({ riders: [rider] })
    if (pathname === availabilityPath) return json({
      courierId: rider.id, status: riderPaused ? 'PAUSED' : 'ACTIVE', paused: riderPaused,
      pausedReason: riderPaused ? pauseReason : null, updatedAt: at,
    })
    if (pathname === cooperativesPath) return json([{
      id: 'fixture-cooperative', code: 'F1234', name: 'Fixture cooperative', city: 'Lomé',
      status: 'APPROVED', members: [], history: [],
    }])
    if (pathname === detailPath) {
      if (token === observerToken && holdObserverDetail) {
        holdObserverDetail = false
        releaseObserverDetail = () => json(delivery)
        return
      }
      return json(delivery)
    }
    return json({ message: 'Fixture route unavailable' }, 404)
  }

  const file = path.resolve(dist, `.${pathname === '/' || pathname === '/deliveries' ? '/index.html' : pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end()
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html' }
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
  response.end(fs.readFileSync(file))
})

server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/ws' || request.headers.authorization) {
    socketErrors.push('WebSocket credentials must travel only in STOMP CONNECT')
    return socket.destroy()
  }
  broker.handleUpgrade(request, socket, head, client => broker.emit('connection', client, request))
})

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

async function eventually(check, message) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    const value = check()
    if (value) return value
    await delay(20)
  }
  throw new Error(message)
}

const subscribed = token => [...sockets].find(socket => socket.token === token && socket.subscription)
const observerReads = from => requests.slice(from).filter(entry => entry.token === observerToken).map(entry => entry.pathname)

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  let browser
  const pageErrors = []

  async function operator(token, refreshToken = '') {
    const context = await browser.createBrowserContext()
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 900 })
    page.on('pageerror', failure => pageErrors.push(failure.message))
    await page.setRequestInterception(true)
    page.on('request', request => new URL(request.url()).origin === origin ? request.continue() : request.abort())
    await page.evaluateOnNewDocument((value, refreshToken, fallbackInterval) => {
      sessionStorage.setItem('sequo_admin_access_token', value)
      if (refreshToken) sessionStorage.setItem('sequo_admin_refresh_token', refreshToken)
      localStorage.setItem('sequo_admin_language', 'en')
      const realTime = Date.now.bind(Date)
      const nativeSetTimeout = window.setTimeout.bind(window)
      const nativeClearTimeout = window.clearTimeout.bind(window)
      const fallbackTimers = new Map()
      let clockOffset = 0
      let visibilityState = 'visible'
      Date.now = () => realTime() + clockOffset
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibilityState })
      window.fixtureVisibility = (state, elapsed = 0) => {
        clockOffset += elapsed
        visibilityState = state
        document.dispatchEvent(new Event('visibilitychange'))
      }
      // Shorten the disconnected case without altering the healthy wall-clock observation.
      window.setTimeout = (callback, duration, ...args) => {
        if (duration !== fallbackInterval || typeof callback !== 'function') {
          return nativeSetTimeout(callback, duration, ...args)
        }
        const run = () => {
          fallbackTimers.delete(id)
          callback(...args)
        }
        const id = nativeSetTimeout(run, duration)
        fallbackTimers.set(id, () => {
          nativeClearTimeout(id)
          clockOffset += duration
          run()
        })
        return id
      }
      window.clearTimeout = id => {
        fallbackTimers.delete(id)
        nativeClearTimeout(id)
      }
      window.fixtureFallbackCount = () => fallbackTimers.size
      window.fixtureRunFallback = () => fallbackTimers.values().next().value?.()
    }, token, refreshToken, fallbackInterval)
    await page.goto(`${origin}/deliveries`)
    await page.waitForSelector('.delivery-queue-open', { visible: true })
    await page.click('.delivery-queue-open')
    await page.waitForSelector('.delivery-journey', { visible: true })
    await page.select('[aria-label="Choose service action"]', 'assign-policy')
    await page.waitForSelector('.action-form textarea', { visible: true })
    await eventually(() => subscribed(token), `${token} did not subscribe to Admin operations`)
    return page
  }

  async function holdDraft(page) {
    await page.evaluate(value => {
      const field = document.querySelector('.action-form textarea')
      const journey = document.querySelector('.delivery-journey')
      field.value = value
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.scrollIntoView({ block: 'center', behavior: 'instant' })
      field.focus({ preventScroll: true })
      field.setSelectionRange(value.length, value.length)
      window.fixtureDraft = { field, journey, scroll: window.scrollY, draft: value }
    }, draft)
  }

  async function expectSteady(page) {
    const state = await page.evaluate(() => {
      const { field, journey, scroll, draft } = window.fixtureDraft
      return {
        scrolled: scroll > 150, scroll: Math.abs(window.scrollY - scroll) <= 1,
        sameJourney: document.querySelector('.delivery-journey') === journey,
        focus: document.activeElement === field,
        draft: field.value === draft && field.selectionStart === draft.length,
      }
    })
    assert.deepEqual(state, { scrolled: true, scroll: true, sameJourney: true, focus: true, draft: true })
  }

  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    })
    const author = await operator(authorToken)
    const observer = await operator(observerToken)
    await observer.bringToFront()
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, initialPickup)
    await holdDraft(observer)

    const observedReads = []
    const network = await observer.createCDPSession()
    network.on('Network.requestWillBeSent', ({ request }) => {
      const url = new URL(request.url)
      if (request.method === 'GET' && url.origin === origin && url.pathname.startsWith('/api/')) {
        observedReads.push(url.pathname)
      }
    })
    await network.send('Network.enable')
    await observer.waitForNetworkIdle()
    const idleStart = observedReads.length
    await delay(idleObservationMs)
    assert.ok(subscribed(observerToken), 'The idle observer remained subscribed')
    assert.deepEqual(observedReads.slice(idleStart), [], 'A healthy idle tab must not repeat workspace GET requests')
    console.log(`Chrome DevTools Network saw 0 API GET requests across ${idleObservationMs / 1000} seconds with a healthy WebSocket`)

    const before = requests.length
    publish(['LOCKERS'])
    await eventually(() => observerReads(before).includes(attentionCountPath), 'Locker changes can affect the global order alert count')
    await delay(300)
    assert.deepEqual(observerReads(before), [attentionCountPath], 'Locker changes do not reload the open delivery')

    holdObserverDetail = true
    await author.evaluate(reason => {
      const field = document.querySelector('.action-form textarea')
      field.value = reason
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }, assignmentReason)
    await author.waitForFunction(() => {
      const review = document.querySelector('.action-form button[type="submit"]')
      return review && !review.disabled
    })
    await author.$eval('.action-form button[type="submit"]', button => button.click())
    const confirm = '.confirm-dialog .dialog-actions button:last-child'
    await author.waitForSelector(confirm)
    await author.$eval(confirm, button => button.click())

    await eventually(() => releaseObserverDetail, 'The separate observer session did not fetch its open delivery')
    await expectSteady(observer)
    releaseObserverDetail()
    releaseObserverDetail = undefined
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, changedPickup)
    await delay(300)
    await expectSteady(observer)
    assert.equal(writes.length, 1)
    assert.equal(writes[0].reason, assignmentReason)
    assert.deepEqual(observerReads(before).slice(1).sort(), [detailPath, attentionCountPath].sort(),
      'One delivery burst updates the visible delivery and the global order alert count once')

    const beforeNotification = requests.length
    const testNotice = await fetch(`${origin}${sendTestPath}`, {
      method: 'POST', headers: { Authorization: `Bearer ${observerToken}` },
    })
    assert.equal(testNotice.status, 204)
    await observer.waitForFunction(() => document.getElementById('unread-notifications')?.textContent === '1 unread notification')
    await observer.waitForNetworkIdle()
    assert.deepEqual(observerReads(beforeNotification), [sendTestPath, unreadCountPath],
      'Private hints are grouped and reload only the count when the inbox is closed')
    assert.ok(!requests.slice(beforeNotification).some(entry => entry.token === authorToken && entry.pathname === unreadCountPath),
      'A different account does not refresh its private inbox')
    await expectSteady(observer)

    const beforeReconnect = requests.length
    const interrupted = subscribed(observerToken)
    interrupted.close(1012, 'Fixture reconnect')
    delivery.journey.pickup.name = missedPickup
    await eventually(() => subscribed(observerToken) && subscribed(observerToken) !== interrupted, 'The observer did not reconnect')
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, missedPickup)
    await delay(300)
    await expectSteady(observer)
    assert.deepEqual(observerReads(beforeReconnect).sort(), [detailPath, unreadCountPath, inspectionCountPath, attentionCountPath].sort(),
      'Reconnect catches up with the open delivery and unread count once')
    assert.equal([...sockets].filter(socket => socket.token === observerToken).length, 1)

    await observer.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
      window.dispatchEvent(new Event('offline'))
    })
    await eventually(() => !subscribed(observerToken), 'The observer did not close its socket offline')
    const beforeOnline = requests.length
    delivery.journey.pickup.name = offlinePickup
    await observer.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
      window.dispatchEvent(new Event('online'))
    })
    await eventually(() => subscribed(observerToken), 'The observer did not resubscribe online')
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, offlinePickup)
    await delay(300)
    await expectSteady(observer)
    assert.deepEqual(observerReads(beforeOnline).sort(), [detailPath, unreadCountPath, inspectionCountPath, attentionCountPath].sort(), 'Coming back online catches up once')

    await observer.evaluate(() => window.fixtureVisibility('hidden'))
    delivery.journey.pickup.name = stalePickup
    const beforeStale = requests.length
    await observer.evaluate(() => window.fixtureVisibility('visible', 180_000))
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, stalePickup)
    await delay(300)
    await expectSteady(observer)
    assert.equal(observerReads(beforeStale).filter(pathname => pathname === detailPath).length, 1, 'Returning to a stale tab reloads its delivery once')
    assert.equal(await observer.evaluate(() => window.fixtureFallbackCount()), 0, 'A connected live view does not schedule fallback')

    suspendObserverSocket = true
    subscribed(observerToken).close(1012, 'Fixture outage')
    await observer.waitForFunction(() => window.fixtureFallbackCount() === 1)
    const beforeFallback = requests.length
    delivery.journey.pickup.name = fallbackPickup
    await observer.evaluate(() => window.fixtureRunFallback())
    await observer.waitForFunction(name => document.querySelector('.delivery-journey')?.innerText.includes(name), {}, fallbackPickup)
    await delay(300)
    await expectSteady(observer)
    assert.deepEqual(observerReads(beforeFallback).sort(), [detailPath, unreadCountPath, inspectionCountPath, attentionCountPath].sort(),
      'Disconnected fallback reloads the visible delivery and the sidebar counts')
    await observer.waitForFunction(() => window.fixtureFallbackCount() === 1)

    const beforeHidden = observedReads.length
    await observer.evaluate(() => window.fixtureVisibility('hidden'))
    assert.equal(await observer.evaluate(() => window.fixtureFallbackCount()), 0, 'Hiding a disconnected view cancels fallback')
    await delay(300)
    assert.deepEqual(observedReads.slice(beforeHidden), [], 'A hidden disconnected tab does not refresh')
    await observer.evaluate(() => window.fixtureVisibility('visible'))

    await observer.click('a[href="/cooperatives"]')
    await observer.waitForFunction(() => document.querySelector('.resource-table')?.innerText.includes('Fixture cooperative'))
    await observer.waitForFunction(() => window.fixtureFallbackCount() === 1)
    const beforeCooperativeFallback = observedReads.length
    await observer.evaluate(() => window.fixtureRunFallback())
    await eventually(() => observedReads.slice(beforeCooperativeFallback).includes(cooperativesPath),
      'A disconnected cooperative directory did not catch up through the visible fallback')
    const beforeManual = observedReads.length
    await observer.click('[aria-label="Refresh workspace"]')
    await eventually(() => observedReads.slice(beforeManual).includes(cooperativesPath), 'Workspace Refresh did not reload the cooperative directory')
    await observer.waitForNetworkIdle()
    assert.equal(observedReads.slice(beforeManual).filter(pathname => pathname === cooperativesPath).length, 1,
      'Manual workspace refresh reloads the directory once')

    suspendObserverSocket = false
    await eventually(() => subscribed(observerToken), 'The observer did not reconnect after the fallback test')

    await observer.waitForNetworkIdle()
    await observer.click('a[href="/riders"]')
    await observer.waitForSelector('.roster-actions', { visible: true })
    const beforeRiderOpen = requests.length
    await observer.$$eval('.roster-actions button', buttons =>
      buttons.find(button => button.textContent.trim() === 'Availability').click())
    await eventually(() => observerReads(beforeRiderOpen).includes(availabilityPath), 'Rider availability did not load')
    await observer.waitForNetworkIdle()

    const beforePause = requests.length
    riderPaused = true
    publish(['DELIVERIES', 'DASHBOARD'])
    await observer.waitForFunction(reason => document.querySelector('.workspace-layer')?.innerText.includes(reason), {}, pauseReason)
    await delay(300)
    assert.deepEqual(observerReads(beforePause).sort(), [availabilityPath, attentionCountPath].sort(),
      'A delivery update reloads visible rider availability and the global order alert count')
    console.log('PASS rider pause refreshes only the visible availability record')

    await observer.click('a[href="/notifications"]')
    await observer.waitForFunction(() => document.querySelectorAll('.resource-table tbody tr').length === 1)
    await observer.waitForNetworkIdle()
    const beforeInboxTest = requests.length
    await observer.$$eval('.page-actions button', buttons =>
      buttons.find(button => button.textContent.trim() === 'Send me a test notification').click())
    await observer.waitForFunction(() => document.getElementById('unread-notifications')?.textContent === '2 unread notifications' &&
      document.querySelectorAll('.resource-table tbody tr').length === 2)
    await observer.waitForNetworkIdle()
    const inboxTestReads = observerReads(beforeInboxTest)
    assert.equal(inboxTestReads.shift(), sendTestPath)
    assert.deepEqual(inboxTestReads.sort(), [unreadCountPath, inboxPath].sort(),
      'One self-test reloads the open inbox and count once without a workspace refresh')
    console.log('PASS private notification hints update the unread badge and visible inbox')

    await observer.click('[aria-label="Account menu"]')
    await observer.waitForSelector('.account-popover-actions', { visible: true })
    await observer.$eval('.account-popover-actions button:last-child', button => button.click())
    await observer.waitForSelector('.auth-shell', { visible: true })
    await eventually(() => ![...sockets].some(socket => socket.token === observerToken), 'Signing out did not close the observer socket')
    assert.ok(subscribed(authorToken), 'Signing out only closes the current tab’s socket')

    const issuedAt = Math.floor(Date.now() / 1000)
    const expiryPayload = Buffer.from(JSON.stringify({ iat: issuedAt - 3600, exp: issuedAt + 120 })).toString('base64url')
    renewalCredentials.previous = `fixture.${expiryPayload}.token`
    renewalCredentials.next = 'fixture-renewed-access'
    tokens.add(renewalCredentials.previous).add(renewalCredentials.next)
    const renewing = await operator(renewalCredentials.previous, renewalCredentials.refresh)
    await renewing.bringToFront()
    await renewing.waitForNetworkIdle()
    const beforeRenewal = requests.length
    await renewing.evaluate(() => {
      window.fixtureVisibility('hidden')
      window.fixtureVisibility('visible', 100_000)
    })
    await eventually(() => subscribed(renewalCredentials.next), 'The socket did not renew a near-expiry session')
    await renewing.waitForNetworkIdle()
    assert.equal(requests.slice(beforeRenewal).filter(entry => entry.pathname === '/api/auth/refresh').length, 1)
    assert.equal([...sockets].filter(socket => [renewalCredentials.previous, renewalCredentials.next].includes(socket.token)).length, 1)
    assert.equal(await renewing.evaluate(() => sessionStorage.getItem('sequo_admin_refresh_token')), 'fixture-rotated-refresh-token')
    console.log('PASS near-expiry session renewal replaces the WebSocket subscription using one auth request')

    const reviewer = await operator(reviewerToken)
    await reviewer.bringToFront()
    await reviewer.click('a[href="/merchants"]')
    await reviewer.waitForFunction(() => document.getElementById('partner-pending-VENDOR')?.textContent ===
      '1 pending merchant application' && [...document.querySelectorAll('.page-actions button')].some(button =>
      button.textContent.includes('Add merchant')))
    await eventually(() => subscribed(reviewerToken)?.partnerApplicationsSubscription, 'Staff reviewer did not subscribe')
    assert.ok(!subscribed(authorToken)?.partnerApplicationsSubscription, 'Operations cannot subscribe to applications')
    await reviewer.$eval('.page-actions .add-partner', button => button.click())
    await reviewer.$$eval('.partner-modes button', buttons => buttons.find(button => button.textContent.includes('Applications')).click())
    await reviewer.waitForSelector('.partner-application-list li')
    await reviewer.waitForNetworkIdle()
    const beforeOtherKind = requests.length
    const submit = kind => fetch(`${origin}/api/partner-applications`, {
      method: 'POST', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: `fixture-application-${kind}`, kind }),
    })
    await Promise.all(['RIDER', 'HUB'].map(submit))
    await reviewer.waitForFunction(() => document.getElementById('partner-pending-RIDER')?.textContent === '1 pending rider application' &&
      document.getElementById('partner-pending-HUB')?.textContent === '1 pending hub application')
    await reviewer.waitForNetworkIdle()
    assert.deepEqual(requests.slice(beforeOtherKind).filter(entry => entry.token === reviewerToken).map(entry => entry.pathname),
      [pendingCountsPath], 'A burst for other types reloads only the sidebar counts')

    await reviewer.click('.partner-application-list li button')
    await reviewer.$$eval('.partner-review .partner-actions button', buttons =>
      buttons.find(button => button.textContent.trim() === 'Decline application').click())
    await reviewer.type('dialog textarea', 'Keep this unfinished rejection reason')
    await reviewer.waitForNetworkIdle()
    const beforeRemoteReview = requests.length
    const reviewed = await fetch(`${origin}${partnerApplicationsPath}/${partnerApplication.id}/reject`, {
      method: 'POST', headers: { Authorization: `Bearer ${ownerToken}` },
    })
    assert.equal(reviewed.status, 200)
    await reviewer.waitForFunction(() => document.getElementById('partner-pending-VENDOR')?.textContent ===
      '0 pending merchant applications' && document.querySelector('dialog p.notice-text')?.textContent.includes('changed in another session'))
    const draftAfterReview = await reviewer.$eval('dialog textarea', field => ({
      text: field.value, focused: document.activeElement === field,
    }))
    assert.deepEqual(draftAfterReview, { text: 'Keep this unfinished rejection reason', focused: true })
    await reviewer.waitForNetworkIdle()
    const reviewReads = requests.slice(beforeRemoteReview).filter(entry => entry.token === reviewerToken).map(entry => entry.pathname)
    assert.deepEqual(reviewReads.sort(), [pendingCountsPath, `${partnerApplicationsPath}/${partnerApplication.id}`].sort(),
      'A remote rejection refreshes the counts and selected application once')
    console.log('PASS staff-only application hints update merchant, rider and relay badges and preserve another reviewer’s draft')

    const coverage = await operator(coverageToken)
    await coverage.bringToFront()
    const coverageReads = start => requests.slice(start)
      .filter(entry => entry.token === coverageToken && entry.method === 'GET')
      .map(entry => entry.pathname)

    for (const { page, areas, reads, prepare } of workspaceCoverage) {
      await coverage.click(`a[href="/${page}"]`)
      if (prepare === 'catalog') {
        await coverage.$$eval('.catalog-views button', buttons =>
          buttons.find(button => button.textContent.includes('Listings without a shop')).click())
      } else if (prepare === 'outbox') {
        await coverage.$$eval('.page-actions button', buttons =>
          buttons.find(button => button.textContent.includes('Processing queue')).click())
      }
      await coverage.waitForNetworkIdle()
      const beforeArea = requests.length
      publish(areas)
      publish(areas)
      await eventually(() => reads.every(read => coverageReads(beforeArea).includes(read)),
        `${page} did not reload its visible data on ${areas.join(', ')}`)
      await coverage.waitForNetworkIdle()
      const fresh = coverageReads(beforeArea)
      for (const read of reads) {
        assert.equal(fresh.filter(pathname => pathname === read).length, 1, `${page}: ${read} loaded more than once for the burst`)
      }
      assert.ok(!fresh.includes(detailPath), `${page}: background event fetched a hidden delivery`)
      console.log(`PASS ${page}${prepare ? '/' + prepare : ''}: two ${areas[0]} hints refreshed the expected visible data once`)
    }

    await coverage.click('a[href="/relay"]')
    await coverage.waitForNetworkIdle()
    await coverage.$$eval('button', buttons => buttons.find(button => button.textContent.includes('Open site')).click())
    await coverage.waitForNetworkIdle()
    await coverage.$$eval('button', buttons => buttons.find(button => button.textContent.trim() === 'Lockers').click())
    await coverage.waitForFunction(() => document.body.innerText.includes('A01'))
    await coverage.waitForNetworkIdle()
    const beforeLocker = requests.length
    relayLocker.status = 'MAINTENANCE'
    relayLocker.availabilityReason = 'BROKEN_DOOR'
    relayLocker.acceptsDeposits = false
    publish(['LOCKERS'])
    await coverage.waitForFunction(() => /A01\s+Broken/.test(document.body.innerText))
    await coverage.waitForNetworkIdle()
    assert.deepEqual(coverageReads(beforeLocker).sort(), [relaySetupPath, attentionCountPath].sort(),
      'Changing a locker reloads the open grid and global order alert count')
    console.log('PASS open locker grid updates a locker from available to broken')

    await coverage.click('#relay-tab-parcels')
    await coverage.waitForNetworkIdle()
    const beforeOverdue = requests.length
    await coverage.$$eval('#relay-panel-parcels button', buttons =>
      buttons.find(button => button.textContent.trim() === 'Overdue queue').click())
    await eventually(() => coverageReads(beforeOverdue).includes(relayOverduePath), 'Opening the overdue queue reads the selected site')
    assert.equal(await coverage.evaluate(reference => document.body.innerText.includes(reference), overdueParcelReference), false)
    await coverage.waitForFunction(reference => document.body.innerText.includes(reference), {}, overdueParcelReference)
    await coverage.waitForNetworkIdle()
    assert.deepEqual(coverageReads(beforeOverdue), [relayOverduePath, relayOverduePath],
      'The empty queue loads once on opening and once when a parcel becomes due')
    console.log('PASS an empty relay queue shows a newly overdue parcel without a write hint')


    await coverage.click('a[href="/payments"]')
    await coverage.waitForNetworkIdle()
    const beforeRetry = requests.length
    rejectedRead = { token: coverageToken, path: '/api/admin/web/payments' }
    publish(['PAYMENTS'])
    await eventually(() => coverageReads(beforeRetry).filter(item => item === '/api/admin/web/payments').length === 2,
      'A single payment hint that gets a temporary REST failure did not retry while the socket stayed healthy')
    await coverage.waitForNetworkIdle()
    assert.equal(coverageReads(beforeRetry).filter(item => item === '/api/admin/web/payments').length, 2,
      'A successful retry cancels retry work')
    const beforeReturnsBadge = requests.length
    inspectionCount = 3
    publish(['RETURNS'])
    await coverage.waitForFunction(() => {
      const row = document.querySelector('a[href="/returns"]')
      return row?.innerText.includes('3')
    })
    await coverage.waitForNetworkIdle()
    assert.deepEqual(coverageReads(beforeReturnsBadge).sort(), [inspectionCountPath, '/api/admin/web/payments'].sort(),
      'Returns activity also refreshes the payment view because returns can affect payouts')
    await coverage.click('a[href="/users"]')
    await coverage.waitForNetworkIdle()
    const beforeUnrelatedBadge = requests.length
    inspectionCount = 4
    publish(['RETURNS'])
    await coverage.waitForFunction(() => document.querySelector('a[href="/returns"]')?.innerText.includes('4'))
    await coverage.waitForNetworkIdle()
    assert.deepEqual(coverageReads(beforeUnrelatedBadge), [inspectionCountPath],
      'An unrelated view rereads only the Returns sidebar count')
    console.log('PASS healthy-socket read retry, cross-domain payment refresh, and Returns badge on an unrelated page')

    scheduledPricingAt = Date.now() + 3000
    await coverage.click('a[href="/settings"]')
    await coverage.waitForNetworkIdle()
    const beforePricingActivation = requests.length
    await coverage.waitForFunction(() => document.body.innerText.includes('941 CFA'))
    await coverage.waitForNetworkIdle()
    assert.deepEqual(coverageReads(beforePricingActivation).sort(),
      ['/api/admin/web/business-parameters', '/api/admin/web/delivery-pricing'],
      'Scheduled pricing refreshes the displayed tariff and its policy summary without a write hint')
    console.log('PASS scheduled pricing changes at its effective time')

    assert.deepEqual(pageErrors, [])
    assert.deepEqual(socketErrors, [])
    console.log('PASS event bursts, reconnect, offline recovery, stale-tab catch-up, visible disconnected fallback, manual refresh, stable scroll, focus, selection and draft, and sign-out cleanup')
  } finally {
    releaseObserverDetail?.()
    await browser?.close()
    for (const socket of sockets) socket.terminate()
    broker.close()
    server.close()
    server.closeAllConnections()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
