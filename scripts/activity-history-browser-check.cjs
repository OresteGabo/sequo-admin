/* Exercises Activity History against a same-origin synthetic API. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const activityPath = '/api/admin/web/activity'
const olderActor = { kind: 'USER', id: 'older-fixture-owner', publicReference: 'A12-345-6BJ' }
const rows = Array.from({ length: 54 }, (_, index) => ({
  id: `entry-${index + 1}`,
  operationId: `activity-operation-${index + 1}`,
  phase: 'HTTP_SUCCEEDED',
  actorUserId: index === 53 ? olderActor.id : 'fixture-owner',
  actorRoles: 'SUPER_ADMIN',
  action: index === 53 ? 'Older relay event' : `Fixture event ${index + 1}`,
  targetReference: index === 53 ? 'relayPointId=fixture-old-relay' : `orderId=fixture-order-${index + 1}`,
  httpStatus: 200,
  createdAt: index === 53 ? '2026-03-05T13:00:00Z' : new Date(Date.UTC(2026, 2, 6, 13, 53 - index)).toISOString(),
}))
const formats = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const requests = []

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
      ['actorUserId', 'targetReference', 'operationId'].every(key => !params[key] || row[key] === params[key]) &&
      (!params.since || Date.parse(row.createdAt) >= Date.parse(params.since)) &&
      (!params.until || Date.parse(row.createdAt) < Date.parse(params.until))
    ))
    return json(matching.slice(start, start + Number(params.limit ?? 50)))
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
    await page.setViewport({ width: 1440, height: 1000 })
    await page.emulateTimezone('UTC')
    await page.setRequestInterception(true)
    page.on('request', request => {
      void (new URL(request.url()).origin === origin ? request.continue() : request.abort())
    })
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('sequo_admin_access_token', 'fixture-access')
      const schedule = window.setInterval
      window.setInterval = (callback, delay, ...args) => {
        if (delay === 30_000) window.runWorkspacePoll = () => callback(...args)
        return schedule.call(window, callback, delay, ...args)
      }
    })
    await page.goto(`${origin}/#audit`)

    const waitForRow = (text) => page.waitForFunction(value =>
      [...document.querySelectorAll('.control-workspace tbody tr')].some(row => row.textContent.includes(value)), {}, text)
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

    await waitForRow('Fixture event 50')
    assert.equal(await rowCount(), 50)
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
    await waitForRow('Older relay event')
    assert.equal(await rowCount(), 4)
    assert.equal(requests.at(-1).params.page, '1')
    await button('Previous').click()
    await waitForRow('Fixture event 50')
    assert.equal(await rowCount(), 50)
    assert.equal(Number(requests.at(-1).params.page ?? 0), 0)
    await button('Next').click()
    await waitForRow('Older relay event')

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
    await waitForRow('Older relay event')
    assert.equal(Number(requests.at(-1).params.page ?? 0), 0)
    assert.match(requests.at(-1).params.since, /^2026-03-05T/)
    assert.match(requests.at(-1).params.until, /^2026-03-06T/)

    await openSearch()
    await button('Clear search').click()
    await waitForRow('Fixture event 50')
    assert.equal(requests.at(-1).params.since, undefined)

    await openSearch()
    await page.click(`${searchPanel} details summary`)
    await setField('Actor reference', 'invalid')
    await page.waitForSelector(`${searchPanel} button[type="submit"]:disabled`)
    await setField('Actor reference', olderActor.publicReference)
    await page.waitForSelector(`${searchPanel} button[type="submit"]:enabled`)
    await setField('Target reference', 'relayPointId=fixture-old-relay')
    await setField('Operation ID', 'activity-operation-54')
    await button('Apply').click()
    await waitForRow('Older relay event')
    assert.equal(await rowCount(), 1)
    assert.equal(requests.at(-1).params.actorUserId, olderActor.id)
    assert.equal(requests.at(-1).params.targetReference, 'relayPointId=fixture-old-relay')
    assert.equal(requests.at(-1).params.operationId, 'activity-operation-54')

    await openSearch()
    await button('Clear search').click()
    await waitForRow('Fixture event 50')
    await openSearch()
    await setField('Search this page', 'Fixture event 19')
    await button('Apply').click()
    await page.waitForFunction(() => document.querySelectorAll('.control-workspace tbody tr').length === 1)
    await waitForRow('Fixture event 19')
    assert.equal(requests.at(-1).params.operationId, undefined)
    assert.ok(requests.every(request => request.method === 'GET'))
    assert.deepEqual(errors, [])
    console.log('PASS: collapsed Activity History search, keyboard dismissal, pagination, server date and exact filters, unapplied drafts during polling, clear, and current-page search. Local HTTP fixture only.')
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
