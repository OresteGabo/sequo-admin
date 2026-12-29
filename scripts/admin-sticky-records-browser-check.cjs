/* Exercises scrolling and record selection with a same-origin API fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const token = 'sticky-fixture-operations'
const target = 44
const sequence = index => String(101 + index).padStart(6, '0')
const time = '2026-03-05T13:00:00Z'

const merchants = Array.from({ length: 50 }, (_, index) => ({
  id: `merchant-${index}`, name: `Fixture merchant ${index}`,
  publicReference: encodeReference('MERCHANT', sequence(index)), commissionRateBps: 1500,
  ownerUserId: `person-${index}`, ownerReference: encodeReference('USER', sequence(index)), status: 'ACTIVE',
}))
const orders = Array.from({ length: 50 }, (_, index) => ({
  id: `order-${index}`, publicReference: encodeReference('ORDER', sequence(index)),
  customerId: `person-${index}`, customerReference: encodeReference('USER', sequence(index)),
  route: 'DOMICILE', serviceLevel: 'Regular', fulfillmentPriority: 'Standard',
  itemSubtotalCfa: 3100 + index, deliveryFeeCfa: 500, totalCfa: 3600 + index,
  paymentProvider: 'yas_togo', paymentStatus: 'Validated', orderStatus: 'DELIVERED', createdAt: time,
}))
const users = Array.from({ length: 50 }, (_, index) => ({
  id: `person-${index}`, displayName: `Fixture user ${index}`, provider: 'Google',
  publicReference: encodeReference('USER', sequence(index)), active: true, roles: ['CUSTOMER'], status: 'ACTIVE',
}))
const riders = Array.from({ length: 50 }, (_, index) => ({
  id: `rider-${index}`, displayName: `Fixture rider ${index}`, status: 'ACTIVE',
  publicReference: encodeReference('COURIER', sequence(index)), vehicleType: 'Moto', workforceType: 'Freelancer',
  dispatchStatus: index === target ? 'ASSIGNED' : 'AVAILABLE', paused: false, completedMissionCount: index,
  missions: index === target ? Array.from({ length: 15 }, (_, mission) => ({
    id: `assignment-${mission}`, publicReference: encodeReference('DELIVERY', sequence(mission)),
    orderId: orders[mission].id, orderReference: orders[mission].publicReference,
    status: 'CREATED', deliveryMode: 'STANDARD', destinationType: 'CUSTOMER_ADDRESS', updatedAt: time,
  })) : [],
}))

const writes = []
const server = http.createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
  const json = (value, status = 200) =>
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(value))

  if (pathname.startsWith('/api/')) {
    if (request.method !== 'GET') {
      writes.push(pathname)
      return json({ message: 'Unexpected write' }, 405)
    }
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (request.headers.authorization !== `Bearer ${token}`) return json({}, 401)
    if (pathname === '/api/auth/me') return json({ id: token, displayName: 'Fixture operator', active: true, roles: ['ADMIN'] })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
    if (pathname === '/api/admin/web/orders') return json(orders)
    if (pathname === '/api/admin/web/orders/queue') return json({
      rows: orders.map(order => ({ ...order, queueSignals: [] })),
      page: 0, pageSize: 50, total: orders.length, pendingCount: 0, attentionCount: 0,
      evaluatedAt: time, nextDeadlineAt: null,
    })
    if (pathname === '/api/admin/web/rider-roster') return json({ riders })
    if (pathname === '/api/admin/web/merchants/search' || pathname === '/api/admin/web/users/search') {
      const page = Number(searchParams.get('page') ?? 0)
      const limit = Number(searchParams.get('limit') ?? 50)
      const rows = pathname.includes('/merchants/') ? merchants : users
      return json({ items: rows.slice(page * limit, (page + 1) * limit), page, limit, hasNext: false })
    }
    return json({}, 404)
  }

  const file = path.resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end()
  response.setHeader('Content-Type', assetTypes[path.extname(file)] || 'text/html')
  response.end(fs.readFileSync(file))
})

const cases = [
  { path: 'merchants', rows: '.merchant-row.selectable-row', expected: merchants[target].name },
  { path: 'orders', rows: '.order-row.selectable-row', expected: '3,144 CFA' },
  { path: 'users', rows: '.user-row-select', expected: users[target].displayName },
  { path: 'riders', rows: '.roster-rider-button', clickCell: 'td:nth-child(2)', expected: riders[target].displayName },
]

async function chooseDeepRow(page, origin, testCase) {
  await page.goto(`${origin}/#${testCase.path}`)
  await page.waitForFunction(({ rows, target }) => document.querySelectorAll(rows).length > target, {}, { rows: testCase.rows, target })
  await page.waitForSelector('.record-preview', { visible: true })
  const before = await page.evaluate(async ({ rows, target, clickCell }) => {
    const row = document.querySelectorAll(rows)[target]
    row.scrollIntoView({ block: 'center', behavior: 'instant' })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const clickTarget = clickCell ? row.closest('tr').querySelector(clickCell) : row
    const bounds = clickTarget.getBoundingClientRect()
    const x = bounds.left + Math.min(bounds.width / 2, 120)
    const y = bounds.top + bounds.height / 2
    return { x, y, scrollY: window.scrollY, reached: clickTarget.contains(document.elementFromPoint(x, y)) }
  }, { rows: testCase.rows, target, clickCell: testCase.clickCell })
  assert.ok(before.scrollY > 700, `${testCase.path} must exercise more than one viewport of scrolling`)
  assert.equal(before.reached, true, `${testCase.path} row remains reachable after scrolling at viewport width ${page.viewport().width}`)
  await page.mouse.click(before.x, before.y)
  await page.waitForFunction(value => document.querySelector('.record-preview')?.innerText.includes(value), {}, testCase.expected)
  return before
}

async function verifySticky(page, testCase, before) {
  const metrics = await page.evaluate(() => {
    const header = document.querySelector('.page-heading.sticky-workspace-heading')
    const topbar = document.querySelector('.topbar')
    const preview = document.querySelector('.record-preview')
    const measured = element => {
      const { top, bottom } = element.getBoundingClientRect()
      return { top, bottom, position: getComputedStyle(element).position }
    }
    return {
      header: measured(header), topbar: measured(topbar), preview: measured(preview),
      viewportHeight: window.innerHeight, scrollY: window.scrollY,
      actions: [...header.querySelectorAll('.page-actions button')].map(button => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return {
          ...measured(button), label: button.textContent.trim(),
          reachable: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        }
      }),
      previewScrollHeight: preview.scrollHeight, previewClientHeight: preview.clientHeight, previewOverflow: getComputedStyle(preview).overflowY,
    }
  })
  const name = testCase.path
  assert.ok(Math.abs(metrics.scrollY - before.scrollY) <= 1, `${name} selection did not move the page`)
  assert.equal(metrics.header.position, 'sticky', `${name} page heading is sticky`)
  assert.ok(Math.abs(metrics.header.top - metrics.topbar.bottom) <= 2, `${name} page heading sits immediately below the app bar`)
  assert.equal(metrics.preview.position, 'sticky', `${name} preview is sticky`)
  assert.ok(metrics.preview.top >= metrics.header.bottom - 1, `${name} preview does not overlap pinned controls`)
  assert.ok(metrics.preview.bottom <= metrics.viewportHeight + 1, `${name} preview fits in the viewport`)
  assert.ok(metrics.actions.length > 0 && metrics.actions.every(action =>
    action.reachable && action.top >= metrics.topbar.bottom - 1 && action.bottom <= metrics.header.bottom + 1), `${name} tools stay visible in the heading`)
  if (name === 'merchants') assert.ok(['Merchant tools', 'Export'].every(label =>
    metrics.actions.some(action => action.label === label)), 'Merchant tools and Export remain in the pinned heading')
  if (name === 'riders') {
    assert.ok(metrics.previewScrollHeight > metrics.previewClientHeight, 'Long rider preview is bounded')
    assert.ok(['auto', 'scroll'].includes(metrics.previewOverflow), 'Long rider preview can scroll to lower controls')
    const after = await page.$eval('.record-preview', preview => {
      preview.scrollTop = preview.scrollHeight
      const actions = preview.querySelector('.roster-actions')
      return { scrollTop: preview.scrollTop, pageScroll: window.scrollY, actionsBottom: actions.getBoundingClientRect().bottom,
        previewBottom: preview.getBoundingClientRect().bottom }
    })
    assert.ok(after.scrollTop > 0 && after.actionsBottom <= after.previewBottom, 'Rider actions stay reachable inside the pinned preview')
    assert.ok(Math.abs(after.pageScroll - before.scrollY) <= 1, 'Scrolling inside the rider preview preserves the selected row position')
  }
}

async function fixturePage(browser, origin, errors, width, height) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.setViewport({ width, height })
  page.on('pageerror', error => errors.push(error.message))
  await page.evaluateOnNewDocument(value => sessionStorage.setItem('sequo_admin_access_token', value), token)
  await page.setRequestInterception(true)
  page.on('request', request => {
    void (new URL(request.url()).origin === origin ? request.continue() : request.abort())
  })
  return page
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
    const page = await fixturePage(browser, origin, errors, 1440, 820)
    for (const testCase of cases) {
      const before = await chooseDeepRow(page, origin, testCase)
      await verifySticky(page, testCase, before)
      if (testCase.path === 'merchants' && process.env.STICKY_RECORD_SCREENSHOT) {
        await page.screenshot({ path: process.env.STICKY_RECORD_SCREENSHOT })
      }
    }
    const nextRiderButton = '.roster-row:nth-child(' + (target + 2) + ') .roster-rider-button'
    await page.focus(nextRiderButton)
    await page.keyboard.press('Enter')
    await page.waitForFunction(value => document.querySelector('.record-preview h2')?.textContent.trim() === value, {}, riders[target + 1].displayName)
    assert.equal(await page.$eval(nextRiderButton, button => button.getAttribute('aria-pressed')), 'true')
    assert.equal(await page.$eval(nextRiderButton, button => button === document.activeElement), true)

    const compact = await fixturePage(browser, origin, errors, 700, 700)
    for (const testCase of cases.filter(({ path }) => path === 'merchants' || path === 'riders')) {
      await chooseDeepRow(compact, origin, testCase)
      await compact.waitForFunction(() => {
        const preview = document.querySelector('.record-preview')
        const topbar = document.querySelector('.topbar')
        if (!preview || !topbar || !preview.contains(document.activeElement)) return false
        const { top } = preview.getBoundingClientRect()
        return top >= topbar.getBoundingClientRect().bottom - 1 && top < window.innerHeight
      })
      assert.equal(await compact.$eval('.record-preview', preview => getComputedStyle(preview).position), 'static')
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(writes, [])
    console.log('PASS pinned Admin titles, tools and selected records on four desktop pages, plus rider keyboard selection and compact merchant and rider layouts')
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
