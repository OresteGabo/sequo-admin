/* Runs the manual workspace refresh regression in Chrome, or in a locally opened Safari tab. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const browserName = process.argv[2] || 'chrome'
const adminToken = 'steady-refresh-fixture'
const fixtureRoot = '/__steady-refresh'
const cooperativesPath = '/api/admin/cooperatives'
const deliveryPath = '/api/delivery/missions/fixture-delivery'
const coops = Array.from({ length: 50 }, (_, index) => ({
  id: `cooperative-${index}`, code: `COOP-${index}`, name: `Fixture cooperative ${index}`,
  city: 'Lomé', status: 'APPROVED', members: [], history: [],
}))
const at = '2026-03-05T13:00:00Z'
const delivery = {
  id: 'fixture-delivery', orderId: 'fixture-order', status: 'CREATED', deliveryMode: 'STANDARD',
  destinationType: 'CUSTOMER_ADDRESS', courierId: null, deliveryCode: encodeReference('DELIVERY', '000042'),
  publicReference: encodeReference('DELIVERY', '000042'), orderReference: encodeReference('ORDER', '000043'),
  createdAt: at, updatedAt: at,
  journey: { pickup: { name: 'Fixture pickup' }, events: Array.from({ length: 18 }, (_, index) => ({
    kind: index ? 'OFFERED' : 'CREATED',
    at: new Date(Date.parse(at) + index * 60_000).toISOString(),
  })) },
}
const writes = []
let gate = null
let receiveResult
const result = new Promise(resolve => { receiveResult = resolve })

async function checkInBrowser(token, gateway) {
  sessionStorage.setItem('sequo_admin_access_token', token)
  localStorage.setItem('sequo_admin_language', 'en')
  const check = (condition, message) => { if (!condition) throw new Error(message) }
  const pause = () => new Promise(resolve => setTimeout(resolve, 25))
  const wait = async (condition, message) => {
    const end = performance.now() + 10_000
    do {
      const value = await condition()
      if (value) return value
      await pause()
    } while (performance.now() < end)
    throw new Error(message)
  }
  const send = async (action, params = {}) => {
    const query = new URLSearchParams(params)
    const response = await fetch(`${gateway}/${action}?${query}`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`Fixture ${action} failed (${response.status})`)
    return response.json()
  }
  const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const steady = (node, focus, top, label) => {
    check(node.isConnected && node.getClientRects().length, `${label}: content unmounted`)
    check(document.activeElement === focus, `${label}: keyboard focus changed`)
    check(Math.abs(window.scrollY - top) <= 1, `${label}: scroll moved from ${top} to ${window.scrollY}`)
  }
  const refresh = async (resource) => {
    await send('arm', { resource })
    await frames()
    const label = resource === 'delivery' ? 'Refresh delivery details' : 'Refresh workspace'
    const button = document.querySelector(`[aria-label="${label}"]`)
    check(button && !button.disabled && button.getAttribute('aria-disabled') !== 'true', `${label} is unavailable`)
    button.click()
    await wait(async () => (await send('state')).waiting, `Workspace refresh did not send a ${resource} request`)
    await frames()
  }

  await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
  const indicator = document.createElement('output')
  indicator.className = 'steady-refresh-fixture-result'
  Object.assign(indicator.style, {
    position: 'fixed', insetInlineEnd: '10px', bottom: '10px', zIndex: '2147483647',
    maxWidth: '40rem', padding: '.6rem 1rem', background: '#142f37', color: '#fff',
  })
  indicator.textContent = 'Testing workspace refresh…'
  document.body.append(indicator)

  try {
    const row = await wait(() => [...document.querySelectorAll('.resource-table tbody tr')].find(
      element => element.innerText.includes('Fixture cooperative 38'),
    ), 'Cooperative directory did not load')
    const manage = row.querySelector('button')
    row.scrollIntoView({ block: 'center', behavior: 'instant' })
    manage.focus({ preventScroll: true })
    await frames()
    const directoryScroll = window.scrollY
    check(directoryScroll > 500, 'The fixture needs to scroll well into the cooperative directory')
    await refresh('cooperatives')
    steady(row, manage, directoryScroll, 'Scrolled directory during the request')
    await send('reply', { outcome: 'success' })
    await wait(() => row.textContent.includes('Kara'), 'Directory did not render the updated city')
    steady(row, manage, directoryScroll, 'Scrolled directory after the request')

    document.querySelector('a[href="/deliveries"]').click()
    const openDelivery = await wait(() => document.querySelector('.delivery-queue-open'), 'Delivery queue did not load')
    openDelivery.click()
    const journey = await wait(() => document.querySelector('.delivery-journey'), 'Selected delivery did not load')
    const actions = document.querySelector('[aria-label="Choose service action"]')
    actions.value = 'assign-policy'
    actions.dispatchEvent(new Event('change', { bubbles: true }))
    const reason = await wait(() => document.querySelector('.action-form textarea'), 'Assignment form did not open')
    const draft = 'Keep this unfinished assignment'
    const append = ' while the app refreshes'
    reason.value = draft
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    reason.scrollIntoView({ block: 'center', behavior: 'instant' })
    reason.focus({ preventScroll: true })
    reason.setSelectionRange(draft.length, draft.length)
    await frames()
    const detailScroll = window.scrollY
    check(detailScroll > 150, 'The selected delivery case needs a scrollable detail')

    await refresh('delivery')
    steady(journey, reason, detailScroll, 'Selected delivery during the request')
    check(reason.value === draft && reason.selectionStart === draft.length, 'Refreshing changed the initial draft or caret')
    reason.setRangeText(append, reason.selectionStart, reason.selectionEnd, 'end')
    reason.dispatchEvent(new InputEvent('input', { bubbles: true, data: append, inputType: 'insertText' }))
    await send('reply', { outcome: 'success' })
    await wait(() => journey.textContent.includes('Fixture pickup updated'), 'Selected delivery did not show fresh data')
    steady(journey, reason, detailScroll, 'Selected delivery after a successful refresh')
    check(reason.value === draft + append && reason.selectionStart === reason.value.length,
      'Successful background refresh changed the draft or caret')

    await refresh('delivery')
    await send('reply', { outcome: 'failure' })
    await wait(() => document.querySelector('.control-refresh-status')?.textContent.includes('Showing last loaded data.'),
      'Failed background refresh did not announce stale data')
    steady(journey, reason, detailScroll, 'Selected delivery after a failed refresh')
    check(journey.textContent.includes('Fixture pickup updated'), 'Failed refresh removed the last successful data')
    check(reason.value === draft + append && reason.selectionStart === reason.value.length,
      'Failed refresh changed the draft or caret')

    indicator.textContent = 'PASS · Scroll, focus, selection, draft, background failure'
    await send('result', { passed: 'true', agent: navigator.userAgent })
  } catch (failure) {
    indicator.textContent = `FAIL · ${failure.message}`
    await send('result', { message: failure.message, agent: navigator.userAgent })
  }
}

const server = http.createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
  const json = (body, status = 200) =>
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body))
  if (pathname === `${fixtureRoot}/setup.js`) return response.writeHead(200, {
    'Content-Type': 'text/javascript', 'Cache-Control': 'no-store',
  }).end(`(${checkInBrowser.toString()})(${JSON.stringify(adminToken)}, ${JSON.stringify(fixtureRoot)})`)
  if (pathname === `${fixtureRoot}/arm`) {
    gate = { path: searchParams.get('resource') === 'cooperatives' ? cooperativesPath : deliveryPath, reply: null }
    return json({})
  }
  if (pathname === `${fixtureRoot}/state`) return json({ waiting: Boolean(gate?.reply) })
  if (pathname === `${fixtureRoot}/reply`) {
    if (!gate?.reply) return json({}, 409)
    const { reply } = gate
    gate = null
    reply(searchParams.get('outcome') === 'success')
    return json({})
  }
  if (pathname === `${fixtureRoot}/result`) {
    receiveResult(Object.fromEntries(searchParams))
    return json({})
  }

  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
    if (request.headers.authorization !== `Bearer ${adminToken}`) return json({ message: 'Fixture session missing' }, 401)
    if (request.method !== 'GET') {
      writes.push(pathname)
      return json({ message: 'Unexpected write' }, 405)
    }
    if (pathname === '/api/auth/me') return json({ id: adminToken, displayName: 'Fixture operator', active: true, roles: ['ADMIN'] })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
    if (pathname === '/api/admin/web/deliveries') return json({ missions: [delivery] })
    if (pathname === '/api/admin/web/couriers') return json([])
    if (pathname === cooperativesPath || pathname === deliveryPath) {
      const body = pathname === cooperativesPath ? coops : delivery
      if (gate?.path !== pathname || gate.reply) return json(body)
      gate.reply = success => {
        if (!success) return json({ message: 'Fixture background failure' }, 503)
        if (pathname === cooperativesPath) coops[38].city = 'Kara'
        else delivery.journey.pickup.name = 'Fixture pickup updated'
        return json(body)
      }
      return
    }
    return json({ message: 'Fixture route unavailable' }, 404)
  }

  if (pathname === '/cooperatives' || pathname === '/deliveries' || pathname === '/') {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
      .replace('<head>', `<head><script src="${fixtureRoot}/setup.js"></script>`)
    return response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(html)
  }
  const file = path.resolve(dist, `.${pathname}`)
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end()
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
  response.end(fs.readFileSync(file))
})

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/cooperatives`
  let browser
  let deadline
  try {
    if (browserName === 'safari') {
      console.log(`Starting native Safari fixture at ${url}`)
      const opener = spawn('open', ['-a', 'Safari', url], { stdio: 'inherit' })
      await new Promise((resolve, reject) => {
        opener.on('error', reject)
        opener.on('exit', code => code === 0 ? resolve() : reject(new Error(`Safari open failed (${code})`)))
      })
    } else {
      const puppeteer = require('puppeteer-core')
      browser = await puppeteer.launch({
        executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        headless: true,
        args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
      })
      const page = await browser.newPage()
      await page.setViewport({ width: 1440, height: 900 })
      await page.goto(url)
    }
    const completed = await Promise.race([result, new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error('Browser fixture did not report a result')), 45_000)
    })])
    assert.equal(completed.passed, 'true', completed.message)
    assert.deepEqual(writes, [], 'Checking refresh never writes a business record')
    if (browserName === 'safari') assert.match(completed.agent, /Version\/.*Safari\//)
    console.log(`PASS ${browserName}: mounted rows, stable scroll and focus, selected delivery and draft, retained data after failure`)
  } finally {
    clearTimeout(deadline)
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
