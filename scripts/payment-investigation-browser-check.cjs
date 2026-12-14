/* Exercises the built Admin against local, synthetic payment records. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const orderId = 'persisted-order-37'
const orderReference = encodeReference('ORDER', 'ABC123')
const createdAt = '2026-11-08T10:00:00Z'
const updatedAt = '2026-11-08T11:00:03Z'
const fixtures = [
  { checkoutId: 'cart-' + 'a'.repeat(64), payload: 'AA0123', marker: '', provider: 'yas_togo' },
  { checkoutId: 'cart-' + 'b'.repeat(64), payload: 'BB0123', marker: 'TEST_NO_FUNDS:', provider: 'yas_togo' },
  { checkoutId: 'cart-' + 'c'.repeat(64), payload: 'CC0123', marker: 'KKIAPAY_SANDBOX:', provider: 'kkiapay' },
  { checkoutId: 'old-record', payload: 'DD0123', marker: '', provider: 'moov_africa' },
].map(record => ({
  ...record,
  publicReference: encodeReference('CHECKOUT', record.payload),
  paymentReference: record.marker + record.checkoutId,
}))
const [live, test, sandbox, earlier] = fixtures
const rawProvider = 'live:provider-transaction-fixture'
const rawEvent = 'provider-event-fixture'
const detailReads = []
let stage = 'pending'
let failDetail = false
let queueEmpty = false
let expired = false
let nonAdmin = false
let referenceLookups = 0

function checkout(record) {
  const completed = record === test || (record === live && stage === 'completed')
  return {
    checkoutId: record.checkoutId, publicReference: record.publicReference, paymentProvider: record.provider,
    paymentReference: record.paymentReference, providerReference: completed && record === live ? rawProvider : null,
    amountCfa: 4500, currency: 'XOF', createdAt, updatedAt,
    status: completed ? 'COMPLETED' : 'AWAITING_WEBHOOK', completedAt: completed ? updatedAt : null,
    orderId: completed && record === live ? orderId : null,
    orderReference: completed && record === live ? orderReference : null,
    orderStatus: completed && record === live ? 'ACCEPTED_FOR_FULFILLMENT' : null,
  }
}

function providerEvent(outcome, reason) {
  return {
    id: 'database-row-' + outcome, provider: live.provider,
    eventId: rawEvent + '-' + outcome, checkoutId: live.checkoutId,
    checkoutReference: live.publicReference, paymentReference: outcome === 'REVIEW_REQUIRED' ? 'different-payment-reference-fixture' : live.paymentReference, providerReference: rawProvider,
    amountCfa: 4200, status: 'VALIDATED', occurredAt: '2026-11-08T11:00:00Z', receivedAt: '2026-11-08T11:00:01Z',
    reconciliationStatus: outcome, reconciliationReason: reason,
    reconciledAt: outcome === 'LEGACY_REVIEW_REQUIRED' ? null : '2026-11-08T11:00:02Z',
  }
}

function events() {
  if (stage === 'pending') return []
  if (stage === 'completed') return [providerEvent('FULFILLED', 'order_fulfilled')]
  return [
    providerEvent('IGNORED', 'amount_mismatch'),
    providerEvent('REVIEW_REQUIRED', 'terminal_checkout_conflict'),
    providerEvent('ERROR', 'processing_failed'),
    providerEvent('LEGACY_REVIEW_REQUIRED', null),
  ]
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://fixture.invalid').pathname
  if (!pathname.startsWith('/api/')) {
    const file = pathname.startsWith('/assets/') ? path.join(dist, pathname) : path.join(dist, 'index.html')
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(fs.readFileSync(file))
    return
  }
  const json = (body, status = 200) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }
  if (expired) return json({}, 401)
  assert.equal(req.headers.authorization, 'Bearer fixture-access')
  if (pathname === '/api/references/resolve') {
    assert.equal(req.method, 'POST')
    let input = ''
    for await (const chunk of req) input += chunk
    const { kind, reference, legacyId } = JSON.parse(input)
    assert.equal(kind, 'CHECKOUT')
    referenceLookups++
    const record = fixtures.find(item => legacyId ? item.checkoutId === reference : item.publicReference === reference)
    return record ? json({ kind, id: record.checkoutId, publicReference: record.publicReference }) : json({}, 404)
  }
  assert.equal(req.method, 'GET', 'Investigation must never write payment state')
  if (pathname === '/api/auth/me') {
    return json({ id: 'admin-fixture', email: 'fixture@example.invalid', active: true, roles: [nonAdmin ? 'CUSTOMER' : 'ADMIN'], provider: 'EMAIL' })
  }
  if (pathname === '/api/admin/web/payments') {
    return json({ merchantPayouts: [], webhookEvents: events(), checkouts: queueEmpty ? [] : [live, test, sandbox].map(checkout) })
  }
  if (pathname.startsWith('/api/admin/web/payments/checkouts/')) {
    const id = decodeURIComponent(pathname.split('/').at(-1))
    detailReads.push(id)
    if (failDetail) return json({ message: 'Raw upstream exception fixture' }, 503)
    const record = fixtures.find(item => item.checkoutId === id)
    return record ? json({ checkout: checkout(record), events: record === live ? events() : [] }) : json({}, 404)
  }
  return json({})
})

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-sandbox'],
  })
  try {
    const page = await browser.newPage()
    const base = `http://127.0.0.1:${server.address().port}/`
    const panel = '.payment-investigation'
    const detail = `${panel} .checkout-detail`
    const queue = `${panel} [role="table"]`
    const text = async selector => (await page.$eval(selector, node => node.textContent)).replace(/\s+/gu, ' ')
    const waitForText = (selector, phrase) => page.waitForFunction(
      (css, value) => document.querySelector(css)?.textContent.includes(value), {}, selector, phrase,
    )
    const open = async record => {
      await page.click(`${queue} button[aria-label="Open payment session ${record.publicReference}"]`)
      await page.waitForSelector(detail)
      assert.equal(detailReads.at(-1), record.checkoutId)
      assert.match(await text(detail), new RegExp(record.publicReference))
    }
    const back = async () => {
      await clickLabel(detail, 'Back to payments')
      await page.waitForSelector(detail, { hidden: true })
    }
    const clickLabel = (selector, label) => page.evaluate((root, name) => {
      const match = [...document.querySelectorAll(`${root} button`)].find(node => node.textContent.trim() === name)
      if (!match || match.disabled) throw new Error(`Unavailable control: ${name}`)
      match.click()
    }, selector, label)
    const copy = async (selector, reference) => {
      await page.evaluate(() => { delete window.fixtureClipboard })
      await page.click(`${selector} button[aria-label^="Copy payment session reference"]`)
      await page.waitForFunction(value => window.fixtureClipboard === value, {}, reference)
    }
    const lookup = async (value, { legacy = false } = {}) => {
      const search = `${panel} .checkout-lookup`
      await page.evaluate(selector => { document.querySelector(selector).open = true }, search)
      const checkbox = `${search} input[type="checkbox"]`
      if (legacy !== await page.$eval(checkbox, input => input.checked)) await page.click(checkbox)
      const field = `${search} input:not([type="checkbox"])`
      await page.$eval(field, (input, content) => {
        input.value = content
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)
      await page.waitForFunction(selector => !document.querySelector(selector)?.disabled, {}, `${search} button[type="submit"]`)
      await page.click(`${search} button[type="submit"]`)
    }
    const noDiagnostics = async selector => assert.doesNotMatch(
      await text(selector), new RegExp([rawProvider, rawEvent, 'cart-[abc]{64}', 'different-payment-reference-fixture', 'KKIAPAY_SANDBOX:', 'TEST_NO_FUNDS:', 'database-row-'].join('|')),
    )

    await page.setViewport({ width: 1280, height: 1100 })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setRequestInterception(true)
    page.on('request', request => request.url().startsWith(base) ? request.continue() : request.abort())
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('sequo_admin_access_token', 'fixture-access')
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: async value => { window.fixtureClipboard = value } },
      })
    })

    await page.goto(base + '#payments')
    await page.waitForSelector(queue)
    assert.match(await text(queue), /Waiting for provider/)
    assert.match(await text(queue), /4,500 CFA/)
    assert.match(await text(queue), /Test checkout · no funds moved/)
    assert.match(await text(queue), /Sandbox payment · no live funds/)
    assert.doesNotMatch(await text(queue), /\bXOF\b/)
    await noDiagnostics(queue)
    await copy(`${queue} [role="row"]:nth-child(2)`, live.publicReference)

    await open(test)
    assert.match(await text(detail), /Test checkout · no funds moved/i)
    assert.match(await text(detail), /4,500 CFA/)
    await noDiagnostics(detail)
    await back()
    await open(sandbox)
    assert.match(await text(detail), /Sandbox/i)
    await noDiagnostics(detail)
    await back()
    await open(live)
    assert.doesNotMatch(await text(detail), /Test checkout|Sandbox/i)
    assert.match(await text(detail), /No updates from the provider/)
    assert.match(await text(detail), /No order linked/)
    await copy(detail, live.publicReference)

    stage = 'investigate'
    await clickLabel(detail, 'Refresh payment session')
    await waitForText(detail, 'Amount differs from the order')
    const investigation = await text(detail)
    for (const phrase of ['Verified', 'No change to the order', 'Needs review', 'Processing failed', 'Older payment needs review', '4,200 CFA']) {
      assert.ok(investigation.includes(phrase), phrase)
    }
    assert.doesNotMatch(investigation, /\bXOF\b|amount_mismatch|LEGACY_REVIEW_REQUIRED/)
    await noDiagnostics(detail)

    const technical = `${detail} .payment-timeline details summary`
    await page.click(technical)
    await waitForText(detail, rawEvent + '-IGNORED')
    assert.match(await text(detail), new RegExp(rawProvider))
    assert.doesNotMatch(await text(detail), new RegExp(live.paymentReference))
    await page.click(technical)
    await page.waitForFunction(selector => !document.querySelector(selector), {}, `${detail} .payment-timeline details dl`)
    await noDiagnostics(detail)

    const technicalSummaries = await page.$$(technical)
    assert.equal(technicalSummaries.length, 4)
    await technicalSummaries[1].click()
    await waitForText(detail, 'different-payment-reference-fixture')
    await technicalSummaries[1].click()
    await page.waitForFunction(selector => !document.querySelector(selector), {}, `${detail} .payment-timeline details dl`)
    const primaryTechnical = `${detail} > details summary`
    await page.click(primaryTechnical)
    await waitForText(detail, live.paymentReference)
    await page.click(primaryTechnical)
    await page.waitForFunction(selector => !document.querySelector(selector), {}, `${detail} > details dl`)
    await noDiagnostics(detail)

    stage = 'completed'
    await clickLabel(detail, 'Refresh payment session')
    await waitForText(detail, orderReference)
    assert.match(await text(detail), /Order recorded/)
    assert.doesNotMatch(await text(detail), new RegExp(orderId))
    await noDiagnostics(detail)
    await page.click('button[aria-label="Français"]')
    await waitForText(detail, 'Commande enregistrée')
    assert.match(await text(detail), /4 500 CFA/)
    await page.click('button[aria-label="English"]')
    await waitForText(detail, 'Order recorded')

    const report = '.payment-provider-updates'
    await clickLabel('body', 'Provider updates')
    await waitForText(report, live.publicReference)
    assert.match(await text(report), /4,200 CFA/)
    assert.match(await text(report), /Order recorded/)
    await noDiagnostics(report)
    await copy(report, live.publicReference)
    const updateDetails = `${report} details summary`
    await page.click(updateDetails)
    await waitForText(report, rawEvent + '-FULFILLED')
    await page.click(`${report} button[aria-label="Copy payment update ID"]`)
    await page.waitForFunction(value => window.fixtureClipboard === value, {}, rawEvent + '-FULFILLED')
    await page.click(updateDetails)
    await page.waitForFunction(selector => !document.querySelector(selector), {}, `${report} details dl`)
    await noDiagnostics(report)
    await page.click('button[aria-label="Français"]')
    await waitForText(report, 'Commande enregistrée')
    assert.match(await text(report), /4 200 CFA/)
    await page.click('button[aria-label="English"]')
    const beforeReportOpen = detailReads.length
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/admin/web/payments/checkouts/${live.checkoutId}`)),
      clickLabel(report, 'Open payment session'),
    ])
    await page.waitForFunction(selector => document.querySelector(selector)?.getClientRects().length, {}, detail)
    assert.equal(detailReads.length, beforeReportOpen + 1)
    assert.equal(detailReads.at(-1), live.checkoutId)

    await page.reload()
    await page.waitForSelector(queue)
    await lookup(live.publicReference)
    await waitForText(detail, orderReference)
    assert.ok(referenceLookups > 0)

    failDetail = true
    await clickLabel(detail, 'Refresh payment session')
    await waitForText(panel, 'Showing the last loaded payment session.')
    assert.ok(await page.$(detail))
    assert.doesNotMatch(await text(panel), /Raw upstream exception fixture/)
    failDetail = false

    await back()
    queueEmpty = true
    await clickLabel(panel, 'Refresh payment sessions')
    await waitForText(panel, 'No payment sessions recorded.')
    await lookup(earlier.checkoutId, { legacy: true })
    await waitForText(detail, earlier.publicReference)
    await back()
    await lookup('missing', { legacy: true })
    await waitForText(panel, 'This payment session could not be found.')
    assert.equal(await page.$(detail), null)

    expired = true
    await clickLabel(panel, 'Refresh payment sessions')
    await page.waitForSelector(panel, { hidden: true })
    expired = false
    nonAdmin = true
    await page.reload()
    await waitForText('body', 'not allowed to use SEQUO Admin')
    assert.equal(await page.$(panel), null)
    const signedOut = await browser.newPage()
    await signedOut.goto(base + '#payments')
    await signedOut.waitForSelector('input[type="email"]')
    assert.equal(await signedOut.$(panel), null)
    await signedOut.close()

    assert.deepEqual(errors, [])
    console.log('PASS: copyable public payment references, read-only canonical lookups, test and sandbox labels, CFA, private references behind disclosure, distinct provider outcomes, provider report reopening, persisted order, retry, and session guards.')
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch(error => {
  console.error(error)
  server.close()
  process.exitCode = 1
})
