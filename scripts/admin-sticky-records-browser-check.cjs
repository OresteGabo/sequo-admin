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
const overviewOrderIndex = 1
const overviewOrderItem = 'Fixture linen dress'
const longOrderIndex = 42
const shortOrderItem = 'Fixture cotton shirt'
const longOrderItem = index => `Fixture item ${index + 1} of 28`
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
  route: index === longOrderIndex ? 'FAST_DELIVERY' : 'POINT_DE_RELAI', serviceLevel: 'REGULAR', fulfillmentPriority: 'STANDARD',
  itemSubtotalCfa: 3100 + index, deliveryFeeCfa: 500, totalCfa: 3600 + index,
  paymentProvider: 'YAS_TOGO', paymentStatus: 'VALIDATED',
  orderStatus: index === overviewOrderIndex ? 'ACCEPTED_FOR_FULFILLMENT' : 'DELIVERED',
  createdAt: new Date(Date.parse(time) - index * 60_000).toISOString(),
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

function detailForOrder(order, index) {
  const longOrder = index === longOrderIndex
  const productName = index === overviewOrderIndex ? overviewOrderItem : shortOrderItem
  const lineCount = longOrder ? 28 : 1
  const unitAmount = Math.floor(order.itemSubtotalCfa / lineCount)
  return {
    order,
    lines: Array.from({ length: lineCount }, (_, line) => {
      const amount = line === lineCount - 1 ? order.itemSubtotalCfa - line * unitAmount : unitAmount
      return {
        id: `line-${order.id}-${line}`,
        productName: longOrder ? longOrderItem(line) : productName,
        sellerName: 'Fixture merchant',
        quantity: 1,
        optionLabel: longOrder ? null : 'Blue · M',
        unitPriceCfa: amount,
        effectiveUnitPriceCfa: amount,
        lineTotalCfa: amount,
      }
    }),
    homeDestination: longOrder ? { label: 'Fixture address', recipientName: 'Fixture recipient', city: 'Lomé', area: 'Tokoin' } : null,
    relayDestination: longOrder ? null : { name: 'Fixture relay', city: 'Lomé', neighborhood: 'Tokoin' },
    snapshotState: 'RECORDED',
    history: [],
  }
}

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
    if (pathname === '/api/admin/web/overview') return json({ totals: { orders: orders.length } })
    if (pathname === '/api/admin/monitoring/operations') return json({
      deliveryCapacity: { activeMissions: 0 },
      merchantFulfillment: { sellerBacklog: 1, readyForPickup: 0, oldestSellerItems: [
        { subOrderId: 'oldest-sub-order', orderId: orders[overviewOrderIndex].id, status: 'PREPARING', updatedAt: time },
      ] },
      returnBottlenecks: { returnsAwaitingInspection: 0, returnsAwaitingHandoff: 0 },
      payoutQueue: { merchantPayoutCandidates: 0 },
    })
    if (pathname === '/api/admin/web/orders') return json(orders)
    if (pathname === '/api/admin/web/orders/queue') return json({
      rows: orders.map((order, index) => ({
        ...order,
        queueSignals: index === overviewOrderIndex ? [
          { reason: 'MERCHANT_REVIEW', since: '2026-03-05T11:00:00Z' },
          { reason: 'PREPARATION', dueAt: '2026-03-05T12:00:00Z' },
        ] : [],
      })),
      page: 0, pageSize: 50, total: orders.length, pendingCount: 0, attentionCount: 1,
      evaluatedAt: time, nextDeadlineAt: null,
    })
    if (pathname.startsWith('/api/admin/web/orders/')) {
      const index = orders.findIndex(order => pathname.endsWith('/' + order.id))
      return index < 0 ? json({}, 404) : json(detailForOrder(orders[index], index))
    }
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

async function measureQuickView(page) {
  return page.$eval('.orders-split-panel > .record-preview', preview => {
    const heading = preview.querySelector('.order-quick-heading')
    const body = preview.querySelector('.order-quick-body')
    const action = [...heading.querySelectorAll('button, a')].find(node =>
      /view order details|open full order details|open order details/i.test(node.textContent))
    const rect = action.getBoundingClientRect()
    return {
      headerTop: heading.getBoundingClientRect().top,
      bodyScroll: body.scrollTop,
      bodyOverflow: body.scrollHeight - body.clientHeight,
      viewportScroll: window.scrollY,
      actionReachable: action.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
    }
  })
}

