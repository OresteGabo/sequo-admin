/*
 * Run against a same-origin LOCAL_FIXTURE build. All requests are intercepted.
 * ADMIN_FIXTURE_DIST=/path/to/dist NODE_PATH=/path/to/browser-tools/node_modules node scripts/admin-order-attention-browser-check.cjs
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium, webkit } = require('playwright-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const mode = process.argv[2] || 'both'
assert.ok(['both', 'chromium', 'webkit'].includes(mode), `Unrecognized browser engine ${mode}`)
const origin = 'http://127.0.0.1:39189'
const token = 'fixture-admin-attention'
const operationsTopic = '/topic/admin/operations/changes'
const countPath = '/api/admin/web/orders/attention-count'
const queuePath = '/api/admin/web/orders/queue'
const inboxPath = '/api/notifications/inbox'
const oldReview = 'Merchant issue needs review'
const overduePacking = 'Preparation overdue'
const reviewMerchant = { name: 'Fixture review shop', publicReference: encodeReference('MERCHANT', '000011'), phoneNumber: '+12025550131' }
const packingMerchant = { name: 'Fixture packing shop', publicReference: encodeReference('MERCHANT', '000012'), phoneNumber: '+12025550132' }
const noPhoneMerchant = { name: 'Fixture shop with no phone', publicReference: encodeReference('MERCHANT', '000013') }
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html' }
const daysAgo = days => new Date(Date.now() - days * 86_400_000).toISOString()

function order(sequence, queueSignals) {
  const numericReference = String(sequence).padStart(6, '0')
  return {
    id: 'fixture-attention-order-' + sequence,
    publicReference: encodeReference('ORDER', numericReference),
    customerId: 'fixture-attention-customer-' + sequence,
    customerReference: encodeReference('USER', numericReference),
    createdAt: daysAgo(14),
    updatedAt: daysAgo(13),
    serviceLevel: 'REGULAR',
    route: 'POINT_DE_RELAI',
    fulfillmentPriority: 'STANDARD',
    itemSubtotalCfa: 2700,
    deliveryFeeCfa: 300,
    totalCfa: 3000,
    paymentProvider: 'KKIAPAY',
    paymentStatus: 'VALIDATED',
    orderStatus: 'ACCEPTED_FOR_FULFILLMENT',
    customerFacingStatus: '',
    queueSignals,
  }
}

function frame(command, headers = {}, body = '') {
  return `${[command, ...Object.entries(headers).map(([name, value]) => `${name}:${value}`)].join('\n')}\n\n${body}\0`
}

async function installFixture(page) {
  const old = order(1, [
    { reason: 'MERCHANT_REVIEW', since: daysAgo(13), merchantContacts: [reviewMerchant] },
    { reason: 'PREPARATION', since: daysAgo(12), dueAt: daysAgo(11), merchantContacts: [packingMerchant] },
  ])
  const noPhone = order(2, [
    { reason: 'MERCHANT_REVIEW', since: daysAgo(12), merchantContacts: [noPhoneMerchant] },
  ])
  const scheduled = order(3, [])
  const orders = [old, noPhone, scheduled]
  const reads = []
  const writes = []
  let currentDeadline = 0
  let oldResolved = false
  let subscription
  let messageId = 0

  await page.addInitScript(value => {
    sessionStorage.setItem('sequo_admin_access_token', value)
    localStorage.setItem('sequo_admin_language', 'en')
  }, token)
  await page.routeWebSocket(origin.replace('http:', 'ws:') + '/ws', socket => {
    socket.onMessage(message => {
      const [command, ...headers] = String(message).split('\n\n', 1)[0].split('\n')
      if (command === 'CONNECT') {
        assert.ok(headers.includes('Authorization:Bearer ' + token) || headers.includes('authorization:Bearer ' + token))
        socket.send(frame('CONNECTED', { version: '1.2', 'heart-beat': '0,0' }))
      } else if (command === 'SUBSCRIBE' && headers.includes('destination:' + operationsTopic)) {
        const id = headers.find(header => header.startsWith('id:'))?.slice(3)
        subscription = { id, socket }
      }
    })
  })
  await page.route('**/*', async route => {
    const request = route.request()
    const { origin: target, pathname, searchParams } = new URL(request.url())
    if (target !== origin) return route.abort()
    if (!pathname.startsWith('/api/')) {
      const asset = /^\/(assets|brand)\//.test(pathname) ? pathname.slice(1) : 'index.html'
      const file = path.resolve(dist, asset)
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 })
      return route.fulfill({ path: file, contentType: assetTypes[path.extname(file)] || 'application/octet-stream' })
    }
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (request.method() !== 'GET') {
      writes.push([request.method(), pathname])
      return json({}, 405)
    }
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (request.headers().authorization !== `Bearer ${token}`) return json({}, 401)
    const now = Date.now()
    const evaluatedAt = new Date(now).toISOString()
    const deadlinePassed = currentDeadline > 0 && currentDeadline <= now
    const nextDeadlineAt = currentDeadline > now ? new Date(currentDeadline).toISOString() : null
    if (deadlinePassed && !scheduled.queueSignals.length) {
      scheduled.queueSignals.push({
        reason: 'PREPARATION', since: daysAgo(1), dueAt: new Date(currentDeadline).toISOString(), merchantContacts: [packingMerchant],
      })
    }
    const attention = [...(oldResolved ? [] : [old]), noPhone, ...(deadlinePassed ? [scheduled] : [])]
    reads.push({ pathname, params: Object.fromEntries(searchParams), nextDeadlineAt, count: attention.length })
    if (pathname === '/api/auth/me') return json({ id: token, displayName: 'Fixture operator', active: true, roles: ['ADMIN'] })
    if (pathname === countPath) return json({ attentionCount: attention.length, evaluatedAt, nextDeadlineAt })
    if (pathname === '/api/admin/web/notifications/unread-count') return json({ unreadCount: 0, testEnabled: false })
    if (pathname === inboxPath) return json([{
      id: 'fixture-order-attention-personal-message', eventType: 'ADMIN_LIVE_UPDATE_TEST',
      title: 'Fixture personal notice', body: 'A separate inbox message', severity: 'INFO', createdAt: daysAgo(1),
    }])
    if (pathname === queuePath) {
      const attentionView = searchParams.get('view') === 'attention'
      if (attentionView && searchParams.get('includeMerchantContacts') !== 'true') {
        return json({ message: 'Expected the scoped merchant contact projection' }, 400)
      }
      const page = Number(searchParams.get('page') ?? 0)
      const list = attentionView ? attention : orders
      const pageSize = attentionView ? 1 : 50
      return json({
        rows: list.slice(page * pageSize, (page + 1) * pageSize), page, pageSize,
        total: list.length, pendingCount: orders.length - attention.length, attentionCount: attention.length, evaluatedAt, nextDeadlineAt,
      })
    }
    if (pathname.startsWith('/api/admin/web/orders/')) {
      const target = orders.find(item => pathname.endsWith('/' + item.id))
      return target ? json({ order: target, lines: [], history: [], snapshotState: 'RECORDED' }) : json({}, 404)
    }
    if (pathname === '/api/admin/web/orders') return json(orders)
    if (pathname === '/api/admin/web/overview' || pathname === '/api/admin/monitoring/operations') return json({ totals: {} })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
    if (pathname === '/api/admin/web/returns/inspection-count') return json({ awaitingInspection: 0 })
    return json({}, 404)
  })
  return {
    old, noPhone, scheduled, reads, writes,
    subscribed: () => Boolean(subscription?.id),
    armDeadline() { currentDeadline = Date.now() + 3000 },
    resolveOld() { oldResolved = true; old.queueSignals = [] },
    publish() {
      assert.ok(subscription?.id, 'Admin operations event subscribed')
      const body = JSON.stringify({ version: 1, areas: ['ORDERS'] })
      subscription.socket.send(frame('MESSAGE', {
        destination: operationsTopic, subscription: subscription.id, 'message-id': ++messageId,
      }, body))
    },
  }
}

