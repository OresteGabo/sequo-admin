/* Exercises Activity History against a same-origin synthetic API. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const activityPath = '/api/admin/web/activity'
const olderActor = { kind: 'USER', id: 'older-fixture-owner', publicReference: 'A12-345-6BJ' }
const resolverAction = 'POST /api/references/resolve'
const unknownAction = 'PATCH /api/future-module/{recordId}'
const qrCheckAction = 'POST /api/admin-auth/mobile/login-requests/qr/preview'
const rows = Array.from({ length: 54 }, (_, index) => ({
  id: `entry-${index + 1}`,
  operationId: `activity-operation-${index + 1}`,
  phase: index === 18 ? 'AUTH_EVENT' : index === 20 || index === 21 ? 'HTTP_FAILED' : 'HTTP_SUCCEEDED',
  actorUserId: index === 53 ? olderActor.id : 'fixture-owner',
  actorRoles: index === 18 ? '' : 'SUPER_ADMIN',
  actorReference: index === 53 ? olderActor.publicReference : null,
  action: index === 53 ? 'PUT /api/admin/web/relay-sites/{id}/operator'
    : index === 18 ? 'ADMIN_AUTH LOGIN_REQUEST_EXCHANGED'
    : index === 20 ? unknownAction
    : index === 21 ? qrCheckAction
    : 'PUT /api/admin/web/users/{userId}/access',
  targetReference: index === 53 ? 'relayPointId=fixture-old-relay' : `orderId=fixture-order-${index + 1}`,
  httpStatus: index === 20 ? 502 : 200,
  createdAt: index === 53 ? '2026-03-05T13:00:00Z' : new Date(Date.UTC(2026, 2, 6, 13, 53 - index)).toISOString(),
}))
rows.unshift({
  id: 'hidden-lookup',
  operationId: 'resolver-operation',
  phase: 'HTTP_SUCCEEDED',
  actorUserId: 'fixture-owner',
  actorRoles: 'SUPER_ADMIN',
  action: resolverAction,
  targetReference: 'diagnosticTag=hidden-lookup',
  httpStatus: 204,
  createdAt: '2026-03-06T14:00:00Z',
})
const accountEvent = 'Change account access'
const relayEvent = 'Assign relay operator'
const signInEvent = 'Admin signed in'
const formats = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const requests = []
let simulateOlderApi = false

const server = http.createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
  const json = (value, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(value))
  }
  if (pathname === '/api/auth/me') {
    return json({ id: 'fixture-owner', displayName: 'Fixture Owner', active: true, roles: ['SUPER_ADMIN'] })
  }
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
  if (pathname === '/api/references/resolve' && request.method === 'POST') {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    if (body.kind === 'USER' && body.reference === (body.legacyId ? olderActor.id : olderActor.publicReference)) {
      return json(olderActor)
    }
    return json({ message: 'Fixture actor unavailable' }, 404)
  }
  if (pathname === activityPath) {
    const params = Object.fromEntries(searchParams)
    requests.push({ method: request.method, params })
    const start = Number(params.page ?? 0) * Number(params.limit ?? 50)
    const matching = rows.filter(row => (
      (simulateOlderApi || params.operationalOnly !== 'true' || row.action !== resolverAction) &&
      ['actorUserId', 'targetReference', 'operationId'].every(key => !params[key] || row[key] === params[key]) &&
      (!params.since || Date.parse(row.createdAt) >= Date.parse(params.since)) &&
      (!params.until || Date.parse(row.createdAt) < Date.parse(params.until))
    ))
    return json(matching.slice(start, start + Number(params.limit ?? 50)))
  }
  if (pathname === '/api/admin/monitoring/operations') {
    return json({ generatedAt: '2026-03-06T14:00:00Z', deliveryCapacity: { available: 2 } })
  }
  if (pathname.startsWith('/api/')) return json({ message: 'Fixture route unavailable' }, 404)

  const file = path.resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404)
    return response.end()
  }
  response.setHeader('Content-Type', formats[path.extname(file)] || 'text/html')
  response.end(fs.readFileSync(file))
})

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
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 1000 })
    await page.emulateTimezone('UTC')
    await page.setRequestInterception(true)
    page.on('request', request => {
      void (new URL(request.url()).origin === origin ? request.continue() : request.abort())
    })
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('sequo_admin_access_token', 'fixture-access')
      const schedule = window.setTimeout
      window.setTimeout = (callback, delay, ...args) => {
        const timer = schedule.call(window, callback, delay, ...args)
        if (delay === 30_000) window.runWorkspacePoll = () => {
          window.clearTimeout(timer)
          callback(...args)
        }
        return timer
      }
    })
    await page.goto(`${origin}/#audit`)

    const waitForRow = (text) => page.waitForFunction(value =>
      [...document.querySelectorAll('.control-workspace tbody tr')].some(row => row.textContent.includes(value)), {}, text)
    const rowDetails = (action) => page.$$eval('.control-workspace tbody tr', (rows, label) =>
      rows.map(row => [...row.cells].map(cell => cell.textContent.trim()))
        .find(cells => cells[1] === label)?.slice(2), action)
    const rowCount = () => page.$$eval('.control-workspace tbody tr', rows => rows.length)
    const searchTrigger = 'button[aria-label="Search activity"]'
    const searchPanel = '.activity-search-panel'
    const button = (label) => page.locator(`::-p-aria(${label}[role="button"])`)
    async function openSearch() {
      if (await page.$eval(searchTrigger, button => button.getAttribute('aria-expanded')) === 'false') {
        await page.click(searchTrigger)
      }
      await page.waitForSelector(searchPanel, { visible: true })
    }
    async function setField(label, value) {
      await page.$eval(searchPanel, (panel, label, value) => {
        const field = [...panel.querySelectorAll('input')].find(input =>
          input.getAttribute('aria-label') === label || [...input.labels ?? []].some(el => el.textContent.trim().startsWith(label)))
        if (!field) throw new Error(`Missing activity filter: ${label}`)
        field.value = value
        field.dispatchEvent(new Event('input', { bubbles: true }))
        field.dispatchEvent(new Event('change', { bubbles: true }))
      }, label, value)
    }

    await waitForRow(signInEvent)
    assert.equal(await rowCount(), 50)
    await waitForRow(accountEvent)
    assert.deepEqual(await page.$$eval('.control-workspace thead th', headers => headers.map(cell => cell.textContent.trim())),
      ['When', 'Activity', 'Performed by', 'Result'])
    const body = await page.$eval('.control-workspace tbody', table => table.textContent)
    assert.doesNotMatch(body, /HTTP|POST \/api|PATCH \/api|future-module|fixture-order|activity-operation|fixture-owner|\b502\b/)
    assert.match(body, /Request failed/)
    assert.deepEqual(await rowDetails(signInEvent), ['Account recorded', 'Completed'])
    assert.deepEqual(await rowDetails('Check sign-in QR code'), ['Owner', 'Request failed'])
    await page.click('.admin-language-switch button[aria-label="Français"]')
    await waitForRow('Connexion admin réussie')
    assert.deepEqual(await rowDetails('Connexion admin réussie'), ['Compte identifié', 'Terminée'])
    await page.click('.admin-language-switch button[aria-label="English"]')
    await waitForRow(signInEvent)
    assert.equal(await page.$('.control-workspace tbody button'), null)
    assert.equal(await page.$('.control-workspace .record-details'), null)
    assert.equal(requests.at(-1).params.operationalOnly, 'true')
    assert.equal(await page.$('.control-workspace .control-filter-grid'), null)
    assert.equal(await page.$('.control-workspace .search-field input'), null)
    assert.equal(await page.$eval(searchTrigger, button => button.getAttribute('aria-expanded')), 'false')

    await openSearch()
    await page.waitForFunction(() => document.activeElement?.type === 'search')
    await page.keyboard.press('Escape')
    await page.waitForSelector(searchPanel, { hidden: true })
    assert.equal(await page.$eval(searchTrigger, button => document.activeElement === button), true)
    await openSearch()
    await page.click('.control-workspace .panel-heading h3')
    await page.waitForSelector(searchPanel, { hidden: true })

    await button('Next').click()
    await waitForRow(relayEvent)
    assert.equal(await rowCount(), 4)
    await waitForRow(olderActor.publicReference)
    assert.equal(requests.at(-1).params.page, '1')
    await button('Previous').click()
    await waitForRow(signInEvent)
    assert.equal(await rowCount(), 50)
    assert.equal(Number(requests.at(-1).params.page ?? 0), 0)
    await button('Next').click()
    await waitForRow(relayEvent)

    await openSearch()
    await setField('From', '2026-03-05T00:00')
    await setField('Until', '2026-03-06T00:00')
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === activityPath && response.ok()),
      page.evaluate(() => window.runWorkspacePoll()),
    ])
    assert.equal(requests.at(-1).params.page, '1')
    assert.equal(requests.at(-1).params.since, undefined, 'Polling must keep using the applied filters')
    assert.equal(await page.$eval(`${searchPanel} input[type="datetime-local"]`, input => input.value), '2026-03-05T00:00')
    await button('Apply').click()
    await page.waitForFunction(() => document.querySelectorAll('.control-workspace tbody tr').length === 1)
    await waitForRow(relayEvent)
    assert.equal(Number(requests.at(-1).params.page ?? 0), 0)
    assert.match(requests.at(-1).params.since, /^2026-03-05T/)
    assert.match(requests.at(-1).params.until, /^2026-03-06T/)

    await openSearch()
    await button('Clear search').click()
    await waitForRow(signInEvent)
    assert.equal(requests.at(-1).params.since, undefined)

    await openSearch()
    await page.click(`${searchPanel} details summary`)
    await setField('Actor reference', 'invalid')
    await page.waitForSelector(`${searchPanel} button[type="submit"]:disabled`)
    await setField('Actor reference', olderActor.publicReference)
    await page.waitForSelector(`${searchPanel} button[type="submit"]:enabled`)
    assert.equal(await page.$eval(searchPanel, panel => panel.textContent.includes('Target reference')), false)
    await setField('Operation reference', 'activity-operation-54')
    await button('Apply').click()
    await waitForRow(relayEvent)
    assert.equal(await rowCount(), 1)
    assert.equal(requests.at(-1).params.actorUserId, olderActor.id)
    assert.equal(requests.at(-1).params.targetReference, undefined)
    assert.equal(requests.at(-1).params.operationId, 'activity-operation-54')

    await openSearch()
    await button('Clear search').click()
    await waitForRow(signInEvent)
    await openSearch()
    await setField('Search this page', signInEvent)
    await button('Apply').click()
    await page.waitForFunction(() => document.querySelectorAll('.control-workspace tbody tr').length === 1)
    await waitForRow(signInEvent)
    assert.equal(requests.at(-1).params.operationId, undefined)
    await openSearch()
    await setField('Search this page', 'future-module')
    await button('Apply').click()
    await page.waitForFunction(() => document.querySelectorAll('.control-workspace tbody tr').length === 0)
    await openSearch()
    simulateOlderApi = true
    await button('Clear search').click()
    await waitForRow(signInEvent)
    assert.equal(await rowCount(), 49, 'An older API may return a technical lookup in the page, but it stays hidden')
    await button('Next').click()
    await waitForRow(relayEvent)
    assert.equal(await rowCount(), 5, 'The fallback should keep paging using the result size returned by the API')
    assert.equal(requests.at(-1).params.page, '1')
    assert.ok(requests.every(request => request.method === 'GET' && request.params.operationalOnly === 'true'))

    await page.click('.workspace-history-menu summary')
    await button('Operational monitoring').click()
    await page.waitForSelector('.workspace-layer .control-workspace')
    await page.waitForFunction(() => document.querySelector('.workspace-layer .control-workspace')?.textContent.includes('Operational monitoring'))
    assert.deepEqual(errors, [])
    console.log('PASS: readable Activity events, hidden diagnostic fields and reference lookups, search and pagination, older API fallback, and related history. Local HTTP fixture only.')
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
