/* Checks both languages against an isolated same-origin API fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { readWorkspaceSection } = require('../src/workspaceRoutes.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const supportId = 'c0deface-1234-5678-abcd-000000000001'
const orderReference = 'C00-000-1TV'
const anotherOrderReference = 'C00-000-2SX'
const safariTrace = 'FAIL Second Safari Admin tab update did not arrive: {"ready":"complete","stage":"Lockers","socket":{"events":0}}'
const rawError = { requestId: supportId, message: safariTrace, detail: safariTrace, stack: safariTrace }
const sections = [
  ['Overview', 'Vue d’ensemble', 'Operations overview', 'Vue d’ensemble des opérations'],
  ['Orders', 'Commandes'],
  ['Deliveries', 'Livraisons'],
  ['Relay points', 'Points relais'],
  ['Returns', 'Retours'],
  ['Merchants', 'Commerçants'],
  ['Catalog', 'Catalogue'],
  ['Riders', 'Livreurs'],
  ['Users', 'Utilisateurs'],
  ['Cooperatives', 'Coopératives'],
  ['Payments', 'Paiements'],
  ['Commissions', 'Commissions'],
  ['Price negotiations', 'Négociations de prix'],
  ['Benefits', 'Avantages'],
  ['Notifications', 'Notifications'],
  ['Activity', 'Activité'],
  ['Settings', 'Paramètres'],
]

let directoryReads = 0
const server = http.createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost')
  const json = (body, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
  }
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (pathname === '/api/admin-auth/email-codes') return json(rawError, 503)
  if (pathname === '/api/auth/me') return json({
    id: 'fixture-admin', displayName: 'Fixture Owner', email: 'owner@example.invalid',
    roles: ['SUPER_ADMIN', 'ADMIN'], status: 'ACTIVE', active: true, provider: 'EMAIL',
  })
  if (pathname === '/api/admin/web/overview') return json({ totals: { orders: 1 } })
  if (pathname === '/api/admin/monitoring/operations') return json({ generatedAt: '2026-03-06T14:00:00Z' })
  if (pathname === '/api/admin/web/orders' || pathname === '/api/admin/web/orders/queue') {
    const order = {
      id: 'fixture-order', publicReference: orderReference, customerId: 'fixture-customer',
      orderStatus: 'REFUNDED', customerFacingStatus: 'Refund confirmation is unavailable.',
      serviceLevel: 'REGULAR', fulfillmentPriority: 'STANDARD', route: 'POINT_DE_RELAI',
      itemSubtotalCfa: 9900, deliveryFeeCfa: 400, totalCfa: 10300,
      paymentProvider: 'YAS_TOGO', paymentStatus: 'VALIDATED', createdAt: '2026-03-06T14:00:00Z',
    }
    const rows = [order, { ...order, id: 'fixture-second-order', publicReference: anotherOrderReference, customerFacingStatus: safariTrace }]
    return pathname === '/api/admin/web/orders' ? json(rows) : json({
      rows: rows.map(row => ({ ...row, queueSignals: [] })), page: 0, pageSize: 50, total: rows.length,
      pendingCount: 0, attentionCount: 0, evaluatedAt: '2026-03-06T14:00:00Z', nextDeadlineAt: null,
    })
  }
  if (pathname === '/api/admin/web/merchants/search') return json({
    items: [{ id: 'fixture-merchant', name: 'Marché de Tokoin', status: 'ACTIVE', commissionRateBps: 1755 }],
    page: 0, limit: 50, hasNext: false,
  })
  if (pathname === '/api/notifications/inbox') return json([
    { id: 'notice-generated', title: 'Payment confirmed', body: 'Payment was confirmed and fulfillment can continue.',
      eventType: 'PAYMENT_CONFIRMED', severity: 'INFO', createdAt: '2026-03-06T14:00:00Z' },
    { id: 'notice-staff', title: 'Pickup at 14:30', body: 'Leave the parcel by the front desk.',
      eventType: 'PAYMENT_CONFIRMED', severity: 'INFO', createdAt: '2026-03-06T14:01:00Z' },
  ])
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ RIDER: 0, VENDOR: 0, HUB: 0 })
  if (pathname === '/api/admin/web/users/search') {
    directoryReads++
    return json(rawError, 500)
  }
  if (pathname.startsWith('/api/')) return json({}, 404)

  const file = path.resolve(dist, `.${readWorkspaceSection({ pathname, hash: '' }) ? '/index.html' : pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404)
    return response.end()
  }
  response.setHeader('Content-Type', types[path.extname(file)] || 'text/html')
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
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.setViewport({ width: 1440, height: 1000 })
    const pageErrors = []
    page.on('pageerror', failure => pageErrors.push(failure.message))
    await page.setRequestInterception(true)
    page.on('request', request => void (new URL(request.url()).origin === origin ? request.continue() : request.abort()))

    const switchLanguage = async (label, locale) => {
      await page.click(`.admin-language-switch button[aria-label="${label}"]`)
      await page.waitForFunction(value => document.documentElement.lang === value, {}, locale)
    }
    const contains = (selector, text) => page.waitForFunction(
      (css, value) => [...document.querySelectorAll(css)].some(element => element.innerText.includes(value)),
      {}, selector, text,
    )
    const assertNoDiagnostics = async () => {
      const rendered = await page.evaluate(() => document.body.textContent)
      assert.ok(!rendered.includes(safariTrace), 'Raw failure details reached the DOM')
      assert.ok(!rendered.includes(supportId), 'The request ID reached the DOM')
    }
    const clickText = (selector, text) => page.evaluate((css, value) => {
      const match = [...document.querySelectorAll(css)].find(element => element.textContent.trim() === value)
      if (!match) throw new Error(`Fixture could not find ${value}`)
      match.click()
    }, selector, text)

    await page.goto(origin)
    await page.type('#work-email', 'owner@example.invalid')
    await clickText('button', 'I cannot access my phone')
    await clickText('button', 'Send email code')
    await contains('.auth-shell [role="alert"]', 'Email sign-in is temporarily unavailable.')
    await switchLanguage('Français', 'fr')
    await contains('.auth-shell [role="alert"]', 'La connexion par e-mail est temporairement indisponible.')
    await assertNoDiagnostics()
    await page.reload()
    await contains('.auth-shell h2', 'Bon retour')
    await switchLanguage('English', 'en')

    await page.evaluate(() => sessionStorage.setItem('sequo_admin_access_token', 'fixture-session'))
    await page.reload()
    await page.waitForSelector('.admin-shell')
    for (const [english, french, englishTitle = english, frenchTitle = french] of sections) {
      await clickText('.nav-button', english)
      await contains('.admin-shell h1', englishTitle)
      await switchLanguage('Français', 'fr')
      await contains('.admin-shell h1', frenchTitle)
      await contains('.nav-button[aria-current="page"]', french)
      await switchLanguage('English', 'en')
      await contains('.admin-shell h1', englishTitle)
    }

    await clickText('.nav-button', 'Orders')
    await contains('.orders-split-panel', orderReference)
    await contains('.orders-split-panel', 'Refund confirmation is unavailable.')
    await switchLanguage('Français', 'fr')
    await contains('.orders-split-panel', orderReference)
    await contains('.orders-split-panel', 'La confirmation du remboursement est indisponible.')
    await switchLanguage('English', 'en')
    await clickText('.order-row strong', anotherOrderReference)
    await contains('.orders-split-panel .record-preview', anotherOrderReference)
    await assertNoDiagnostics()

    await clickText('.nav-button', 'Merchants')
    await contains('.merchant-row', '17.55%')
    await switchLanguage('Français', 'fr')
    await contains('.merchant-row', '17,55')
    await contains('.merchant-row', 'Marché de Tokoin')
    await switchLanguage('English', 'en')

    await clickText('.nav-button', 'Notifications')
    await contains('tbody', 'Payment confirmed')
    await switchLanguage('Français', 'fr')
    await contains('tbody', 'Paiement confirmé')
    await contains('tbody', 'Pickup at 14:30')
    await switchLanguage('English', 'en')
    await contains('tbody', 'Payment confirmed')

    await clickText('.nav-button', 'Users')
    await contains('.admin-shell [role="alert"]', 'Could not load users.')
    const before = directoryReads
    await switchLanguage('Français', 'fr')
    await contains('.admin-shell [role="alert"]', 'Impossible de charger les utilisateurs.')
    await assertNoDiagnostics()
    assert.equal(directoryReads, before, 'Translating an existing error does not require another request')
    await page.evaluate(trace => {
      const reason = new Error(trace)
      window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
        cancelable: true, reason, promise: Promise.resolve(),
      }))
    }, safariTrace)
    await contains('.app-error-notice [role="alert"]', 'Une action n’a pas pu se terminer.')
    await switchLanguage('English', 'en')
    await contains('.app-error-notice [role="alert"]', 'An action could not finish.')
    await assertNoDiagnostics()
    await clickText('.app-error-notice button', 'Dismiss')
    assert.equal(await page.$('.app-error-notice'), null)
    assert.deepEqual(pageErrors, [])
    console.log(`PASS: login and all ${sections.length} Admin sections in English and French, saved language, existing errors, reference codes, percentages and notifications.`)
  } finally {
    await browser?.close()
    server.close()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
