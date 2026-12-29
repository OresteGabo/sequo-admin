/* Exercises cooperative creation and membership against a same-origin API fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const workspace = process.env.ADMIN_FIXTURE_WORKSPACE || process.cwd()
const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(workspace, 'dist'))
const { encodeReference } = require(path.join(workspace, 'src/humanReference.ts'))
const { isWorkspaceSection } = require(path.join(workspace, 'src/workspaceRoutes.ts'))
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const token = 'fixture-cooperative-operator'
const directoryPath = '/api/admin/web/merchants/search'
const cooperativePath = '/api/admin/cooperatives'
const now = '2026-03-05T13:00:00Z'
const errors = []
const requests = []

function merchant(id, name, sequence) {
  return { id: `internal-fixture-merchant-${id}`, name, status: 'ACTIVE', publicReference: encodeReference('MERCHANT', sequence) }
}
const north = merchant('north', 'Marché du Nord', '000041')
const south = merchant('south', 'Épicerie du Sud', '000042')
const coast = merchant('coast', 'Saveurs de la Côte', '000043')
const center = merchant('center', 'Épicerie Centrale', '000044')
const merchants = [north, south, coast, center]

function member(shop, role = 'MEMBER') {
  return { id: `fixture-member-${shop.id}`, merchantId: shop.id, merchantReference: shop.publicReference, merchantName: shop.name, role }
}
function cooperative(id, code, name, city, status, members, sequence) {
  return { id: `internal-fixture-coop-${id}`, publicReference: encodeReference('COOPERATIVE', sequence), code, name, city, area: null, status,
    members, reviewedAt: status === 'APPROVED' ? now : null, reviewReason: null, history: [] }
}
const existing = cooperative('assigame', 'ASSIGAME-MARKET', 'Marché d’Assigamé', 'Lomé', 'APPROVED', [member(north, 'OWNER')], '000041')
const untouched = cooperative('be', 'BE-MARKET', 'Marché de Bè', 'Lomé', 'APPROVED', [member(south, 'OWNER')], '000042')
const saved = cooperative('solidarity', 'E483901', 'Épiceries solidaires', 'Kara', 'PENDING_REVIEW', [], '000043')
const cooperatives = [existing, untouched]
const writes = () => requests.filter(item => item.method === 'POST' && item.pathname.startsWith(cooperativePath))

async function jsonBody(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  return JSON.parse(body)
}

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
  if (!pathname.startsWith('/api/')) {
    const appRoute = pathname === '/' || isWorkspaceSection(pathname.slice(1))
    const file = path.resolve(dist, `.${appRoute ? '/index.html' : pathname}`)
    if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end()
    return res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/html' }).end(fs.readFileSync(file))
  }
  const method = req.method
  const query = Object.fromEntries(searchParams)
  const json = (body, status = 200) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (req.headers.authorization !== `Bearer ${token}`) return json({ message: 'Fixture session missing' }, 401)
  requests.push({ pathname, method, query })
  try {
    if (pathname === '/api/auth/me') return json({ id: token, active: true, roles: ['ADMIN'], displayName: 'Cooperative fixture operator' })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
    if (pathname === '/api/admin/web/overview') return json({ totals: { orders: 0, merchants: merchants.length } })
    if (pathname === '/api/admin/monitoring/operations') return json({})
    if (pathname === '/api/admin/web/orders') return json([])
    if (pathname === '/api/admin/web/relay-sites') return json([{
      id: 'fixture-relay-kara', name: 'Relais de Kara', city: 'Kara', neighborhood: null, landmark: null,
      operatorUserId: null, latitude: null, longitude: null, status: 'ACTIVE', updatedAt: now,
    }])
    if (pathname === '/api/admin/web/merchants') return json(merchants)
    if (pathname === directoryPath) {
      const search = (query.q ?? '').trim().toLowerCase()
      const matching = merchants.filter(shop => [shop.name, shop.publicReference].some(value => value.toLowerCase().includes(search)))
      const page = Number(query.page ?? 0)
      const limit = Number(query.limit ?? 50)
      return json({ items: matching.slice(page * limit, (page + 1) * limit), page, limit, hasNext: (page + 1) * limit < matching.length })
    }
    if (pathname === '/api/references/resolve' && method === 'POST') {
      const lookup = await jsonBody(req)
      const record = [...merchants, ...cooperatives].find(item => (lookup.legacyId ? item.id : item.publicReference) === lookup.reference)
      return record ? json({ kind: lookup.kind, id: record.id, publicReference: record.publicReference }) : json({}, 404)
    }
    if (pathname === cooperativePath && method === 'GET') return json(cooperatives)
    if (pathname === cooperativePath && method === 'POST') {
      const body = await jsonBody(req)
      writes().at(-1).body = body
      assert.equal(body.code, undefined, 'Admin must ask the server to allocate the code')
      assert.equal(body.name, saved.name)
      assert.equal(body.city, saved.city)
      assert.equal(body.area, 'Centre-ville')
      assert.equal(body.ownerMerchantId, south.id)
      assert.deepEqual(body.memberMerchantIds, [north.id])
      assert.match(body.idempotencyKey, /\S/)
      if (cooperatives.some(item => item.id === saved.id)) {
        assert.deepEqual(body, writes()[0].body, 'Retry must preserve the initial payload and key')
        return json(saved)
      }
      saved.area = body.area
      saved.members = [member(south, 'OWNER'), member(north)]
      cooperatives.unshift(saved)
      return json({ message: 'Fixture response interrupted after commit' }, 503)
    }
    if (pathname === `${cooperativePath}/${existing.id}/members` && method === 'POST') {
      const body = await jsonBody(req)
      writes().at(-1).body = body
      assert.deepEqual(body, { merchantIds: [center.id, coast.id], role: 'MEMBER' })
      existing.members.push(member(coast), member(center))
      existing.status = 'PENDING_REVIEW'
      existing.reviewedAt = null
      return json(existing)
    }
    if (pathname === '/api/consolidations') return json([])
    if (method !== 'GET') errors.push(`Unexpected fixture write to ${pathname}`)
    return json({ message: 'Fixture route unavailable' }, 404)
  } catch (failure) {
    errors.push(failure.message)
    return json({ message: 'Fixture assertion failed' }, 500)
  }
})

const button = (page, label) => page.locator(`::-p-aria(${label}[role="button"])`)
const field = (page, label) => page.locator(`::-p-aria(${label})`)
const waitForText = (page, text) => page.waitForFunction(value => document.body.innerText.includes(value), {}, text)
const waitForSearch = (page, term) => page.waitForResponse(response => {
  const url = new URL(response.url())
  return response.ok() && response.request().method() === 'GET' && url.pathname === directoryPath && (url.searchParams.get('q') ?? '') === term
})

async function within(page, label, name) {
  const handle = (await page.waitForFunction((wantedLabel, wantedName) => {
    const matches = [...document.querySelectorAll('button')].filter(item => item.getClientRects().length &&
      (item.textContent.trim() === wantedLabel || item.getAttribute('aria-label') === `${wantedLabel} ${wantedName}`))
    for (const item of matches) {
      const row = item.closest('li, tr, [role="row"]')
      if (row?.innerText.includes(wantedName)) return item
    }
    return false
  }, {}, label, name)).asElement()
  await handle.click()
}

async function search(page, term) {
  const searchField = field(page, 'Merchant name or reference')
  if (term) await searchField.fill(term)
  else {
    const input = await searchField.waitHandle()
    await input.evaluate(node => { node.focus(); node.select() })
    await input.press('Backspace')
  }
  await Promise.all([waitForSearch(page, term), button(page, 'Search').click()])
}

async function merchantCheckbox(page, list, merchant, checked) {
  return (await page.waitForFunction((selector, name, wanted) => {
    return [...document.querySelectorAll(`${selector} input[type="checkbox"]`)].find(input =>
      input.closest('li')?.querySelector('strong')?.textContent.trim() === name && input.checked === wanted) || false
  }, {}, list, merchant.name, checked)).asElement()
}

async function checkMerchant(page, merchant, useKeyboard = false) {
  const checkbox = await merchantCheckbox(page, '.merchant-results', merchant, false)
  if (useKeyboard) {
    await checkbox.press('Space')
  } else {
    const label = (await checkbox.evaluateHandle(input => input.labels[0])).asElement()
    await label.click()
  }
  await merchantCheckbox(page, '.merchant-results', merchant, true)
}

async function check() {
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
    page.setDefaultTimeout(7500)
    page.on('pageerror', failure => errors.push(failure.message))
    await page.setViewport({ width: 1440, height: 900 })
    await page.setRequestInterception(true)
    page.on('request', request => void (new URL(request.url()).origin === origin ? request.continue() : request.abort()))
    await page.evaluateOnNewDocument(value => {
      localStorage.setItem('sequo_admin_language', 'en')
      sessionStorage.setItem('sequo_admin_access_token', value)
    }, token)

    await page.goto(`${origin}/#cooperatives`)
    await waitForText(page, existing.name)
    await button(page, '+ Add cooperative').click()
    await page.waitForFunction(name => !document.body.innerText.includes(name), {}, existing.name)
    const nameInput = await page.waitForSelector('::-p-aria(Cooperative name[role="textbox"])', { visible: true })
    assert.equal(await nameInput.evaluate(node => node.tagName), 'INPUT')
    assert.equal(await nameInput.evaluate(node => node.closest('form').querySelectorAll('textarea, input[name=code]').length), 0)
    const progress = '.cooperative-progress'
    const createButton = '::-p-aria(Create cooperative[role="button"])'
    await page.waitForSelector(progress, { visible: true })
    await waitForText(page, 'Progress & summary')
    const summaryText = () => page.$eval(progress, panel => panel.innerText)
    assert.match(await summaryText(), /Draft incomplete/i)
    for (const requirement of ['Enter cooperative name', 'Select a city', 'Choose a lead merchant']) {
      assert.ok((await summaryText()).includes(requirement), `The incomplete draft explains: ${requirement}`)
    }
    assert.equal(await page.$eval(createButton, node => node.disabled), true, 'An empty draft cannot be submitted')
    assert.equal(await page.$eval(progress, panel => getComputedStyle(panel).position), 'sticky')
    await page.setViewport({ width: 390, height: 844 })
    assert.equal(await page.$eval(progress, panel => getComputedStyle(panel).position), 'static', 'The summary follows the form on narrow screens')
    assert.equal(await page.$eval(progress, panel => panel.getBoundingClientRect().right <= window.innerWidth), true, 'The summary fits the narrow viewport')
    await page.setViewport({ width: 1440, height: 900 })
    await merchantCheckbox(page, '.merchant-results', north, false)
    if (process.env.COOPERATIVE_CREATE_FIXTURE_SCREENSHOT) {
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
      await page.screenshot({ path: process.env.COOPERATIVE_CREATE_FIXTURE_SCREENSHOT })
    }

    await field(page, 'Cooperative name').fill(saved.name)
    const city = await page.waitForSelector('::-p-aria(City[role="combobox"])', { visible: true })
    assert.equal(await city.evaluate(node => node.tagName), 'SELECT')
    await page.waitForFunction(() => [...document.querySelectorAll('select option')].some(option => option.label === 'Kara'))
    const cityOption = await city.evaluate(node => [...node.options].find(option => option.label === 'Kara').value)
    await city.select(cityOption)
    await field(page, 'Neighborhood (optional)').fill('Centre-ville')
    assert.equal(await page.$eval(createButton, node => node.disabled), true, 'A draft with details still requires a lead merchant')
    await search(page, north.name)
    await checkMerchant(page, north, true)
    await waitForText(page, 'Lead merchant')
    assert.equal(await page.$eval(createButton, node => node.disabled), false, 'The first selected merchant fills the lead requirement')
    assert.match(await summaryText(), /Ready to create/i)
    assert.ok(!(await summaryText()).includes('Choose a lead merchant'))
    await search(page, south.publicReference)
    await merchantCheckbox(page, '.selected-merchants', north, true)
    await merchantCheckbox(page, '.merchant-results', south, false)
    await within(page, 'Set as lead', south.name)
    await page.waitForFunction(name => {
      const focused = document.activeElement
      return focused?.getAttribute('aria-label') === `Lead merchant ${name}` && focused.getAttribute('aria-disabled') === 'true'
    }, {}, south.name)
    await merchantCheckbox(page, '.merchant-results', south, true)
    await page.waitForFunction(([selector, ...values]) => {
      const summary = document.querySelector(selector)?.innerText
      return summary && values.every(value => summary.includes(value))
    }, {}, [progress, saved.name, saved.city, 'Centre-ville', south.name])
    assert.equal(await page.$eval('.selected-merchants', (list, merchantName) => list.innerText.includes(merchantName), south.name), false,
      'A visible selection is shown once while off-search selections are retained')
    assert.equal(writes().length, 0, 'Browsing and choosing merchants does not save anything')
    await button(page, 'Create cooperative').click()
    await page.waitForSelector('::-p-aria(Retry save[role="button"])', { visible: true })
    assert.equal(writes().length, 1)
    await button(page, 'Retry save').click()
    await waitForText(page, saved.code)
    await waitForText(page, south.name)
    assert.equal(writes().length, 2, JSON.stringify(errors))
    assert.deepEqual(writes()[1], writes()[0])
    assert.equal(cooperatives.filter(item => item.id === saved.id).length, 1)
    assert.match(await page.$eval('main', main => main.innerText), /Awaiting review|Pending review/)
    assert.equal((await page.$eval('main', main => main.innerText)).includes(saved.id), false, 'Internal IDs must not be visible')

    await button(page, 'Back to cooperatives').click()
    await within(page, 'Manage', existing.name)
    await waitForText(page, existing.code)
    await button(page, 'Add merchants').click()
    await search(page, north.publicReference)
    await waitForText(page, 'No more merchants to add from these results.')
    assert.equal(await page.$('.merchant-results input[type="checkbox"]'), null, 'Already-enrolled merchants are excluded')
    const confirmButton = '::-p-aria(Confirm merchants[role="button"])'
    assert.equal(await page.$eval(confirmButton, node => node.disabled), true)
    await search(page, coast.name)
    await checkMerchant(page, coast)
    assert.equal(await page.$eval(confirmButton, node => node.disabled), false)
    await (await merchantCheckbox(page, '.merchant-results', coast, true)).press('Space')
    await merchantCheckbox(page, '.merchant-results', coast, false)
    assert.equal(await page.$eval(confirmButton, node => node.disabled), true)
    await checkMerchant(page, coast, true)
    await search(page, center.name)
    await checkMerchant(page, center)
    await (await merchantCheckbox(page, '.selected-merchants', coast, true)).press('Space')
    await waitForText(page, '1 merchant selected')
    await search(page, coast.name)
    await checkMerchant(page, coast)
    await merchantCheckbox(page, '.selected-merchants', center, true)
    await search(page, '')
    await merchantCheckbox(page, '.merchant-results', coast, true)
    await merchantCheckbox(page, '.merchant-results', center, true)
    await waitForText(page, '2 merchants selected')
    assert.equal(writes().length, 2)
    if (process.env.COOPERATIVE_FIXTURE_SCREENSHOT) await page.screenshot({ path: process.env.COOPERATIVE_FIXTURE_SCREENSHOT })
    await button(page, 'Confirm merchants').click()
    await page.waitForFunction(() => /Awaiting review|Pending review/.test(document.querySelector('main').innerText))
    await waitForText(page, center.name)
    assert.equal(writes().length, 3, JSON.stringify(errors))
    assert.equal(writes()[2].pathname, `${cooperativePath}/${existing.id}/members`)
    assert.deepEqual(untouched.members, [member(south, 'OWNER')], 'A different cooperative was untouched')
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('button, option')]
      .some(item => item.textContent.trim() === 'Record cooperative decision')), 'Approval controls remain available')

    await page.reload()
    await waitForText(page, existing.name)
    await within(page, 'Manage', existing.name)
    await waitForText(page, existing.code)
    await waitForText(page, coast.name)
    await waitForText(page, center.name)
    assert.match(await page.$eval('main', main => main.innerText), /Awaiting review|Pending review/)

    await button(page, 'Français').click()
    await waitForText(page, 'Coopératives')
    await page.waitForFunction(() => /En attente d’examen|En attente de validation/.test(document.querySelector('main').innerText))
    assert.equal(await page.$eval('html', element => element.lang), 'fr')
    await button(page, 'Ajouter des commerçants').click()
    await page.waitForSelector('::-p-aria(Confirmer les commerçants[role="button"])', { visible: true })
    await button(page, 'Annuler').click()
    await button(page, 'Retour aux coopératives').click()
    await button(page, '+ Ajouter une coopérative').click()
    await waitForText(page, 'Nom de la coopérative')
    const frenchCity = await page.waitForSelector('::-p-aria(Ville[role="combobox"])', { visible: true })
    const otherOption = await frenchCity.evaluate(node => [...node.options].find(option => option.label === 'Autre ville').value)
    await frenchCity.select(otherOption)
    await field(page, 'Nom de la ville').fill('Bafilo')
    assert.equal(writes().length, 3, 'Switching languages and reopening the form does not write')
    assert.deepEqual(errors, [])
    console.log('PASS cooperative draft summary and lead selection, creation and retry, merchant checkboxes and keyboard toggling, membership after reload, re-review, and English/French')
  } finally {
    await browser?.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

check().catch(failure => { console.error(failure); process.exitCode = 1 })
