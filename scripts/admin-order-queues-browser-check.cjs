/*
 * Run from the Admin root after a same-origin LOCAL_FIXTURE build.
 * ADMIN_FIXTURE_DIST=/path/to/dist NODE_PATH=/path/to/browser-tools/node_modules node scripts/admin-order-queues-browser-check.cjs
 * Requires Playwright Core, Chrome, and the matching Playwright WebKit build.
 * Pass `chromium` or `webkit` to check just one engine.
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium, webkit } = require('playwright-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const mode = process.argv[2] || 'both'
assert.ok(['both', 'chromium', 'webkit'].includes(mode), `Unrecognized browser engine ${mode}`)
const base = 'http://127.0.0.1:39188'
const token = 'fixture-order-queue-operator'
const topic = '/topic/admin/operations/changes'
const cancellationId = 'fixture-cancellation'
const cancellationReason = 'The merchant cannot prepare this parcel.'
const cancellationNotice = 'Sequo is reviewing a merchant cancellation request.'
const fixtureProduct = 'Fixture cotton shirt'
const mimeTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const ids = {
  delivered: 'C00-000-1TV',
  awaiting: 'C00-000-2SX',
  delivery: 'C00-000-38E',
  preparation: 'C00-000-4ZH',
}
const orderStatuses = { delivered: 'DELIVERED', awaiting: 'ACCEPTED_FOR_FULFILLMENT', delivery: 'ACCEPTED_FOR_FULFILLMENT', preparation: 'ACCEPTED_FOR_FULFILLMENT' }
const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString()
const readyBy = minutes => new Date(Date.now() + minutes * 60_000).toISOString()
const order = (kind, queueSignals, created) => ({
  id: `internal-fixture-order-${kind}`,
  publicReference: ids[kind],
  customerId: 'internal-customer-secret',
  customerReference: 'A00-000-15Z',
  serviceLevel: 'REGULAR',
  route: 'POINT_DE_RELAI',
  fulfillmentPriority: 'STANDARD',
  customerFacingStatus: '',
  itemSubtotalCfa: 1600,
  deliveryFeeCfa: 550,
  totalCfa: 2150,
  paymentProvider: 'YAS_TOGO',
  paymentStatus: 'VALIDATED',
  orderStatus: orderStatuses[kind],
  queueSignals,
  createdAt: ago(created),
  updatedAt: ago(10),
})

function eventFrame(command, headers = {}, body = '') {
  return `${[command, ...Object.entries(headers).map(([name, value]) => `${name}:${value}`)].join('\n')}\n\n${body}\0`
}
function isAttention({ queueSignals }) {
  return queueSignals.some(signal => signal.reason === 'DELIVERY_PROBLEM' || (signal.dueAt && Date.parse(signal.dueAt) <= Date.now()))
}
async function installFixture(page, { deadline = false } = {}) {
  const preparationOrder = order('preparation', [{ reason: 'PREPARATION', since: ago(100), dueAt: ago(75) }], 100)
  preparationOrder.customerFacingStatus = 'SEQUO is reviewing a merchant cancellation request.'
  const cancellationAt = ago(5)
  const orders = [
    order('delivered', [], 10),
    order('awaiting', [{ reason: 'MERCHANT_RESPONSE', since: ago(9), dueAt: deadline ? new Date(Date.now() + 4000).toISOString() : readyBy(120) }], 20),
    order('delivery', [{ reason: 'DELIVERY_PROBLEM', since: ago(40), dueAt: null }], 40),
    preparationOrder,
  ]
  const requests = []
  const writes = []
  const detailReads = []
  let reviewStatus = 'OPEN'
  let reviewReads = 0
  let connection
  let gate
  let messageId = 0
  let failNextRead = false
  await page.addInitScript(auth => {
    localStorage.setItem('sequo_admin_language', 'en')
    sessionStorage.setItem('sequo_admin_access_token', auth)
  }, token)
  await page.routeWebSocket(`${base.replace('http:', 'ws:')}/ws`, socket => {
    socket.onMessage(message => {
      const command = String(message).split('\n')[0]
      if (command === 'CONNECT') socket.send(eventFrame('CONNECTED', { version: '1.2', 'heart-beat': '0,0' }))
      if (command === 'SUBSCRIBE' && String(message).includes(`destination:${topic}`)) connection = socket
    })
  })
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== base) return route.abort()
    const { pathname, searchParams } = url
    if (!pathname.startsWith('/api/')) {
      const asset = pathname.startsWith('/assets/') || pathname.startsWith('/brand/') ? pathname.slice(1) : 'index.html'
      const file = path.resolve(dist, asset)
      return route.fulfill({ contentType: mimeTypes[path.extname(file)] || 'application/octet-stream', path: file })
    }
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (pathname === '/api/references/resolve' && request.method() === 'POST') {
      const { kind, reference } = request.postDataJSON()
      const match = orders.find(item => item.id === reference || item.publicReference === reference)
      return kind === 'ORDER' && match ? json({ kind, id: match.id, publicReference: match.publicReference }) : json({}, 404)
    }
    if (request.method() !== 'GET') {
      writes.push(pathname)
      return json({}, 405)
    }
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (request.headers().authorization !== `Bearer ${token}`) return json({}, 401)
    if (pathname === '/api/auth/me') return json({ id: token, displayName: 'Fixture operator', active: true, roles: ['ADMIN'] })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
    if (pathname === '/api/admin/web/notifications/unread-count') return json({ unreadCount: 0, testEnabled: false })
    if (pathname === '/api/admin/web/orders/queue') {
      const view = searchParams.get('view') || 'all'
      const page = Number(searchParams.get('page') ?? 0)
      const query = searchParams.get('q')?.toLowerCase()?.trim() || ''
      requests.push({ view, page, query })
      if (gate) await gate
      if (failNextRead) {
        failNextRead = false
        return json({ message: 'raw_orders_queue_backend_error' }, 503)
      }
      const attention = orders.filter(isAttention)
      const pending = orders.filter(item => item.orderStatus === 'ACCEPTED_FOR_FULFILLMENT' && !isAttention(item))
      const selected = (view === 'attention' ? attention : view === 'pending' ? pending : orders)
        .filter(item => !query || [item.id, item.publicReference, item.customerReference]
          .some(value => value.toLowerCase() === query))
      const pageSize = 2
      const nextDeadlineAt = pending.flatMap(item => item.queueSignals.map(signal => signal.dueAt)).filter(Boolean).sort()[0]
      return json({
        rows: selected.slice(page * pageSize, (page + 1) * pageSize),
        total: selected.length, page, pageSize, pendingCount: pending.length, attentionCount: attention.length,
        evaluatedAt: new Date().toISOString(), nextDeadlineAt: nextDeadlineAt ?? null,
      })
    }
    if (pathname === '/api/admin/web/orders') return json(orders)
    if (pathname === `/api/merchant/sub-orders/cancellation-operations/${cancellationId}`) {
      reviewReads++
      const open = reviewStatus === 'OPEN'
      return json({
        id: cancellationId,
        orderId: preparationOrder.id,
        orderReference: ids.preparation,
        outcome: 'REVIEW_REQUESTED',
        requestedReason: cancellationReason,
        createdAt: cancellationAt,
        reviewStatus,
        availableReviewDecisions: open ? ['CONTINUE_FULFILLMENT'] : [],
        reviewResolution: open ? null : { decision: reviewStatus, reason: 'Stock confirmed.', reviewedAt: ago(1) },
      })
    }
    if (pathname === '/api/merchant/sub-orders' || pathname === '/api/merchant/sub-orders/cancellation-operations') {
      return json([])
    }
    if (pathname.startsWith('/api/admin/web/orders/')) {
      const selected = orders.find(item => pathname.endsWith(`/${item.id}`))
      if (!selected) return json({}, 404)
      detailReads.push(selected.id)
      const preparation = selected === preparationOrder
      return json({
        order: selected,
        lines: preparation ? [{
          id: 'fixture-line', productName: fixtureProduct, sellerName: 'Fixture shop',
          quantity: 1, unitPriceCfa: 1600, lineTotalCfa: 1600, category: 'GENERAL_GOODS',
        }] : [],
        history: preparation ? [{
          id: 'fixture-cancellation-event', eventType: 'MERCHANT_CANCELLATION_REVIEW_REQUESTED',
          sourceType: 'MERCHANT_CANCELLATION', sourceId: cancellationId, createdAt: cancellationAt,
        }] : [],
        snapshotState: 'RECORDED',
      })
    }
    return json({}, 404)
  })
  return {
    requests, writes, orders, detailReads,
    get reviewReads() { return reviewReads },
    recordReviewDecision() { reviewStatus = 'CONTINUE_FULFILLMENT' },
    reopenReview() { reviewStatus = 'OPEN' },
    connected: () => Boolean(connection),
    failNextRead() { failNextRead = true },
    send(areas) {
      assert.ok(connection, 'STOMP fixture subscription was established before sending a change')
      connection.send(eventFrame('MESSAGE', { destination: topic, subscription: 'admin-operations', 'message-id': ++messageId }, JSON.stringify({ version: 1, areas })))
    },
    hold() {
      let release
      gate = new Promise(resolve => { release = resolve })
      return () => { gate = undefined; release() }
    },
  }
}

async function until(test, message) {
  const deadline = Date.now() + 9000
  while (Date.now() < deadline) {
    if (await test()) return
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  throw new Error(message)
}

const row = (page, kind) => page.locator('.order-row.selectable-row').filter({ hasText: ids[kind] })
const list = page => page.getByRole('table', { name: /order list/i })
const tab = (page, name) => page.getByRole('tab', { name, exact: false })
const selected = async (control) => await control.getAttribute('aria-selected') === 'true'

async function exerciseOrders(page) {
  const fx = await installFixture(page)
  await page.goto(`${base}/orders`)
  const all = tab(page, /all orders/i)
  const pending = tab(page, /pending/i)
  const attention = tab(page, /needs attention/i)
  await row(page, 'delivered').waitFor()
  await until(fx.connected, 'Orders tab did not subscribe to the change feed')
  assert.ok(await selected(all), 'All orders is the default view')
  assert.match(await pending.innerText(), /1/, 'Pending gives a count across all pages')
  assert.match(await attention.innerText(), /2/, 'Needs attention gives a count across all pages')
  assert.equal(await row(page, 'preparation').count(), 0, 'An older flagged order is off the first page of All orders')

  await all.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await pending.evaluate(element => element === document.activeElement), true, 'ArrowRight focuses the next tab')
  if (!await selected(pending)) await page.keyboard.press('Enter')
  await row(page, 'awaiting').waitFor()
  await until(async () => await selected(pending) && !await row(page, 'delivered').count(), 'Pending did not narrow the list')
  assert.match(await row(page, 'awaiting').innerText(), /merchant|confirm|response|reply/i, 'Pending explains what the order is waiting for')
  await attention.click()
  await row(page, 'preparation').waitFor()
  await row(page, 'delivery').waitFor()
  assert.match(await row(page, 'preparation').innerText(), /overdue|late|deadline/i, 'Overdue preparation is explained in the queue')
  assert.match(await row(page, 'delivery').innerText(), /delivery (problem|issue)|problem (reported|with the delivery)/i, 'Delivery problems are explained in the queue')
  assert.doesNotMatch(await list(page).innerText(), /PREPARATION|DELIVERY_PROBLEM|internal-fixture-order|internal-customer-secret/, 'Queue rows do not expose backend reason keys or internal IDs')
  await row(page, 'preparation').click()
  const preview = page.locator('.orders-split-panel .record-preview')
  await until(async () => (await preview.innerText()).includes(ids.preparation), 'Selecting a flagged row did not open its preview')

  const search = page.getByRole('searchbox', { name: /search orders/i })
  await search.focus()
  await search.fill(ids.preparation)
  await until(() => fx.requests.some(request => request.view === 'attention' && request.query === ids.preparation.toLowerCase()), 'Queue search did not send the active tab and reference')
  await until(async () => !await row(page, 'delivery').count(), 'Queue search did not narrow the list')
  assert.equal(await search.evaluate(node => node === document.activeElement), true, 'Search remains focused after results load')
  assert.match(await attention.innerText(), /2/, 'Queue total does not change just because the user searched')

  await search.fill('')
  await row(page, 'delivery').waitFor()
  const release = fx.hold()
  try {
    const before = fx.requests.length
    fx.orders[2].queueSignals = []
    fx.send(['DELIVERIES'])
    await until(() => fx.requests.length > before, 'Delivery changes did not refresh the visible order queue')
    assert.equal(await row(page, 'delivery').count(), 1, 'Last successful rows should remain visible during a slow refresh')
    assert.equal(await search.evaluate(node => node === document.activeElement), true, 'A slow live refresh must preserve the keyboard focus')
    assert.match(await preview.innerText(), new RegExp(ids.preparation), 'A slow refresh keeps the selected order preview')
  } finally { release() }
  await until(async () => !await row(page, 'delivery').count() && /1/.test(await attention.innerText()), 'Resolved problem should disappear and decrement the attention count live')
  assert.match(await preview.innerText(), new RegExp(ids.preparation), 'A live refresh keeps the selected order when it remains visible')

  await all.click()
  await row(page, 'delivered').waitFor()
  await page.getByRole('button', { name: /next/i }).click()
  await row(page, 'preparation').waitFor()
  await until(() => fx.requests.some(request => request.view === 'all' && request.page === 1), 'Next page did not request server pagination')
  await row(page, 'preparation').click()
  const viewDetails = page.getByRole('button', { name: /view order details/i })
  await viewDetails.focus()
  await viewDetails.press('Enter')
  const detail = page.getByRole('region', { name: /order information/i })
  await detail.getByText(ids.preparation).waitFor()
  const nav = page.locator('.order-workspace-navigation')
  await nav.getByRole('button', { name: 'Back to orders', exact: true }).waitFor()
  const tools = nav.getByRole('combobox', { name: 'Order tools', exact: true })
  const orderTools = [
    ['order-detail', 'Order lines, destination and history'],
    ['orders', 'Customer orders'],
    ['merchant-orders', 'Merchant preparation'],
    ['merchant-order-detail', 'Merchant order detail'],
    ['merchant-handoff-status', 'Merchant handoff status'],
    ['merchant-cancellation-operations', 'Merchant cancellations and reviews'],
    ['merchant-cancellation-case', 'Merchant cancellation case'],
    ['merchant-escalations', 'Preparation escalations'],
  ]
  assert.deepEqual(await tools.locator('option:not([disabled])').evaluateAll(options =>
    options.map(option => [option.value, option.textContent.trim()])), orderTools)
  for (const [id, label] of orderTools.slice(1)) {
    await tools.selectOption(id)
    await page.locator('.control-workspace').getByRole('heading', { name: label, exact: true }).waitFor()
  }
  await tools.selectOption('order-detail')
  await detail.getByText(ids.preparation).waitFor()

  const lookup = page.getByText('Look up another order', { exact: true })
  const referenceInput = page.getByRole('textbox', { name: 'Order reference', exact: true })
  const loadOrder = page.getByRole('button', { name: 'Load order', exact: true })
  await lookup.click()
  await referenceInput.fill(ids.awaiting)
  await until(() => loadOrder.isEnabled(), 'Another order should be loadable by its public reference')
  const beforeRefresh = fx.detailReads.length
  await detail.getByRole('button', { name: 'Refresh', exact: true }).click()
  await until(() => fx.detailReads.length > beforeRefresh, 'Refresh should reload the displayed order')
  assert.equal(fx.detailReads.at(-1), fx.orders[3].id, 'A draft lookup does not change the order being refreshed')
  await loadOrder.click()
  await detail.getByText(ids.awaiting).waitFor()
  await lookup.click()
  await page.getByRole('checkbox', { name: 'Look up by an older identifier' }).check()
  await referenceInput.fill(fx.orders[3].id)
  await loadOrder.click()
  await detail.getByText(ids.preparation).waitFor()
  await detail.getByText('Cancellation review', { exact: true }).waitFor()
  const review = detail.getByRole('button', { name: 'Review cancellation', exact: true })
  await review.waitFor()
  assert.equal(await page.getByRole('button', { name: 'Review cancellation', exact: true }).count(), 1)
  assert.equal(await detail.getByText(cancellationNotice, { exact: true }).count(), 0, 'The verified task replaces the generic cancellation notice')
  if (process.env.ORDER_HEADER_SCREENSHOT && page.context().browser().browserType().name() === 'chromium') {
    await page.screenshot({ path: process.env.ORDER_HEADER_SCREENSHOT })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const header = detail.locator('.order-heading')
  assert.equal(await header.evaluate(element => element.scrollWidth <= element.clientWidth), true, 'Header content fits the narrow viewport')
  await lookup.click()
  await referenceInput.waitFor({ state: 'visible' })
  assert.equal(await header.evaluate(element => element.scrollWidth <= element.clientWidth), true, 'An open lookup fits the narrow viewport')
  await lookup.click()
  await page.setViewportSize({ width: 1440, height: 900 })

  assert.equal(await page.getByText('Load records', { exact: true }).count(), 0, 'Loaded order details do not repeat the lookup')
  const overview = detail.getByRole('tab', { name: 'Overview', exact: true })
  const items = detail.getByRole('tab', { name: /^Items\s*\(1\)$/i })
  await overview.focus()
  await page.keyboard.press('ArrowRight')
  assert.ok(await selected(items), 'Order detail tabs support the arrow keys')
  await detail.getByText(fixtureProduct, { exact: true }).waitFor()
  const itemSearch = detail.getByRole('searchbox', { name: 'Find an item or event' })
  await itemSearch.fill('not a matching item')
  await detail.getByText('No items match your search.', { exact: true }).waitFor()
  await itemSearch.fill('')
  await detail.getByText(fixtureProduct, { exact: true }).waitFor()
  await overview.click()

  await review.click()
  await page.getByText('Reason for request', { exact: true }).waitFor()
  await page.getByText(cancellationReason, { exact: true }).waitFor()

  const previousReviewReads = fx.reviewReads
  fx.recordReviewDecision()
  await page.getByRole('button', { name: /^back to order$/i }).click()
  await detail.getByText(ids.preparation).waitFor()
  await until(() => fx.reviewReads > previousReviewReads, 'The order should reload the review after returning from the case')
  await review.waitFor({ state: 'hidden' })
  await detail.getByText(cancellationNotice, { exact: true }).waitFor()
  await page.getByRole('button', { name: /back to orders/i }).click()
  await row(page, 'preparation').waitFor()
  assert.equal(await row(page, 'preparation').getAttribute('aria-current'), 'true', 'Returning from details preserves the selected row')
  assert.ok(await selected(all), 'Returning from details preserves the selected tab')
  assert.match(await page.getByRole('navigation', { name: /order pages/i }).innerText(), /page 2/i, 'Returning from details preserves the page')
  assert.equal(await viewDetails.evaluate(node => node === document.activeElement), true, 'Returning from details restores focus to the opener')

  fx.reopenReview()
  await page.getByRole('button', { name: 'Order tools', exact: true }).click()
  await tools.selectOption('order-detail')
  await referenceInput.fill(ids.preparation)
  await until(() => loadOrder.isEnabled(), 'Direct order lookup works when reached only through the tool chooser')
  await loadOrder.click()
  await review.click()
  await page.getByText(cancellationReason, { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Back to order', exact: true }).click()
  await detail.getByText(ids.preparation).waitFor()
  assert.deepEqual(fx.writes, [], 'Order navigation and review reads never change business records')
}

async function exerciseDeadline(page) {
  const fx = await installFixture(page, { deadline: true })
  await page.goto(`${base}/orders`)
  const pending = tab(page, /pending/i)
  const attention = tab(page, /needs attention/i)
  await row(page, 'delivered').waitFor()
  await pending.click()
  await row(page, 'awaiting').waitFor()
  const requests = fx.requests.length
  await until(async () => fx.requests.length > requests && !await row(page, 'awaiting').count() && /3/.test(await attention.innerText()), 'A merchant response deadline crossing should refresh the visible queue and badge without an event')
  await attention.click()
  await row(page, 'awaiting').waitFor()
  assert.match(await row(page, 'awaiting').innerText(), /overdue|late|deadline/i, 'Expired merchant response has a human-readable reason')
}

async function exerciseFailedRefresh(page) {
  const fx = await installFixture(page)
  await page.goto(`${base}/orders`)
  await row(page, 'delivered').waitFor()
  await until(fx.connected, 'Orders tab did not subscribe to the change feed')
  const search = page.getByRole('searchbox', { name: /search orders/i })
  await search.focus()
  fx.failNextRead()
  fx.send(['ORDERS'])
  await page.getByRole('status').filter({ hasText: /showing the last loaded data/i }).waitFor()
  assert.ok(await row(page, 'delivered').isVisible(), 'A failed background refresh leaves loaded rows visible')
  assert.equal(await search.evaluate(node => node === document.activeElement), true, 'A failed background refresh must preserve keyboard focus')
  assert.doesNotMatch(await page.locator('body').innerText(), /raw_orders_queue_backend_error/, 'Backend diagnostics stay out of the Orders page')
}

async function exerciseFrench(page) {
  const fx = await installFixture(page)
  await page.goto(`${base}/orders`)
  await row(page, 'delivered').waitFor()
  await page.getByRole('button', { name: /français/i }).click()
  const attention = tab(page, /à surveiller|attention|à traiter|suivi/i)
  await attention.click()
  await row(page, 'preparation').waitFor()
  assert.match(await row(page, 'delivery').innerText(), /livraison/i)
  assert.match(await row(page, 'preparation').innerText(), /préparation/i)
  assert.deepEqual(fx.writes, [])
}

async function run(engine) {
  const chrome = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await engine.launch({ headless: true, ...(engine.name() === 'chromium' ? chrome : {}) })
  try {
    for (const test of [exerciseOrders, exerciseDeadline, exerciseFailedRefresh, exerciseFrench]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      page.setDefaultTimeout(9000)
      try {
        await test(page)
      } catch (error) {
        throw new Error(`${engine.name()} ${test.name}: ${error.message}\n${(await page.locator('body').innerText()).slice(0, 3300)}`, { cause: error })
      } finally { await page.close() }
    }
    console.log(`PASS ${engine.name() === 'chromium' ? 'Chrome' : 'WebKit'}: Orders queues, keyboard tabs, reference search, details, cancellation review, live changes, elapsed deadlines, safe refresh errors, and French copy`)
  } finally { await browser.close() }
}

Promise.allSettled([chromium, webkit].filter(engine => mode === 'both' || engine.name() === mode).map(run)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1 }
})
