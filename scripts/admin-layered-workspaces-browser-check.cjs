/* Exercises layered Admin workspaces against a same-origin synthetic API. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const rolesByToken = { 'fixture-owner': ['SUPER_ADMIN'], 'fixture-operations': ['ADMIN'], 'fixture-customer': ['CUSTOMER'] }
const requestLog = []
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const courier = { id: 'fixture-courier', publicReference: 'TZ9-X8W-791', displayName: 'Fixture courier', status: 'ACTIVE', workforceType: 'Freelancer' }
const staff = { id: 'fixture-staff', publicReference: 'A12-345-6BJ', displayName: 'Fixture staff', active: true, roles: ['ADMIN'], status: 'ACTIVE', updatedAt: '2026-03-05T13:10:00Z' }
const missionBase = {
  orderId: 'fixture-order', orderReference: 'C12-345-6E6', deliveryMode: 'STANDARD', destinationType: 'CUSTOMER_ADDRESS',
  customerDeliveryFeeCfa: 500, courierFeeCfa: 450, shortfallCfa: 0, createdAt: '2026-03-05T13:00:00Z', updatedAt: '2026-03-05T13:10:00Z',
}
const missions = [
  { ...missionBase, id: 'fixture-awaiting', deliveryCode: 'D00-012-3YB', publicReference: 'D00-012-3YB', status: 'CREATED', courierId: null },
  { ...missionBase, id: 'fixture-assigned', deliveryCode: 'DZ9-X8W-7P3', publicReference: 'DZ9-X8W-7P3', status: 'OFFERED_TO_COURIER', courierId: courier.id,
    courierReference: courier.publicReference, assignmentWorkforceType: courier.workforceType, assignmentReason: 'Fixture assignment' },
  { ...missionBase, id: 'fixture-problem', deliveryCode: 'D00-012-49M', publicReference: 'D00-012-49M', status: 'PROBLEM_REPORTED', courierId: courier.id,
    courierReference: courier.publicReference, pickupAt: '2026-03-05T13:02:00Z',
    incident: { holder: 'RIDER', reasonCode: 'RECIPIENT_UNREACHABLE', nextAction: 'KEEP_PARCEL_AND_CONTACT_OPERATIONS', canResolveBeforePickup: false } },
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

  if (pathname.startsWith('/api/') && !roles?.some(role => role === 'SUPER_ADMIN' || role === 'ADMIN')) {
    return json({ message: 'Fixture admin role required' }, 403)
  }
  if (pathname === '/api/admin/web/deliveries') return json({ missions, merchantSubOrderCounts: { PACKED_READY: 2 } })
  if (pathname === '/api/delivery/missions') {
    const status = searchParams.get('status')
    return json(status ? missions.filter(mission => mission.status === status) : missions)
  }
  if (pathname === '/api/admin/web/couriers') return json([courier])
  if (pathname === `/api/admin/web/couriers/${courier.id}`) return json({ courier, payOverview: {}, history: [] })
  if (pathname === '/api/admin/web/users/search') {
    return json({ items: [staff],
      page: Number(searchParams.get('page') ?? 0), limit: 50, hasNext: false })
  }
  if (pathname === '/api/admin/web/users/fixture-staff/access') {
    return json({ user: staff, memberships: [], history: [] })
  }
  if (pathname === '/api/consolidations') return json([])
  if (pathname === '/api/references/resolve' && method === 'POST') {
    const body = await requestBody(request)
    const records = { COURIER: [courier], DELIVERY: missions, USER: [staff] }[body.kind] ?? []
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

  const file = path.resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`)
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
    await page.goto(`${origin}/#deliveries`)

    await page.waitForSelector(`${deliveryTable} tbody tr`, { visible: true })
    assert.equal(await visibleCount(page, 'table'), 1)
    assert.equal(await page.$$eval(`${deliveryTable} tbody tr`, rows => rows.length), 3)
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

    await page.goto(`${origin}/#users`)
    await waitForText(page, 'Fixture staff')
    assert.equal(await visibleCount(page, '.action-form'), 0)
    await button(page, 'Manage access').click()
    await waitForText(page, 'Account access and roles')
    assert.equal(requestLog.some(item => item.pathname === '/api/admin/web/users/fixture-staff/access' && item.token === 'fixture-owner'), true)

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

    const outsider = await newFixturePage(browser, origin, 'fixture-customer', errors)
    await outsider.goto(`${origin}/#deliveries`)
    await waitForText(outsider, 'This account is not allowed to use SEQUO Admin.')
    assert.equal(requestLog.some(item => item.pathname === '/api/admin/web/deliveries' && item.token === 'fixture-customer'), false)
    assert.equal(requestLog.some(item => item.method !== 'GET' && item.pathname !== '/api/references/resolve'), false)

    assert.deepEqual(errors, [])
    console.log('PASS layered Deliveries and Accounts, mission details and action review, table and focus restoration, isolated role controls, and zero operational writes')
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