async function hoverQuickViewBody(page) {
  const coords = await page.$eval('.order-quick-body', body => {
    const bounds = body.getBoundingClientRect()
    return { x: bounds.x + bounds.width / 2, y: bounds.y + Math.min(bounds.height / 2, 70) }
  })
  await page.mouse.move(coords.x, coords.y)
}

async function verifyOrderQuickView(page) {
  await page.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, shortOrderItem)
  const short = await measureQuickView(page)
  assert.ok(short.bodyOverflow <= 1, 'A short order recap fits without a nested scrollbar')
  assert.equal(short.actionReachable, true, 'Full order details are reachable in the pinned header')
  await hoverQuickViewBody(page)
  await page.mouse.wheel({ deltaY: -120 })
  await page.waitForFunction(previous => window.scrollY < previous - 10, {}, short.viewportScroll)
  const afterShortWheel = await measureQuickView(page)
  assert.equal(afterShortWheel.bodyScroll, 0, 'Wheeling over a short recap scrolls the page')
  assert.ok(Math.abs(afterShortWheel.headerTop - short.headerTop) <= 2, 'The recap header stays pinned while the page scrolls')

  if (process.env.ORDER_QUICK_VIEW_SCREENSHOT) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.click('.order-row.selectable-row')
    await page.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, shortOrderItem)
    await page.screenshot({ path: process.env.ORDER_QUICK_VIEW_SCREENSHOT })
  }

  const longRow = '.order-row.selectable-row:nth-child(' + (longOrderIndex + 2) + ')'
  await page.$eval(longRow, row => row.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.click(longRow)
  await page.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, longOrderItem(0))
  const long = await measureQuickView(page)
  assert.ok(long.bodyOverflow > 1, 'A long order recap is bounded by the available height')
  assert.equal(long.bodyScroll, 0, 'Selecting an order starts its recap at the top')

  await hoverQuickViewBody(page)
  await page.mouse.wheel({ deltaY: 120 })
  await page.waitForFunction(() => document.querySelector('.order-quick-body')?.scrollTop > 0)
  const afterLongWheel = await measureQuickView(page)
  assert.ok(Math.abs(afterLongWheel.viewportScroll - long.viewportScroll) <= 1, 'Wheeling over a long recap scrolls the body instead of the queue')
  assert.ok(Math.abs(afterLongWheel.headerTop - long.headerTop) <= 2, 'Scrolling a long recap keeps its header in place')
  assert.equal(afterLongWheel.actionReachable, true, 'Full order details remain reachable while the body scrolls')

  const shortRow = '.order-row.selectable-row:nth-child(' + (target + 2) + ')'
  await page.$eval(shortRow, row => row.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.click(shortRow)
  await page.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, shortOrderItem)
  const afterSelection = await measureQuickView(page)
  assert.ok(afterSelection.bodyOverflow <= 1, 'Selecting a short order removes the previous nested scroll area')
  assert.equal(afterSelection.bodyScroll, 0, 'Selecting a short order does not inherit the previous recap scroll position')

  await page.click('button[aria-label="Close order quick view"]')
  await page.waitForSelector('.order-quick-view', { hidden: true })
  assert.equal(await page.$eval(shortRow, row => row === document.activeElement), true, 'Closing the recap returns keyboard focus to the selected order')
  await page.keyboard.press('Enter')
  await page.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, shortOrderItem)
}