async function until(check, message) {
  const timer = Date.now() + 10_000
  while (Date.now() < timer) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error(message)
}

async function exercise(page) {
  const fixture = await installFixture(page)
  await page.goto(origin + '/dashboard')
  const bell = page.getByRole('button', { name: 'Open notifications', exact: true })
  const panel = page.locator('.order-attention-notifications')
  const previous = panel.getByRole('button', { name: /^previous/i })
  const next = panel.getByRole('button', { name: /^next/i })
  const waitForBell = async count => {
    await until(async () => bell.evaluate((button, expected) => {
      const descriptions = (button.getAttribute('aria-describedby') ?? '').split(/\s+/)
        .map(id => document.getElementById(id)?.textContent || '')
      descriptions.push(button.getAttribute('aria-description') ?? '')
      return descriptions.some(value => new RegExp(`\\b${expected}\\b.*(?:order|attention)`, 'i').test(value))
    }, count), `The notification bell does not announce ${count} orders needing attention`)
  }

  await waitForBell(2)
  await until(fixture.subscribed, 'Operations hints are required for live alert refresh')
  await bell.click()
  await panel.getByRole('heading', { name: /^Orders needing attention/ }).waitFor()
  await panel.getByText(oldReview, { exact: true }).waitFor()
  await panel.getByText(overduePacking, { exact: true }).waitFor()
  await page.getByText('Fixture personal notice', { exact: true }).waitFor()
  assert.match(await panel.innerText(), /11 days|overdue/i)
  assert.ok(fixture.reads.some(({ pathname, params }) => pathname === queuePath &&
    params.includeMerchantContacts === 'true' && params.view === 'attention' && params.page === '0'))
  assert.ok(fixture.reads.some(({ pathname, params }) => pathname === inboxPath && params.appFamily === 'SEQUO_ADMIN'))

  async function checkMerchant(signal, merchant, other) {
    const scoped = await panel.getByText(signal, { exact: true }).evaluate((node, phone) => {
      let parent = node
      while (parent && !parent.querySelector(`a[href="tel:${phone}"]`)) parent = parent.parentElement
      return parent?.innerText || ''
    }, merchant.phoneNumber)
    assert.ok(scoped.includes(merchant.name), `The ${signal} action shows the correct shop`)
    assert.ok(!scoped.includes(other.name), `The ${signal} action is scoped to the matching merchant`)
    assert.equal(await panel.locator(`a[href="tel:${merchant.phoneNumber}"]`).count(), 1)
  }
  await checkMerchant(oldReview, reviewMerchant, packingMerchant)
  await checkMerchant(overduePacking, packingMerchant, reviewMerchant)
  if (process.env.ORDER_ATTENTION_SCREENSHOT && page.context().browser().browserType().name() === 'chromium') {
    await page.screenshot({ path: process.env.ORDER_ATTENTION_SCREENSHOT, fullPage: true })
  }
  await next.click()
  await panel.getByText(noPhoneMerchant.name).waitFor()
  assert.equal(await panel.locator('a[href^="tel:"]').count(), 0, 'No phone link is shown without a saved shop contact')
  await previous.click()
  await panel.getByText(oldReview, { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'View order', exact: true }).click()
  await page.getByRole('region', { name: 'Order information' }).getByText(fixture.old.publicReference, { exact: true }).waitFor()

  await bell.click()
  await panel.getByText(oldReview, { exact: true }).waitFor()
  fixture.armDeadline()
  fixture.publish()
  await until(() => fixture.reads.some(read => read.pathname === countPath && read.nextDeadlineAt),
    'The open workspace should discover the next attention deadline')
  await waitForBell(3)
  await next.click()
  await panel.getByText(noPhoneMerchant.name).waitFor()
  await next.click()
  await panel.getByText(overduePacking, { exact: true }).waitFor()
  assert.match(await panel.innerText(), new RegExp(fixture.scheduled.publicReference))
  await previous.click()
  await panel.getByText(noPhoneMerchant.name).waitFor()
  await previous.click()
  await panel.getByText(reviewMerchant.name).waitFor()

  fixture.resolveOld()
  fixture.publish()
  fixture.publish()
  await waitForBell(2)
  await panel.getByText(noPhoneMerchant.name).waitFor()
  assert.doesNotMatch(await panel.innerText(), new RegExp(fixture.old.publicReference))
  assert.deepEqual(fixture.writes, [], 'Seeing attention alerts and opening the order never writes to the personal inbox or order records')
}

async function run(engine) {
  const executable = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await engine.launch({ headless: true, ...(engine.name() === 'chromium' ? executable : {}) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10_000)
  try {
    await exercise(page)
    console.log(`PASS ${engine.name()}: order attention badge, existing and newly overdue orders, scoped shop calls, pagination, resolution, and personal inbox isolation`)
  } catch (error) {
    throw new Error(`${engine.name()}: ${error.message}\n${(await page.locator('body').innerText()).slice(0, 3400)}`, { cause: error })
  } finally {
    await browser.close()
  }
}

Promise.allSettled([chromium, webkit].filter(engine => mode === 'both' || engine.name() === mode).map(run)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1 }
})
