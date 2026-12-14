const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { encodeReference } = require(path.resolve(process.cwd(), 'src/humanReference.ts'))

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const sourceFixtures = {
  'sub-fixture': { kind: 'MERCHANT_ORDER', reference: encodeReference('MERCHANT_ORDER', '000001') },
  'legacy-line': { kind: 'MERCHANT_ORDER', reference: encodeReference('MERCHANT_ORDER', '000002') },
  'mission-fixture': { kind: 'DELIVERY', reference: encodeReference('DELIVERY', '000003') },
  'mission-failed': { kind: 'DELIVERY', reference: encodeReference('DELIVERY', '000004') },
  'mission-empty': { kind: 'DELIVERY', reference: encodeReference('DELIVERY', '000005') },
}
const orderReference = encodeReference('ORDER', '000006')
const merchantReference = encodeReference('MERCHANT', '000007')
const courierReference = encodeReference('COURIER', '000008')
const recordedAt = '2026-11-08T12:00:00Z'
let expired = false

function entry(sourceType, sourceId, account, amountCfa, description, index) {
  const merchant = sourceType === 'OrderItem'
  return {
    id: `${sourceId}:${account}`, publicReference: encodeReference('LEDGER', String(index).padStart(6, '0')),
    account, direction: account === 'SequoDeliveryShortfallExpense' ? 'Debit' : 'Credit', amountCfa,
    merchantId: merchant ? 'merchant-fixture' : null,
    merchantReference: merchant ? merchantReference : null,
    courierId: merchant ? null : 'courier-fixture',
    courierReference: merchant ? null : courierReference,
    missionReference: merchant ? null : sourceFixtures[sourceId].reference,
    sourceType, sourceId, description, createdAt: recordedAt,
    workforceType: merchant ? null : 'Freelancer',
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fixture.invalid')
  if (!url.pathname.startsWith('/api/')) {
    const file = path.join(dist, url.pathname.startsWith('/assets/') ? url.pathname : '/index.html')
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(fs.readFileSync(file))
    return
  }
  const json = (body, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  if (expired) return json({}, 401)
  if (url.pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  assert.ok(req.headers.authorization?.startsWith('Bearer '))
  if (url.pathname === '/api/auth/me') {
    return json({ id: 'admin-fixture', email: 'fixture@example.invalid', active: true, roles: ['ADMIN'], provider: 'EMAIL' })
  }
  if (url.pathname === '/api/references/resolve') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const { reference, kind } = JSON.parse(raw)
    const match = Object.entries(sourceFixtures).find(([, fixture]) => fixture.reference === reference && fixture.kind === kind)
    return match ? json({ id: match[0], kind, publicReference: reference }) : json({}, 404)
  }
  if (url.pathname === '/api/admin/web/commissions') {
    return json({ defaultRateBps: 1500, overrides: [{
      merchantId: 'merchant-fixture', merchantReference, commissionRateBps: 1000, reason: 'Later approved override fixture',
      updatedByUserId: 'operator-fixture', updatedAt: recordedAt,
    }] })
  }
  if (url.pathname === '/api/admin/web/payments') return json({ merchantPayouts: [], webhookEvents: [] })
  if (url.pathname === '/api/merchant/sub-orders/sub-fixture') {
    return json({
      id: 'sub-fixture', publicReference: sourceFixtures['sub-fixture'].reference,
      orderId: 'order-fixture', orderReference, merchantId: 'merchant-fixture', merchantReference,
      status: 'HANDED_TO_COURIER', itemSubtotalCfa: 4000, commissionRateBps: 1500, commissionCfa: 600, merchantNetCfa: 3400,
      updatedAt: recordedAt,
    })
  }
  if (url.pathname.startsWith('/api/merchant/sub-orders/')) return json({}, 404)
  if (url.pathname === '/api/settlements/ledger') {
    const kind = url.searchParams.get('sourceType')
    const id = url.searchParams.get('sourceId')
    if (id === 'mission-failed') return json({}, 503)
    if (id === 'mission-empty') return json([])
    if (kind === 'OrderItem') return json([
      entry(kind, id, 'MerchantPayable', 3400, 'Merchant payable accrued after package receipt.', 1),
      entry(kind, id, 'SequoCommissionRevenue', 600, 'Sequo merchant commission revenue.', 2),
    ])
    return json([
      entry(kind, id, 'CourierPayable', 400, 'Independent courier pay accrued for completed paid mission; provider transfer unconfirmed.', 3),
      entry(kind, id, 'SequoDeliveryShortfallExpense', 80, 'INTERNAL_DIAGNOSTIC_FIXTURE', 4),
    ])
  }
  json({})
})

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true, args: ['--no-sandbox'],
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setRequestInterception(true)
    page.on('request', request => request.url().startsWith('http://127.0.0.1:') ? request.continue() : request.abort())
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('sequo_admin_access_token', 'fixture-access')
      sessionStorage.setItem('sequo_admin_refresh_token', 'fixture-refresh')
    })
    const root = `http://127.0.0.1:${server.address().port}/`
    async function openLedger(section) {
      await page.goto(`${root}#${section}`)
      if (section === 'commissions') {
        await page.waitForFunction(() => [...document.querySelectorAll('.summary-table td')].some(cell => /^10(?:\.00)?%$/.test(cell.textContent.trim())))
      }
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Finance records'))
      await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Finance records').click())
      await page.waitForSelector('.finance-ledger')
    }
    const form = '.finance-ledger form'
    const submit = `${form} button[type=submit]`
    const textOfLedger = () => page.$eval('.finance-ledger', node => node.innerText)
    async function selectReference(kind, id) {
      await page.select(`${form} select`, kind)
      await page.$eval(`${form} input[type=text], ${form} .reference-input input:not([type])`, (input, value) => {
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, sourceFixtures[id].reference)
      await page.waitForFunction(selector => {
        const button = document.querySelector(selector)
        return button && !button.disabled
      }, {}, submit)
    }
    async function lookup(kind, id) {
      await selectReference(kind, id)
      await page.click(submit)
      await page.waitForSelector('.finance-ledger .finance-card')
    }

    await openLedger('payments')
    await lookup('OrderItem', 'sub-fixture')
    const frozen = await textOfLedger()
    assert.match(frozen, /15\.00%/)
    assert.match(frozen, /3,400 CFA/)
    assert.ok(frozen.includes(merchantReference))

    await openLedger('commissions')
    await lookup('OrderItem', 'sub-fixture')
    assert.match(await textOfLedger(), /15\.00%/)

    await lookup('DeliveryMission', 'mission-fixture')
    const table = '.finance-entry-table'
    assert.deepEqual(await page.$$eval(`${table} thead th`, cells => cells.map(cell => cell.textContent.trim())),
      ['Entry', 'Direction', 'Amount', 'Recorded'])
    const rows = await page.$$eval(`${table} tbody tr`, entries => entries.map(row => [
      row.querySelector('th strong').textContent.trim(),
      ...[...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent.trim()),
      row.querySelector('time').dateTime,
    ]))
    assert.deepEqual(rows, [
      ['Amount owed to rider', 'Credit', '400 CFA', recordedAt],
      ['Delivery cost covered by Sequo', 'Debit', '80 CFA', recordedAt],
    ])
    const deliveries = await textOfLedger()
    assert.match(deliveries, /transfer is awaiting confirmation/)
    assert.doesNotMatch(deliveries, /mission-fixture|courier-fixture|INTERNAL_DIAGNOSTIC_FIXTURE/)

    await page.click('button[aria-label="Français"]')
    await page.waitForFunction(() => document.querySelector('.finance-entry-table th')?.textContent.trim() === 'Écriture')
    assert.match(await textOfLedger(), /Montant dû au livreur/)
    await page.click('button[aria-label="English"]')

    await lookup('OrderItem', 'legacy-line')
    assert.match(await textOfLedger(), /Commission details for this order are unavailable./)
    assert.match(await textOfLedger(), /Amount owed to merchant/)
    assert.doesNotMatch(await textOfLedger(), /15\.00%/)
    await lookup('DeliveryMission', 'mission-failed')
    assert.match(await textOfLedger(), /Recorded amounts are unavailable./)
    assert.equal(await page.$(table), null)
    await lookup('DeliveryMission', 'mission-empty')
    assert.match(await textOfLedger(), /No amounts recorded for this record./)
    assert.equal(await page.$(table), null)

    await openLedger('payments')
    await lookup('OrderItem', 'sub-fixture')
    assert.match(await textOfLedger(), /15\.00%/)
    await selectReference('DeliveryMission', 'mission-fixture')
    expired = true
    await page.click(submit)
    await page.waitForFunction(() => !document.querySelector('.finance-ledger'))
    assert.deepEqual(errors, [])
    console.log('PASS accounting entry columns, frozen commission values, human references, English and French, partial and empty results, expired session')
  } finally {
    await browser.close()
    server.close()
  }
}

run().catch(error => {
  console.error(error)
  server.close()
  process.exitCode = 1
})