async function verifyOverviewSticky(page, origin) {
  await page.goto(`${origin}/#dashboard`)
  await page.waitForSelector('.recent-orders tbody tr:nth-child(6)', { visible: true })
  await page.waitForFunction(() => {
    const heading = document.querySelector('.recent-orders-heading')
    const columns = document.querySelector('.recent-orders thead')
    const topbar = document.querySelector('.topbar')
    return Math.abs(parseFloat(getComputedStyle(columns).top) - topbar.offsetHeight - heading.offsetHeight) <= 1
  })

  const start = await page.$eval('.recent-orders-heading', heading =>
    window.scrollY + heading.getBoundingClientRect().top - document.querySelector('.topbar').offsetHeight)
  const measure = y => page.evaluate(async scrollTop => {
    window.scrollTo({ top: scrollTop, behavior: 'instant' })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    return {
      scroll: window.scrollY,
      bar: rect('.topbar').bottom,
      attention: rect('.overview-layout > .overview-rail').top,
      heading: rect('.recent-orders-heading').top,
      columns: rect('.recent-orders thead').top,
      headingBottom: rect('.recent-orders-heading').bottom,
      row: rect('.recent-orders tbody tr').top,
    }
  }, y)

  const before = await measure(start + 8)
  const after = await measure(start + 48)
  assert.ok(after.scroll - before.scroll >= 39, 'Overview must scroll with the panels pinned')
  for (const snapshot of [before, after]) {
    assert.ok(Math.abs(snapshot.attention - snapshot.bar - 10) <= 2, 'Needs attention stays below the app bar')
    assert.ok(Math.abs(snapshot.heading - snapshot.bar) <= 2, 'Recent orders heading stays below the app bar')
    assert.ok(Math.abs(snapshot.columns - snapshot.headingBottom) <= 2, 'Column labels stay directly below the heading')
  }
  assert.ok(Math.abs(before.row - after.row - (after.scroll - before.scroll)) <= 2, 'Order rows continue scrolling under their labels')

  const order = orders[overviewOrderIndex]
  const rail = '.overview-layout > .overview-rail'
  await page.focus(`.recent-orders button[aria-label="Preview order ${order.publicReference}"]`)
  await page.keyboard.press('Enter')
  await page.waitForFunction(item => document.querySelector('.order-quick-body')?.textContent.includes(item), {}, overviewOrderItem)
  await measure(start + 48)
  const measureScroll = () => page.$eval(rail, element => {
    const body = element.querySelector('.order-quick-body')
    const tablist = element.querySelector('[role="tablist"]')
    const badge = tablist.querySelector('.overview-attention-badge').getBoundingClientRect()
    const badgeHit = document.elementFromPoint(badge.left + badge.width / 2, badge.top + badge.height / 2)
    return {
      tabTop: tablist.getBoundingClientRect().top,
      bodyScroll: body.scrollTop,
      bodyOverflow: body.scrollHeight - body.clientHeight,
      viewportScroll: window.scrollY,
      badgeVisible: tablist.contains(badgeHit),
    }
  })
  const beforeQuickScroll = await measureScroll()
  assert.ok(beforeQuickScroll.bodyOverflow > 1, 'The order recap overflows its body at a short desktop height')
  assert.equal(beforeQuickScroll.badgeVisible, true, 'The attention badge remains visible in Quick view')
  await hoverQuickViewBody(page)
  await page.mouse.wheel({ deltaY: 120 })
  await page.waitForFunction(previous => document.querySelector('.order-quick-body')?.scrollTop > previous,
    {}, beforeQuickScroll.bodyScroll)
  const afterQuickScroll = await measureScroll()
  assert.ok(Math.abs(afterQuickScroll.viewportScroll - beforeQuickScroll.viewportScroll) <= 1,
    'Scrolling the Overview recap preserves the dashboard scroll position')
  assert.ok(Math.abs(afterQuickScroll.tabTop - beforeQuickScroll.tabTop) <= 2,
    'The Overview tabs stay pinned while scrolling the recap')
  assert.equal(afterQuickScroll.badgeVisible, true, 'The attention badge remains visible while scrolling the recap')
}

