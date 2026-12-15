/* Runs the built Admin sign-in views against an isolated same-origin fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { readWorkspaceSection } = require('../src/workspaceRoutes.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const owner = {
  id: 'fixture-owner', email: 'owner@example.invalid', displayName: 'Fixture Owner',
  provider: 'EMAIL', roles: ['SUPER_ADMIN'], active: true, status: 'ACTIVE',
}
const authTokens = { accessToken: 'fixture-tab-access', refreshToken: 'fixture-tab-refresh', user: owner }
const approvalCode = 'QT2-DF7'
const exchangeToken = 'fixture-browser-proof-7dc87a8c'
const emailCode = 'EM4-DF9'
const opaqueQr = 'Scr0tAToz16GR3yQenRHE9qD32vUQH99IVdWvfitQr1'
// ZXing-encoded opaque fixture token, matching the API's native matrix and quiet zone.
const qrMatrix = [
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
  '0000111111101111010001000011111110000',
  '0000100000100001100010110010000010000',
  '0000101110100101010000010010111010000',
  '0000101110100011010000010010111010000',
  '0000101110100011101111111010111010000',
  '0000100000100101011011001010000010000',
  '0000111111101010101010101011111110000',
  '0000000000001100111010110000000000000',
  '0000110110100100101111110010000010000',
  '0000001111001010011100000111101100000',
  '0000101101110100101100101100001100000',
  '0000110111011000001101000000110000000',
  '0000101011110110000100101111100110000',
  '0000000010000010110010010111101110000',
  '0000010110101100011101110110010010000',
  '0000010100000100101010111101111100000',
  '0000110111110111100000000000001100000',
  '0000111111011011001001001101100000000',
  '0000110010101000111100011100101010000',
  '0000110000011101010000100100101110000',
  '0000111010100011001000001111100110000',
  '0000000000001000100110001000111110000',
  '0000111111100011011111011010101000000',
  '0000100000100101100011011000110100000',
  '0000101110101011101001011111110100000',
  '0000101110101000010100001101000010000',
  '0000101110100001110110100010101110000',
  '0000100000101011000010000010011010000',
  '0000111111101110101001011001010000000',
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
  '0000000000000000000000000000000000000',
]
const requests = new Map()
const exchanged = []
const emailSent = []
const emailVerified = []
let responseMode = 'qr'

async function requestBody(request) {
  let data = ''
  for await (const chunk of request) data += chunk
  return JSON.parse(data)
}

const server = http.createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://fixture.invalid')
    const json = (body, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    const base = '/api/admin-auth/login-requests'
    if (pathname === base && request.method === 'POST') {
      const body = await requestBody(request)
      assert.equal(body.email, owner.email)
      assert.equal(body.compactKeypad, true)
      assert.equal(body.qrApproval, true)
      assert.ok(body.deviceLabel)
      const requestId = 'login-request-' + (requests.size + 1)
      const expiresAt = new Date(Date.now() + (responseMode === 'expire' ? 3500 : 90_000)).toISOString()
      const mode = responseMode
      requests.set(requestId, { mode, expiresAt, approved: false, polls: 0 })
      const qr = mode === 'malformed' ? qrMatrix.with(5, opaqueQr) : qrMatrix
      return json({
        requestId, code: approvalCode, expiresAt, pollingIntervalSeconds: 2,
        ...(mode === 'legacy' ? {} : { exchangeToken, qrMatrix: qr }),
      })
    }
    if (pathname.startsWith(base + '/')) {
      const [id, action] = pathname.slice(base.length + 1).split('/')
      const entry = requests.get(id)
      if (!entry) return json({}, 404)
      if (action === 'exchange') {
        assert.equal(request.method, 'POST')
        const body = await requestBody(request)
        assert.ok(entry.approved)
        assert.ok(entry.polls)
        assert.equal(body.exchangeToken, entry.mode === 'legacy' ? undefined : exchangeToken)
        assert.equal(body.code, approvalCode)
        assert.ok(body.deviceId)
        assert.doesNotMatch(JSON.stringify(body), new RegExp(opaqueQr))
        exchanged.push(id)
        return json(authTokens)
      }
      assert.equal(request.method, 'GET')
      entry.polls++
      return json({ status: entry.approved ? 'APPROVED' : 'PENDING', expiresAt: entry.expiresAt })
    }
    if (pathname === '/api/admin-auth/email-codes') {
      assert.equal(request.method, 'POST')
      emailSent.push(await requestBody(request))
      return json({ status: 'ACCEPTED', expiresInSeconds: 300, retryAfterSeconds: 60 })
    }
    if (pathname === '/api/admin-auth/email-codes/verify') {
      assert.equal(request.method, 'POST')
      emailVerified.push(await requestBody(request))
      return json(authTokens)
    }
    if (pathname === '/api/auth/me') {
      return json(owner, request.headers.authorization === `Bearer ${authTokens.accessToken}` ? 200 : 401)
    }
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (pathname === '/api/notifications/inbox') return json([])
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ RIDER: 0, VENDOR: 0, HUB: 0 })
    if (pathname.startsWith('/api/')) return json({})

    const file = path.resolve(dist, `.${readWorkspaceSection({ pathname, hash: '' }) ? '/index.html' : pathname}`)
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404)
      response.end()
      return
    }
    response.setHeader('Content-Type', types[path.extname(file)] || 'text/html')
    response.end(fs.readFileSync(file))
  } catch (error) {
    response.writeHead(500)
    response.end()
    throw error
  }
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
    const errors = []
    const offsiteRequests = []
    let page

    async function signInPage(mode, route = '/') {
      responseMode = mode
      const previous = page
      page = await browser.newPage()
      if (previous) await previous.close()
      page.setDefaultTimeout(7500)
      page.on('pageerror', failure => errors.push(failure.message))
      await page.setRequestInterception(true)
      page.on('request', request => {
        if (new URL(request.url()).origin === origin) void request.continue()
        else {
          offsiteRequests.push(request.url())
          void request.abort()
        }
      })
      await page.goto(`${origin}${route}`)
      await page.type('#work-email', owner.email)
    }
    const waitForText = (selector, text) => page.waitForFunction(
      (css, value) => document.querySelector(css)?.textContent.includes(value),
      {}, selector, text,
    )
    const clickText = text => page.evaluate(value => {
      const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === value)
      if (!button || button.disabled) throw new Error(`Fixture could not click ${value}`)
      button.click()
    }, text)
    const revealManual = () => clickText('Show manual code')
    const lastRequest = () => [...requests.entries()].at(-1)
    const qrSelector = '.approval-qr-card canvas'
    const auth = '.auth-shell'

    async function assertSecretsAbsent({ allowManual = false } = {}) {
      const html = await page.content()
      assert.doesNotMatch(html, new RegExp([exchangeToken, opaqueQr, qrMatrix[4]].join('|')))
      if (!allowManual) assert.doesNotMatch(html, new RegExp(approvalCode))
      const stores = await page.evaluate(() => JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)]))
      assert.doesNotMatch(stores, new RegExp([approvalCode, exchangeToken, opaqueQr, qrMatrix[4]].join('|')))
    }

    async function assertCanvas() {
      const pixels = await page.$eval(qrSelector, (canvas, expected) => {
        const [width, height] = [canvas.width, canvas.height]
        const scale = width / expected
        if (width !== height || !Number.isInteger(scale)) return []
        const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
        return Array.from({ length: expected }, (_, y) =>
          Array.from({ length: expected }, (_, x) => data[(y * scale * width + x * scale) * 4] === 0 ? '1' : '0').join(''),
        )
      }, qrMatrix.length)
      assert.deepEqual(pixels, qrMatrix)
    }

    await signInPage('qr', '/users?from=bookmark')
    await clickText('Continue with the Sequo app')
    await page.waitForSelector(qrSelector)
    await waitForText(auth, 'Settings → Admin login requests → Scan sign-in QR')
    await waitForText(auth, 'Waiting for approval')
    await waitForText(auth, 'Expires in')
    assert.ok(await page.$eval('#work-email', input => input.disabled))
    await assertCanvas()
    await assertSecretsAbsent()
    const [qrId, qr] = lastRequest()

    await revealManual()
    await waitForText('.approval-code-card', approvalCode)
    await page.waitForSelector(qrSelector, { hidden: true })
    await assertSecretsAbsent({ allowManual: true })
    await clickText('Back to QR code')
    await page.waitForSelector(qrSelector)
    await assertSecretsAbsent()

    await page.click('button[aria-label="Français"]')
    await waitForText(auth, 'Paramètres → Demandes de connexion admin → Scanner le QR de connexion')
    await waitForText(auth, 'En attente d’approbation')
    await assertCanvas()
    await page.click('button[aria-label="English"]')
    await waitForText(auth, 'Waiting for approval')
    assert.equal(requests.size, 1)
    assert.deepEqual(exchanged, [])
    qr.approved = true
    await page.waitForSelector('.admin-shell')
    assert.deepEqual(exchanged, [qrId])
    await page.waitForSelector('.nav-button[href="/users"][aria-current="page"]')
    assert.equal(page.url(), `${origin}/users?from=bookmark`)
    await assertSecretsAbsent()

    await signInPage('legacy')
    await clickText('Continue with the Sequo app')
    await waitForText(auth, 'QR sign-in is unavailable for this request')
    assert.equal(await page.$(qrSelector), null)
    await assertSecretsAbsent()
    await revealManual()
    await waitForText('.approval-code-card', approvalCode)
    await clickText('Hide manual code')
    await assertSecretsAbsent()
    const [legacyId, legacy] = lastRequest()
    legacy.approved = true
    await page.waitForSelector('.admin-shell')
    assert.deepEqual(exchanged, [qrId, legacyId])

    await signInPage('malformed', '/?from=legacy#settings')
    await clickText('Continue with the Sequo app')
    await waitForText(auth, 'QR sign-in is unavailable for this request')
    assert.equal(await page.$(qrSelector), null)
    await assertSecretsAbsent()
    const [, malformed] = lastRequest()
    await clickText('I cannot access my phone')
    await page.waitForSelector('.email-fallback-card')
    await assertSecretsAbsent()
    const pollsBeforeEmail = malformed.polls
    await clickText('Send email code')
    await page.waitForSelector('.email-fallback-card input')
    await page.type('.email-fallback-card input', emailCode)
    await clickText('Verify and open workspace')
    await page.waitForSelector('.admin-shell')
    await page.waitForSelector('.nav-button[href="/settings"][aria-current="page"]')
    assert.equal(page.url(), `${origin}/settings?from=legacy`)
    assert.deepEqual(emailSent, [{ email: owner.email }])
    assert.equal(emailVerified[0]?.code, emailCode)
    assert.equal(emailVerified[0]?.email, owner.email)
    assert.equal(malformed.polls, pollsBeforeEmail)

    await signInPage('expire')
    await clickText('Continue with the Sequo app')
    await page.waitForSelector(qrSelector)
    await revealManual()
    await waitForText('.approval-code-card', approvalCode)
    await waitForText(auth, 'This sign-in request is no longer active.')
    assert.equal(await page.$('.approval-code-card'), null)
    assert.equal(await page.$(qrSelector), null)
    assert.ok(await page.$eval('#work-email', input => !input.disabled))
    await assertSecretsAbsent()
    assert.deepEqual(exchanged, [qrId, legacyId])
    assert.deepEqual(offsiteRequests, [])
    assert.deepEqual(errors, [])
    console.log('PASS: QR pixels, explicit manual code, old and malformed responses, French switching, tab-held exchange proof, email fallback, direct and legacy deep links after sign-in, expiry, and no offsite requests.')
  } finally {
    await browser?.close()
    server.close()
  }
}

run().catch(error => {
  console.error(error)
  server.close()
  process.exitCode = 1
})
