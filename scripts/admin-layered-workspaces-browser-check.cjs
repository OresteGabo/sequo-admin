/* Exercises layered Admin workspaces against a same-origin synthetic API. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { readWorkspaceSection } = require('../src/workspaceRoutes.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const rolesByToken = { 'fixture-owner': ['SUPER_ADMIN'], 'fixture-operations': ['ADMIN'], 'fixture-manager': ['STAFF_MANAGER'], 'fixture-customer': ['CUSTOMER'] }
const staffManager = { id: 'fixture-manager', displayName: 'Fixture manager', roles: ['STAFF_MANAGER'], status: 'ACTIVE', active: true }
const personnel = { id: 'fixture-personnel', displayName: 'Fixture personnel', roles: ['COURIER'], status: 'ACTIVE', active: true }
const customer = { id: 'fixture-customer-account', displayName: 'Fixture customer', roles: ['CUSTOMER'], status: 'ACTIVE', active: true }
const requestLog = []
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const courier = { id: 'fixture-courier', publicReference: 'TZ9-X8W-791', displayName: 'Fixture courier', status: 'ACTIVE', workforceType: 'Freelancer' }
const workforceHistory = [
  { id: 'hidden-workforce-event-2', action: 'SET_WORKFORCE', actorUserId: 'internal-actor-id', actorReference: 'A12-345-6BJ',
    beforeValue: 'SequoSalaried', afterValue: 'Freelancer', reason: 'Reviewed approved work arrangement',
    createdAt: '2026-03-05T13:00:00Z', payload: { path: '/api/internal/fixture', key: 'PRIVATE_FIXTURE_DATA' } },
  { id: 'hidden-workforce-event-1', action: 'SET_WORKFORCE', beforeValue: 'Freelancer', afterValue: 'SequoSalaried',
    reason: 'Prior work arrangement', createdAt: '2026-03-01T10:00:00Z' },
]
const availabilityPath = `/api/delivery/missions/couriers/${courier.id}/availability`
const staff = { id: 'fixture-staff', publicReference: 'A12-345-6BJ', displayName: 'Fixture staff', active: true, roles: ['ADMIN'], status: 'ACTIVE', updatedAt: '2026-03-05T13:10:00Z' }
const missionBase = {
  orderId: 'fixture-order', orderReference: 'C12-345-6E6', deliveryMode: 'STANDARD', destinationType: 'CUSTOMER_ADDRESS',
  customerDeliveryFeeCfa: 500, courierFeeCfa: 450, shortfallCfa: 0, createdAt: '2026-03-05T13:00:00Z', updatedAt: '2026-03-05T13:10:00Z',
}
const { encodeReference } = require('../src/humanReference.ts')
const merchant = { id: 'fixture-merchant', name: 'Fixture merchant', publicReference: encodeReference('MERCHANT', '000045'),
  commissionRateBps: 1500, ownerUserId: staff.id, ownerReference: staff.publicReference, status: 'ACTIVE' }
const shopStaff = { id: 'fixture-shop-staff', displayName: 'Fixture shop staff', publicReference: encodeReference('USER', '000046'),
  roles: ['MERCHANT_STAFF'], status: 'ACTIVE', active: true }
const pickupPlace = { name: 'Fixture merchant', area: 'Adidogomé, Lomé' }
const relayPlace = { name: 'Fixture relay', area: 'Tokoin, Lomé' }
const relayEvents = [
  { kind: 'CREATED', at: '2026-03-05T13:00:00Z' },
  { kind: 'ASSIGNED', at: '2026-03-05T13:03:00Z' },
  { kind: 'ACCEPTED', at: '2026-03-05T13:05:00Z' },
  { kind: 'PICKED_UP', at: '2026-03-05T13:12:00Z', place: pickupPlace },
  { kind: 'RECEIVED_AT_RELAY', at: '2026-03-05T13:37:00Z', place: relayPlace },
  { kind: 'COLLECTED_AT_RELAY', at: '2026-03-05T14:04:00Z', place: relayPlace },
]
const completedRelayReference = encodeReference('DELIVERY', '000042')
const deliveredHomeReference = encodeReference('DELIVERY', '000043')
const returnedRelayReference = encodeReference('DELIVERY', '000044')
const missions = [
  { ...missionBase, id: 'fixture-awaiting', deliveryCode: 'D00-012-3YB', publicReference: 'D00-012-3YB', status: 'CREATED', courierId: null },
  { ...missionBase, id: 'fixture-assigned', deliveryCode: 'DZ9-X8W-7P3', publicReference: 'DZ9-X8W-7P3', status: 'OFFERED_TO_COURIER', courierId: courier.id,
    courierReference: courier.publicReference, assignmentWorkforceType: courier.workforceType, assignmentReason: 'Fixture assignment' },
  { ...missionBase, id: 'fixture-problem', deliveryCode: 'D00-012-49M', publicReference: 'D00-012-49M', status: 'PROBLEM_REPORTED', courierId: courier.id,
    courierReference: courier.publicReference, pickupAt: '2026-03-05T13:02:00Z',
    incident: { holder: 'RIDER', reasonCode: 'RECIPIENT_UNREACHABLE', nextAction: 'KEEP_PARCEL_AND_CONTACT_OPERATIONS', canResolveBeforePickup: false } },
  { ...missionBase, id: 'fixture-relay-complete', deliveryCode: completedRelayReference, publicReference: completedRelayReference,
    destinationType: 'RELAY_POINT', status: 'RELEASED_BY_RELAY', courierId: courier.id, courierReference: courier.publicReference,
    pickupAt: relayEvents[3].at, relayDepositedAt: relayEvents[4].at, deliveredAt: relayEvents[5].at, updatedAt: '2026-03-05T16:11:00Z',
    relayDestination: { name: relayPlace.name, city: 'Lomé', neighborhood: 'Tokoin' },
    deliveryOption: { id: 'CLASSIC', missionMode: 'STANDARD', etaMinMinutes: 30, etaMaxMinutes: 50, zoneId: 'fixture-zone', deliveryFeeCfa: 500 },
    journey: { pickup: pickupPlace, destination: relayPlace, events: relayEvents } },
  { ...missionBase, id: 'fixture-home-legacy', deliveryCode: deliveredHomeReference, publicReference: deliveredHomeReference,
    status: 'DELIVERED_TO_CUSTOMER', deliveredAt: '2026-03-05T15:40:00Z', updatedAt: '2026-03-05T16:47:00Z',
    homeDestination: { label: 'Fixture home', city: 'Lomé', area: 'Kodjoviakopé', recipientName: 'Fixture Recipient', phoneNumber: '+22899172788', streetHint: 'Fixture private street' } },
  { ...missionBase, id: 'fixture-relay-returned', deliveryCode: returnedRelayReference, publicReference: returnedRelayReference,
    destinationType: 'RELAY_POINT', status: 'DEPOSITED_AT_RELAY',
    journey: { pickup: pickupPlace, destination: relayPlace,
      events: [...relayEvents.slice(0, -1), { kind: 'RETURNED_TO_MERCHANT', at: '2026-03-05T16:30:00Z' }] } },
]

async function requestBody(request) {
  let raw = ''
  for await (const chunk of request) raw += chunk
  return JSON.parse(raw)
}

const server = http.createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
  const json = (value, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(value))
  }
  const token = request.headers.authorization?.replace(/^Bearer /, '')
  const roles = rolesByToken[token]
  const method = request.method
  if (pathname.startsWith('/api/')) requestLog.push({ pathname, method, token, query: Object.fromEntries(searchParams) })
  if (pathname === '/api/auth/me') {
    if (!roles) return json({ message: 'Fixture session missing' }, 401)
    return json({ id: token, displayName: 'Fixture operator', active: true, roles })
  }
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })

  if (pathname.startsWith('/api/') && !roles?.some(role => ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'].includes(role))) {
    return json({ message: 'Fixture admin role required' }, 403)
  }
  if (pathname === '/api/admin/web/deliveries') return json({ missions, merchantSubOrderCounts: { PACKED_READY: 2 } })
  if (pathname === '/api/delivery/missions') {
    const status = searchParams.get('status')
    return json(status ? missions.filter(mission => mission.status === status) : missions)
  }
  if (pathname === '/api/admin/web/rider-roster') return json({ riders: [
    { ...courier, userId: staff.id, vehicleType: 'Moto', dispatchStatus: 'AVAILABLE', paused: false, missions: [], completedMissionCount: 2 },
  ] })
  if (pathname === availabilityPath) return json({ courierId: courier.id, status: 'ACTIVE', paused: false, updatedAt: staff.updatedAt })
  if (pathname === '/api/admin/web/couriers') return json([courier])
  if (pathname === `/api/admin/web/couriers/${courier.id}`) return json({
    courier: { ...courier, vehicleType: 'Moto', activeMissionCount: 0, rawWorkforceType: 'HIDDEN_RAW_WORKFORCE' },
    payOverview: { riderId: 'hidden-rider-id', earnedTotalCfa: 1500, message: 'HIDDEN_RAW_PAY' },
    history: workforceHistory,
  })
  if (pathname === '/api/admin/web/merchants/search') return json({ items: [merchant], page: 0, limit: 50, hasNext: false })
  if (pathname === '/api/admin/web/merchants') return json([merchant])
  if (pathname === '/api/admin/web/users') return json([staff, shopStaff])
  if (pathname === '/api/admin/web/merchant-memberships' && method === 'GET') {
    return json({ merchantId: merchant.id, merchantReference: merchant.publicReference, updatedAt: staff.updatedAt, memberships: [], history: [] })
  }
  if (pathname === '/api/admin/web/users/search') {
    return json({ items: token === 'fixture-manager' ? [staff, personnel, customer, staffManager] : [staff],
      page: Number(searchParams.get('page') ?? 0), limit: 50, hasNext: false })
  }
  const accountAccess = pathname.match(/^\/api\/admin\/web\/users\/([^/]+)\/access$/)
  if (accountAccess && method === 'GET') {
    const user = [staff, personnel, customer, staffManager, shopStaff].find(item => item.id === accountAccess[1])
    return user ? json({ user: { updatedAt: staff.updatedAt, ...user }, memberships: [], history: [] }) : json({}, 404)
  }
  if (pathname === '/api/consolidations') return json([])
  if (pathname === '/api/references/resolve' && method === 'POST') {
    const body = await requestBody(request)
    const records = { COURIER: [courier], DELIVERY: missions, USER: [staff, shopStaff], MERCHANT: [merchant] }[body.kind] ?? []
    const record = records.find(item => body.reference === (body.legacyId ? item.id : item.publicReference))
    return record ? json({ kind: body.kind, id: record.id, publicReference: record.publicReference }) : json({ message: 'Fixture reference unavailable' }, 404)
  }
  const match = pathname.match(/^\/api\/delivery\/missions\/([^/]+)(?:\/([a-z-]+))?$/)
  if (match) {
    const mission = missions.find(item => item.id === match[1])
    if (!mission) return json({ message: 'Fixture mission unavailable' }, 404)
    if (method === 'GET') return json(match[2] ? [] : mission)
    return json({ message: 'Fixture mutation must be explicitly tested' }, 409)
  }
  if (pathname.startsWith('/api/')) return json({ message: 'Fixture route unavailable' }, 404)

  const file = path.resolve(dist, `.${readWorkspaceSection({ pathname, hash: '' }) ? '/index.html' : pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404)
    return response.end()
  }
  response.setHeader('Content-Type', assetTypes[path.extname(file)] || 'text/html')
  response.end(fs.readFileSync(file))
})

async function newFixturePage(browser, origin, token, errors) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.setViewport({ width: 1440, height: 980 })
  await page.setRequestInterception(true)
  page.on('request', request => {
    void (new URL(request.url()).origin === origin ? request.continue() : request.abort())
  })
  await page.evaluateOnNewDocument(value => sessionStorage.setItem('sequo_admin_access_token', value), token)
  return page
}

const button = (page, label) => page.locator(`::-p-aria(${label}[role="button"])`)

const waitForText = (page, text) => page.waitForFunction(value => document.body.innerText.includes(value), {}, text)

const visibleCount = (page, selector) => page.$$eval(selector, items => items.filter(item => item.getClientRects().length).length)

const deliveryTable = 'table[aria-label="Recent deliveries"]'

async function clickDelivery(page, reference, label) {
  const row = await page.waitForFunction(value => [...document.querySelectorAll('tbody tr')]
    .find(item => item.getClientRects().length && item.textContent.includes(value)), {}, reference)
  const control = await row.asElement().waitForSelector(`::-p-aria(${label}[role="button"])`, { visible: true })
  await control.click()
}

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    })
    const errors = []
    const page = await newFixturePage(browser, origin, 'fixture-owner', errors)
    assert.equal((await page.goto(`${origin}/deliveries`))?.status(), 200)
    const deliveryLink = '.nav-button[href="/deliveries"]'
    const riderLink = '.nav-button[href="/riders"]'
    await page.waitForSelector(`${deliveryLink}[aria-current="page"]`, { visible: true })
    assert.equal(new URL(page.url()).hash, '')
    assert.equal((await page.reload())?.status(), 200)
    await page.waitForSelector(`${deliveryLink}[aria-current="page"]`, { visible: true })

    const documentRequests = []
    page.on('request', request => { if (request.resourceType() === 'document') documentRequests.push(request.url()) })
    await page.locator(riderLink).click()
    await page.waitForSelector(`${riderLink}[aria-current="page"]`, { visible: true })
    assert.equal(new URL(page.url()).pathname, '/riders')
    await page.goBack()
    await page.waitForSelector(`${deliveryLink}[aria-current="page"]`, { visible: true })
    assert.equal(new URL(page.url()).pathname, '/deliveries')
    await page.goForward()
    await page.waitForSelector(`${riderLink}[aria-current="page"]`, { visible: true })
    assert.equal(new URL(page.url()).pathname, '/riders')
    assert.deepEqual(documentRequests, [], 'Sidebar navigation and history stay in the same document')

    await page.goto(`${origin}/?from=bookmark#deliveries`)
    await page.waitForSelector(`${deliveryLink}[aria-current="page"]`, { visible: true })
    const bookmark = new URL(page.url())
    assert.equal(bookmark.pathname, '/deliveries')
    assert.equal(bookmark.search, '?from=bookmark')
    assert.equal(bookmark.hash, '')
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })
    assert.equal(await visibleCount(page, 'table'), 1)
    assert.equal(await page.$$eval(`${deliveryTable} tbody tr`, rows => rows.length), missions.length)
    assert.equal(await visibleCount(page, '.action-form, .consolidation-operations form'), 0)
    assert.equal(requestLog.some(item => item.pathname.startsWith('/api/delivery/missions/')), false)
    assert.equal(requestLog.some(item => item.pathname === '/api/consolidations'), false)
    const statusFilter = '[aria-label="Delivery status"]'
    await page.select(statusFilter, 'CREATED')
    await page.waitForFunction(selector => document.querySelectorAll(`${selector} tbody tr`).length === 1, {}, deliveryTable)

    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/delivery/missions/fixture-awaiting' && response.ok()),
      clickDelivery(page, missions[0].publicReference, 'Open delivery'),
    ])
    await waitForText(page, 'Delivery details')
    await page.waitForSelector('[aria-label="Choose service action"]', { visible: true })
    assert.equal(await visibleCount(page, deliveryTable), 0)
    assert.equal(await visibleCount(page, '.action-form'), 0)
    assert.equal(await visibleCount(page, '.workspace-layer .resource-toolbar'), 0)
    const actionChoice = '[aria-label="Choose service action"]'
    for (const action of ['assign', 'reassign', 'assign-policy', 'offer', 'cancel', 'force-problem', 'relay-reroute', 'resolve-problem']) {
      assert.equal(await page.$eval(actionChoice, (select, value) => [...select.options].some(option => option.value === value), action), true, action)
    }
    await page.select(actionChoice, 'assign')
    await page.waitForSelector('.action-form', { visible: true })
    await page.select(actionChoice, 'assign-policy')
    await page.waitForSelector('.action-form textarea', { visible: true })
    await page.locator('.action-form textarea').fill('Review the policy assignment for this fixture mission')
    await button(page, 'Review action').click()
    const confirmation = '.workspace-layer .modal-backdrop .confirm-dialog'
    await page.waitForSelector(confirmation, { visible: true })
    const reviewed = await page.$eval(`${confirmation} .confirmation-values`, details => details.textContent)
    assert.ok(reviewed.includes(missions[0].publicReference), 'The policy review identifies the selected delivery by its public reference')
    assert.ok(!reviewed.includes(missions[0].id), 'The policy review does not expose the internal delivery ID')
    await button(page, 'Cancel').click()
    await page.waitForSelector(confirmation, { hidden: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })
    await page.waitForFunction(reference => document.activeElement?.closest('tr')?.textContent.includes(reference), {}, missions[0].publicReference)
    assert.equal(await page.$eval(statusFilter, element => element.value), 'CREATED')
    await page.select(statusFilter, '')

    await page.evaluate(() => {
      sessionStorage.setItem('sequo_admin_control_pending:fixture-owner:delivery-mission-detail:fixture-awaiting', JSON.stringify({
        actorId: 'fixture-owner', controlId: 'delivery-mission-detail', actionId: 'assign-policy',
        values: { missionId: 'fixture-awaiting', reason: 'Saved fixture reason', idempotencyKey: 'fixture-saved-retry' },
        acknowledged: false,
      }))
    })
    await clickDelivery(page, missions[0].publicReference, 'Open delivery')
    await page.waitForSelector('.pending-action-tools', { visible: true })
    assert.equal(await page.$eval('.action-form textarea', field => field.value), 'Saved fixture reason')
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await clickDelivery(page, missions[2].publicReference, 'Open delivery')
    await waitForText(page, 'The rider keeps the parcel')
    assert.equal(await visibleCount(page, '.pending-action-tools'), 0)
    assert.equal(await page.$eval(actionChoice, select => {
      const manual = [...select.options].find(option => option.value === 'assign')
      return !manual || manual.disabled || manual.textContent.includes('unavailable')
    }), true)
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await clickDelivery(page, completedRelayReference, 'Open delivery')
    const journey = '.delivery-journey'
    const timeline = `${journey} .journey-timeline`
    await page.waitForSelector(`${timeline} [data-event-kind="COLLECTED_AT_RELAY"] time`, { visible: true })
    const eventsShown = await page.$$eval(`${timeline} [data-event-kind]`, rows => rows.map(row => ({
      kind: row.dataset.eventKind, at: row.querySelector('time')?.dateTime,
      text: row.textContent,
    })))
    assert.deepEqual(eventsShown.map(({ kind, at }) => [kind, Date.parse(at)]), relayEvents.map(({ kind, at }) => [kind, Date.parse(at)]))
    assert.match(eventsShown[3].text, /Fixture merchant/)
    assert.match(eventsShown[4].text, /Fixture relay/)
    assert.match(eventsShown[5].text, /Fixture relay/)
    const completedJourney = await page.$eval(journey, element => element.innerText)
    assert.match(completedJourney, /30(?:\s*min)?\s*[–-]\s*50/)
    assert.match(completedJourney, /52\s*min/)
    assert.doesNotMatch(completedJourney, /RELEASED_BY_RELAY|fixture-relay-complete/)
    if (process.env.DELIVERY_JOURNEY_SCREENSHOT) {
      await page.screenshot({ path: process.env.DELIVERY_JOURNEY_SCREENSHOT, fullPage: true })
    }
    await page.click('.admin-language-switch button[aria-label="Français"]')
    await page.waitForFunction(selector => /(?:retrait|retiré|récupéré|collecté)/i.test(document.querySelector(selector)?.textContent ?? ''), {},
      `${timeline} [data-event-kind="COLLECTED_AT_RELAY"]`)
    await page.click('.admin-language-switch button[aria-label="English"]')
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await clickDelivery(page, deliveredHomeReference, 'Open delivery')
    await page.waitForSelector(`${timeline} [data-event-kind="DELIVERED"] time`, { visible: true })
    const legacyKinds = await page.$$eval(`${timeline} [data-event-kind]`, rows => rows.map(row => row.dataset.eventKind))
    assert.deepEqual(legacyKinds, ['CREATED', 'DELIVERED'], 'A recorded final handoff does not fabricate earlier pickup milestones')
    assert.doesNotMatch(await page.$eval(journey, element => element.innerText), /99172788|Fixture private street|Fixture Recipient/)
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await clickDelivery(page, returnedRelayReference, 'Open delivery')
    await page.waitForSelector(`${timeline} [data-event-kind="RETURNED_TO_MERCHANT"] time`, { visible: true })
    const returnedOverview = await page.$eval(`${journey} .journey-overview`, element => element.innerText)
    assert.match(returnedOverview, /returned/i)
    assert.doesNotMatch(returnedOverview, /ready for collection|customer pickup/i)
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await button(page, 'Dispatch tools').click()
    await waitForText(page, 'Dispatch tools')
    assert.equal(await visibleCount(page, deliveryTable), 0)
    assert.equal(await visibleCount(page, '.workspace-layer .control-workspace'), 0)
    await page.select('.workspace-tool-picker select', 'delivery-missions')
    await page.waitForFunction(() => document.body.textContent.includes('Dispatch ready merchant orders'))
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await button(page, 'Grouped deliveries').click()
    await waitForText(page, 'Grouping and cooperative approval')
    assert.equal(await visibleCount(page, deliveryTable), 0)
    await button(page, 'Back to deliveries').click()
    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })

    await button(page, 'Delivery reports').click()
    await waitForText(page, 'Recorded delivery amounts')
    assert.equal(await visibleCount(page, deliveryTable), 0)
    await page.waitForSelector('table[aria-label="Delivery missions"]', { visible: true })
    assert.ok(await page.$$eval('table[aria-label="Delivery missions"] th', cells => cells.length > 3))

    await page.goto(`${origin}/#riders`)
    await waitForText(page, 'Fixture courier')
    await button(page, 'Rider details').click()
    const riderDetails = '.workspace-layer .record-sections'
    await page.waitForSelector(`${riderDetails} .operational-facts`, { visible: true })
    const profile = await page.$eval(riderDetails, node => node.innerText)
    assert.match(profile, /Fixture courier/)
    assert.match(profile, /Employment type/)
    assert.match(profile, /Motorcycle/)
    assert.match(profile, /Active deliveries\s+0/)
    assert.doesNotMatch(profile, /1,500|raw workforce|record details|Not listed/i)
    assert.equal(await page.$eval(`${riderDetails} details`, item => item.open), false)
    await page.click(`${riderDetails} details > summary`)
    const changes = await page.$$eval(`${riderDetails} .record-history-list li`, rows => rows.map(row => ({
      text: row.innerText,
      at: row.querySelector('time').dateTime,
    })))
    assert.deepEqual(changes.map(item => Date.parse(item.at)), workforceHistory.toReversed().map(item => Date.parse(item.createdAt)))
    assert.match(changes[1].text, /Employment type changed/)
    assert.match(changes[1].text, /Independent rider/)
    assert.match(changes[1].text, /Reviewed approved work arrangement/)
    assert.doesNotMatch(await page.$eval('.workspace-layer', node => node.textContent),
      /HIDDEN_RAW|hidden-rider-id|hidden-workforce-event|PRIVATE_FIXTURE_DATA|internal-actor-id/)
    if (process.env.RIDER_RECORD_SCREENSHOT) {
      await page.screenshot({ path: process.env.RIDER_RECORD_SCREENSHOT, fullPage: true })
    }
    await page.click('.admin-language-switch button[aria-label="Français"]')
    await waitForText(page, 'Modifications du contrat')
    await page.click('.admin-language-switch button[aria-label="English"]')

    const riderTabs = '.record-pane-nav [role="tab"]'
    const selectedRiderTab = `${riderTabs}[aria-selected="true"]`
    const tabSummary = await page.$$eval(riderTabs, tabs => tabs.map(tab => {
      const panel = document.getElementById(tab.getAttribute('aria-controls'))
      return { label: tab.textContent.trim(), selected: tab.getAttribute('aria-selected') === 'true',
        tabIndex: tab.tabIndex, inTablist: Boolean(tab.closest('[role="tablist"]')),
        panelLinked: panel?.getAttribute('role') === 'tabpanel' && panel?.getAttribute('aria-labelledby') === tab.id,
        panelVisible: Boolean(panel?.getClientRects().length) }
    }))
    assert.deepEqual(tabSummary.map(tab => tab.label), [
      'Rider details', 'Availability', 'Delivery history', 'Recorded pay', 'Edit profile', 'Enrollment history',
    ])
    assert.ok(tabSummary.every(tab => tab.inTablist && tab.panelLinked))
    assert.deepEqual(tabSummary.filter(tab => tab.selected && tab.panelVisible && tab.tabIndex === 0).map(tab => tab.label), ['Rider details'])
    assert.ok(tabSummary.slice(1).every(tab => !tab.selected && !tab.panelVisible && tab.tabIndex === -1))

    const focusedLabel = () => page.evaluate(() => document.activeElement?.textContent.trim())
    const availabilityReads = requestLog.filter(item => item.pathname === availabilityPath).length
    await page.focus(selectedRiderTab)
    await page.keyboard.press('End')
    assert.equal(await focusedLabel(), 'Enrollment history')
    await page.keyboard.press('ArrowRight')
    assert.equal(await focusedLabel(), 'Rider details')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await focusedLabel(), 'Enrollment history')
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    assert.equal(await focusedLabel(), 'Availability')
    assert.equal(await page.$eval(selectedRiderTab, tab => tab.textContent.trim()), 'Rider details')
    assert.equal(requestLog.filter(item => item.pathname === availabilityPath).length, availabilityReads)
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === availabilityPath && response.ok()),
      page.keyboard.press('Enter'),
    ])
    await waitForText(page, 'Dispatch availability')
    assert.equal(await page.$eval(selectedRiderTab, tab => tab.textContent.trim()), 'Availability')
    assert.equal(await visibleCount(page, '.workspace-layer [role="tabpanel"]'), 1)
    await page.keyboard.press('Home')
    await page.keyboard.press('Space')
    await waitForText(page, 'Employment type')
    assert.equal(await page.$eval(selectedRiderTab, tab => tab.textContent.trim()), 'Rider details')

    const linkedAccount = await page.waitForSelector('::-p-aria(View linked account[role="button"])', { visible: true })
    assert.equal(await linkedAccount.evaluate(link => link.closest('[role="tablist"]') === null), true)
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/web/users/fixture-staff/access' && response.ok()),
      linkedAccount.click(),
    ])
    await waitForText(page, 'User account details')

    await page.goto(`${origin}/#users`)
    await waitForText(page, 'Fixture staff')
    assert.equal(await visibleCount(page, '.action-form'), 0)
    const userSearch = '.workspace-primary .filters input[type="search"]'
    await page.click(userSearch)
    const searchResponse = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/admin/web/users/search' && url.searchParams.get('q') === 'staff' && response.ok()
    })
    for (const letter of 'staff') {
      await page.keyboard.type(letter)
      assert.equal(await page.$eval(userSearch, input => input === document.activeElement), true, 'Typing keeps focus while results are loading')
    }
    await searchResponse
    await waitForText(page, 'Fixture staff')
    assert.deepEqual(await page.$eval(userSearch, input => ({ text: input.value, focused: input === document.activeElement })),
      { text: 'staff', focused: true }, 'Rendering search results keeps the same field focused')
    await page.locator('.user-row-select').click()
    await button(page, 'Open full profile').click()
    await waitForText(page, 'Account access and roles')
    assert.equal(requestLog.some(item => item.pathname === '/api/admin/web/users/fixture-staff/access' && item.token === 'fixture-owner'), true)
    await page.waitForFunction(() => {
      const grantRole = document.querySelector('.workspace-layer .control-action-area option[value="grant-role"]')
      return grantRole && !grantRole.disabled
    })

    await page.reload()
    await waitForText(page, 'Fixture staff')
    await button(page, 'Account tools').click()
    await page.waitForFunction(() => document.querySelector('.workspace-tool-picker select')?.textContent.includes('Add personnel account'))

    const operator = await newFixturePage(browser, origin, 'fixture-operations', errors)
    await operator.goto(`${origin}/#users`)
    await waitForText(operator, 'Fixture staff')
    await button(operator, 'Account tools').click()
    await waitForText(operator, 'Account tools')
    await operator.waitForSelector('.workspace-tool-picker select', { visible: true })
    assert.equal(await operator.$eval('.workspace-tool-picker select', select => select.textContent.includes('Add personnel account')), false)
    await operator.keyboard.press('Escape')
    await button(operator, 'Open full profile').click()
    await operator.waitForSelector('.workspace-layer .permission-notice', { visible: true })
    assert.match(await operator.$eval('.workspace-layer .permission-notice', notice => notice.textContent), /staff manager|owner|permission/i)
    assert.equal(await visibleCount(operator, '.workspace-layer .control-action-buttons, .workspace-layer .action-form'), 0)
    await operator.click('.admin-language-switch button[aria-label="Français"]')
    await operator.waitForFunction(() => /responsable du personnel|propriétaire|autorisation/i.test(
      document.querySelector('.workspace-layer .permission-notice')?.textContent ?? ''))
    await operator.click('.admin-language-switch button[aria-label="English"]')

    await operator.goto(`${origin}/#merchants`)
    await button(operator, 'View team').click()
    await operator.waitForSelector('.workspace-layer .permission-notice', { visible: true })
    assert.match(await operator.$eval('.workspace-layer .permission-notice', notice => notice.textContent), /change the merchant team/i)
    assert.equal(await visibleCount(operator, '.workspace-layer .control-action-buttons, .workspace-layer .action-form'), 0)

    const manager = await newFixturePage(browser, origin, 'fixture-manager', errors)
    await manager.goto(`${origin}/#users`)
    for (const [name, editable, signInEditable] of [
      ['Fixture staff', false, false], ['Fixture personnel', true, true],
      ['Fixture customer', true, false], ['Fixture manager', false, false],
    ]) {
      const row = await manager.waitForFunction(displayName => [...document.querySelectorAll('.user-row-select')]
        .find(item => item.getClientRects().length && item.querySelector('strong')?.textContent === displayName), {}, name)
      await row.asElement().click()
      await button(manager, 'Open full profile').click()
      if (editable) {
        await manager.waitForFunction(() => {
          const grantRole = document.querySelector('.workspace-layer .control-action-area option[value="grant-role"]')
          return grantRole && !grantRole.disabled
        })
        assert.equal(await manager.$eval('.workspace-layer .control-action-area select', select =>
          [...select.options].some(option => option.value === 'access' && !option.disabled)), signInEditable)
        await manager.select('.workspace-layer .control-action-area select', 'grant-role')
        await manager.waitForSelector('.workspace-layer .action-form', { visible: true })
        assert.equal(await manager.$eval('.workspace-layer .action-form', form =>
          [...form.querySelectorAll('option')].some(option => ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'].includes(option.value))), false)
      } else {
        await manager.waitForSelector('.workspace-layer .permission-notice', { visible: true })
        assert.equal(await visibleCount(manager, '.workspace-layer .control-action-buttons, .workspace-layer .action-form'), 0)
      }
      await manager.keyboard.press('Escape')
      await manager.waitForSelector('.users-table', { visible: true })
    }

    await manager.goto(`${origin}/#merchants`)
    await button(manager, 'Manage team').click()
    await manager.waitForFunction(() => {
      const setMembership = document.querySelector('.workspace-layer .control-action-area option[value="set-membership"]')
      return setMembership && !setMembership.disabled
    })
    await manager.select('.workspace-layer .control-action-area select', 'set-membership')
    await manager.waitForSelector('.workspace-layer .action-form option[value="MERCHANT_STAFF"]')
    const memberField = '.workspace-layer .action-form .reference-input input:not([type="checkbox"])'
    const targetInput = '.action-form .action-field-grid > label:nth-of-type(2) .reference-input input:not([type="checkbox"])'
    await manager.waitForSelector(targetInput, { visible: true })
    await manager.locator('.workspace-layer .action-form textarea').fill('Review the team membership of the selected account')
    const chooseTeamAccount = async (target) => {
      await Promise.all([
        manager.waitForResponse(response => new URL(response.url()).pathname === '/api/references/resolve' &&
          response.ok() && JSON.parse(response.request().postData()).reference === target.publicReference),
        manager.locator(targetInput).fill(target.publicReference),
      ])
      await manager.waitForFunction(selector => [...document.querySelectorAll(selector)].every(input =>
        !input.parentElement.textContent.includes('Verifying reference')), {}, memberField)
      await manager.select('.workspace-layer .action-form select:has(option[value="MERCHANT_STAFF"])', 'MERCHANT_STAFF')
      await button(manager, 'Review action').click()
    }
    await chooseTeamAccount(staff)
    await waitForText(manager, 'You do not have permission to change merchant access for this account.')
    assert.equal(await visibleCount(manager, '.workspace-layer [role="dialog"]'), 0)
    await chooseTeamAccount(shopStaff)
    await manager.waitForSelector('[role="dialog"]', { visible: true })
    await button(manager, 'Cancel').click()

    await operator.goto(`${origin}/#riders`)
    await waitForText(operator, 'Fixture courier')
    await button(operator, 'Rider details').click()
    await operator.waitForSelector(selectedRiderTab, { visible: true })
    const operatorTabs = await operator.$$eval(riderTabs, tabs => tabs.map(tab => tab.textContent.trim()))
    assert.ok(operatorTabs.includes('Enrollment history'))
    assert.ok(!operatorTabs.includes('Edit profile'))

    const outsider = await newFixturePage(browser, origin, 'fixture-customer', errors)
    await outsider.goto(`${origin}/deliveries`)
    await waitForText(outsider, 'This account is not allowed to use SEQUO Admin.')
    assert.equal(requestLog.some(item => item.pathname === '/api/admin/web/deliveries' && item.token === 'fixture-customer'), false)
    assert.equal(requestLog.some(item => item.method !== 'GET' && item.pathname !== '/api/references/resolve'), false)

    assert.deepEqual(errors, [])
    console.log('PASS clean URLs, reload, browser history and legacy bookmarks, layered deliveries, riders, reports and history, keyboard tabs, bilingual role and account-scope controls, and zero operational writes')
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