async function verifyOverviewQuickView(page, origin, compact = false) {
  await page.goto(`${origin}/#dashboard`)
  const dashboardUrl = `${origin}/dashboard`
  const order = orders[overviewOrderIndex]
  const row = `.recent-orders tbody tr:nth-child(${overviewOrderIndex + 1})`
  const trigger = `${row} button[aria-label="Preview order ${order.publicReference}"]`
  const rail = '.overview-layout > .overview-rail'
  await page.waitForSelector(trigger, { visible: true })
  await page.waitForSelector(`${rail} [role="tablist"]`, { visible: true })
  const tabs = await page.$$eval(`${rail} [role="tablist"] [role="tab"]`, buttons =>
    buttons.map(button => ({
      id: button.id,
      name: button.getAttribute('aria-label') || button.textContent.trim(),
      controls: button.getAttribute('aria-controls'),
    })))
  assert.equal(tabs.length, 2)
  assert.match(tabs[0].name, /^Needs attention/)
  assert.equal(tabs[1].name, 'Quick view')
  assert.ok(tabs.every(tab => tab.id && tab.controls), 'Both tabs have stable IDs and an associated panel')
  const [attentionTab, quickTab] = tabs.map(tab => `${rail} [role="tab"][id="${tab.id}"]`)
  const [attentionPanel, quickPanel] = tabs.map(tab =>
    `${rail} [role="tabpanel"][id="${tab.controls}"][aria-labelledby="${tab.id}"]`)
  const preview = `${quickPanel} .order-quick-view`
  const close = `${preview} button[aria-label="Close order quick view"]`

  async function checkRailTab(activeTab, activePanel, inactiveTab, inactivePanel) {
    await page.waitForSelector(activePanel, { visible: true })
    await page.waitForSelector(inactivePanel, { hidden: true })
    assert.equal(await page.$eval(activeTab, button => button.getAttribute('aria-selected')), 'true')
    assert.equal(await page.$eval(inactiveTab, button => button.getAttribute('aria-selected')), 'false')
    assert.equal(page.url(), dashboardUrl, 'Changing the rail tab keeps the dashboard route')
  }

  await checkRailTab(attentionTab, attentionPanel, quickTab, quickPanel)
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.trim() === '1', {},
    `${attentionTab} .overview-attention-badge`)
  const layout = await page.$eval('.overview-layout', element => {
    const orders = element.querySelector('.recent-orders').getBoundingClientRect()
    const rail = element.querySelector('.overview-rail').getBoundingClientRect()
    return { ordersRight: orders.right, ordersBottom: orders.bottom, railLeft: rail.left, railTop: rail.top }
  })
  if (compact) {
    assert.ok(layout.railTop >= layout.ordersBottom - 1, 'The rail stacks below recent orders at compact widths')
  } else {
    assert.ok(layout.railLeft >= layout.ordersRight, 'The rail sits beside recent orders on desktop')
    if (process.env.OVERVIEW_FIXTURE_SCREENSHOT) {
      await page.screenshot({ path: process.env.OVERVIEW_FIXTURE_SCREENSHOT })
    }
  }

  async function waitForPreview() {
    await checkRailTab(quickTab, quickPanel, attentionTab, attentionPanel)
    await page.waitForFunction(({ preview, expected, reference }) => {
      const element = document.querySelector(preview)
      return element?.querySelector('h2')?.textContent.includes(reference) &&
        element.querySelector('.order-quick-body')?.textContent.includes(expected)
    }, {}, { preview, expected: overviewOrderItem, reference: order.publicReference })
    assert.equal(await page.$eval(row, element => element.classList.contains('row-selected')), true)
    assert.equal(await page.$eval(trigger, button => button.getAttribute('aria-expanded')), 'true')
    assert.equal(await page.$eval(trigger, button => button.getAttribute('aria-controls')), tabs[1].controls)
    const signals = await page.$eval(`${preview} .order-quick-signals`, element => element.innerText)
    assert.match(signals, /Merchant issue needs review/)
    assert.match(signals, /Preparation overdue/)
  }

  if (!compact) {
    await page.focus(attentionTab)
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.$eval(quickTab, button => button === document.activeElement), true,
      'ArrowRight moves focus to the next rail tab')
    assert.equal(await page.$eval(attentionTab, button => button.getAttribute('aria-selected')), 'true',
      'Focusing a rail tab leaves the current panel open until activation')
    await page.keyboard.press('Enter')
    await checkRailTab(quickTab, quickPanel, attentionTab, attentionPanel)
    assert.match(await page.$eval(quickPanel, panel => panel.innerText), /No order selected/)
    assert.match(await page.$eval(quickPanel, panel => panel.innerText),
      /Select a recent order to see its details here\./)
    await page.click(attentionTab)

    await page.click(`${row} td:first-child`)
    await waitForPreview()
    await page.click(close)
    await checkRailTab(attentionTab, attentionPanel, quickTab, quickPanel)
  }

  await page.focus(trigger)
  await page.keyboard.press('Enter')
  await waitForPreview()
  if (compact) {
    await page.waitForFunction(selector => {
      const element = document.querySelector(selector)
      const topbar = document.querySelector('.topbar')
      if (!element || !topbar) return false
      const top = element.getBoundingClientRect().top
      return top >= topbar.getBoundingClientRect().bottom - 1 && top < window.innerHeight
    }, {}, rail)
    assert.equal(await page.$eval(rail, element => getComputedStyle(element).position), 'static',
      'A stacked rail uses the page scroll')
  }

  await page.click(attentionTab)
  await checkRailTab(attentionTab, attentionPanel, quickTab, quickPanel)
  assert.equal(await page.$eval(row, element => element.classList.contains('row-selected')), true,
    'Switching to Needs attention retains the selected order')
  assert.equal(await page.$eval(trigger, button => button.getAttribute('aria-expanded')), 'false',
    'The order is collapsed while the attention panel is visible')
  await page.click(quickTab)
  await waitForPreview()
  if (!compact && process.env.OVERVIEW_QUICK_VIEW_SCREENSHOT) {
    await page.screenshot({ path: process.env.OVERVIEW_QUICK_VIEW_SCREENSHOT })
  }

  await page.click(close)
  await checkRailTab(attentionTab, attentionPanel, quickTab, quickPanel)
  assert.equal(await page.$eval(trigger, button => button === document.activeElement), true,
    'Closing the quick view restores focus to the order arrow')
  assert.equal(await page.$eval(trigger, button => button.getAttribute('aria-expanded')), 'false')
  assert.equal(await page.$eval(row, element => element.classList.contains('row-selected')), false)

  await page.keyboard.press('Enter')
  await waitForPreview()
  await page.click(`${preview} .order-quick-open`)
  await page.waitForFunction(reference =>
    location.pathname === '/orders' && document.querySelector('.order-details .order-title-row')?.textContent.includes(reference),
  {}, order.publicReference)
  await page.waitForSelector(rail, { hidden: true })

  if (!compact) {
    await page.locator('.sidebar a[href="/dashboard"]').click()
    await page.locator('.overview-task-link').click()
    await page.waitForFunction(reference =>
      location.pathname === '/orders' && document.querySelector('.order-details .order-title-row')?.textContent.includes(reference),
    {}, order.publicReference)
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
    const overview = await fixturePage(browser, origin, errors, 1440, 565)
    await verifyOverviewSticky(overview, origin)
    await overview.close()

    const desktopOverview = await fixturePage(browser, origin, errors, 1440, 820)
    await verifyOverviewQuickView(desktopOverview, origin)
    await desktopOverview.close()

    const page = await fixturePage(browser, origin, errors, 1440, 820)
    for (const testCase of cases) {
      const before = await chooseDeepRow(page, origin, testCase)
      await verifySticky(page, testCase, before)
      if (testCase.path === 'orders') await verifyOrderQuickView(page)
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
    await verifyOverviewQuickView(compact, origin, true)
    for (const testCase of cases.filter(({ path }) => ['merchants', 'riders', 'orders'].includes(path))) {
      await chooseDeepRow(compact, origin, testCase)
      await compact.waitForFunction(() => {
        const preview = document.querySelector('.record-preview')
        const topbar = document.querySelector('.topbar')
        if (!preview || !topbar || !preview.contains(document.activeElement)) return false
        const { top } = preview.getBoundingClientRect()
        return top >= topbar.getBoundingClientRect().bottom - 1 && top < window.innerHeight
      })
      assert.equal(await compact.$eval('.record-preview', preview => getComputedStyle(preview).position), 'static')
      if (testCase.path === 'orders') {
        await compact.waitForFunction(item => document.querySelector('.order-quick-body')?.innerText.includes(item), {}, shortOrderItem)
        const compactBodyOverflow = await compact.$eval('.order-quick-body', body => body.scrollHeight - body.clientHeight)
        assert.ok(compactBodyOverflow <= 1, 'A stacked order recap uses normal page scrolling')
      }
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(writes, [])
    console.log('PASS pinned Overview rail tabs and recent-order labels, order preview and navigation, pinned record titles and tools, short and long order recap scrolling, rider keyboard selection and compact record layouts')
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
