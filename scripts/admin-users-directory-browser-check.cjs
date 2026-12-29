/*
 * Run against a same-origin LOCAL_FIXTURE build. Every request is intercepted.
 * ADMIN_FIXTURE_DIST=/path/to/dist NODE_PATH=/path/to/browser-tools/node_modules node scripts/admin-users-directory-browser-check.cjs
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium, webkit } = require('playwright-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const mode = process.argv[2] || 'both'
assert.ok(['both', 'chromium', 'webkit'].includes(mode), 'Unrecognized browser engine')
const origin = 'http://127.0.0.1:39190'
const directoryPath = '/api/admin/web/users/search'
const token = 'fixture-admin-users-directory'
const pageSize = 50
const timestamp = '2026-03-05T13:00:00Z'
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html' }
const groups = {
  customers: ['CUSTOMER'],
  relay: ['RELAY_PARTNER'],
  merchants: ['MERCHANT_OWNER', 'MERCHANT_STAFF'],
  admins: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
}

function user(sequence, name, roles, { status = 'ACTIVE', provider = 'EMAIL' } = {}) {
  const numericReference = String(sequence).padStart(6, '0')
  return {
    id: 'fixture-directory-account-' + sequence,
    publicReference: encodeReference('USER', numericReference),
    displayName: name,
    email: name.toLowerCase().replaceAll(' ', '.') + '@fixture.invalid',
    phoneNumber: sequence === 6 ? '+12025550129' : null,
    provider,
    roles,
    status,
    active: status === 'ACTIVE',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

const selectedCustomer = user(1, 'Camille Client', ['CUSTOMER'], { provider: 'GOOGLE' })
const relayOperator = user(2, 'Aya Relay Operator', ['RELAY_PARTNER'])
const merchantOwner = user(3, 'Alex Merchant Owner', ['MERCHANT_OWNER'])
const existingAdmin = user(4, 'Ada Workspace Admin', ['ADMIN'])
const relaySuspended = user(5, 'Sam Relay Operator', ['RELAY_PARTNER'], { status: 'SUSPENDED' })
const merchantStaff = user(6, 'Toni Merchant Staff', ['MERCHANT_STAFF'], { provider: 'APPLE' })
const rider = user(7, 'Claude Rider', ['COURIER'])
const legacySupport = user(8, 'Legacy Support', ['SUPPORT_AGENT'])
const directory = [
  selectedCustomer, relayOperator, merchantOwner, existingAdmin, relaySuspended, merchantStaff, rider, legacySupport,
  ...Array.from({ length: 48 }, (_, index) => user(index + 10, 'Fixture customer ' + (index + 1), ['CUSTOMER'])),
]
const matchesGroup = (person, group) => !group || group === 'all' || groups[group]?.some(role => person.roles.includes(role))

async function installFixture(page) {
  const reads = []
  const writes = []
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.addInitScript(value => {
    sessionStorage.setItem('sequo_admin_access_token', value)
    localStorage.setItem('sequo_admin_language', 'en')
  }, token)
  await page.routeWebSocket(origin.replace('http:', 'ws:') + '/ws', socket => {
    socket.onMessage(message => {
      if (String(message).startsWith('CONNECT\n')) {
        socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0')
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
    if (request.headers().authorization !== 'Bearer ' + token) return json({}, 401)
    const params = Object.fromEntries(searchParams)
    reads.push({ pathname, params })
    if (pathname === '/api/auth/me') {
      return json({ id: token, displayName: 'Fixture Owner', roles: ['SUPER_ADMIN'], active: true })
    }
    if (pathname === '/api/admin/web/notifications/unread-count') return json({ unreadCount: 0 })
    if (pathname === '/api/admin/web/orders/attention-count') return json({ attentionCount: 0, evaluatedAt: timestamp })
    if (pathname === '/api/admin/web/returns/inspection-count') return json({ awaitingInspection: 0 })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ VENDOR: 0, HUB: 0, RIDER: 0 })

    if (pathname === directoryPath) {
      const { group, role, state, includeCounts } = params
      const search = params.q?.toLowerCase() || ''
      const audience = directory.filter(person => (!state || person.status.toLowerCase() === state.toLowerCase())
        && (!search || [person.email, person.phoneNumber, person.publicReference, person.displayName]
          .some(field => field?.toLowerCase().includes(search))))
      const eligible = audience.filter(person => matchesGroup(person, group) && (!role || person.roles.includes(role)))
      const page = Number(params.page ?? 0)
      const limit = Number(params.limit ?? pageSize)
      const counts = { all: audience.length }
      for (const knownGroup of Object.keys(groups)) counts[knownGroup] = audience.filter(person => matchesGroup(person, knownGroup)).length
      return json({
        items: eligible.slice(page * limit, (page + 1) * limit),
        page, limit, hasNext: eligible.length > (page + 1) * limit,
        ...(includeCounts === 'true' && { counts }),
      })
    }

    const access = pathname.match(/^\/api\/admin\/web\/users\/([^/]+)\/access$/)
    if (access) {
      const person = directory.find(record => record.id === access[1])
      return person ? json({ user: person, memberships: [], history: [] }) : json({}, 404)
    }
    return json({}, 404)
  })
  return { reads, writes, pageErrors }
}

async function until(check, message) {
  const end = Date.now() + 8_000
  while (Date.now() < end) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error(message)
}

async function exercise(page, engine) {
  const fixture = await installFixture(page)
  const tabs = page.locator('.users-directory-tabs')
  const rows = page.locator('.users-table tbody tr')
  const preview = page.locator('.users-split-panel > .record-preview')
  const search = page.getByRole('searchbox', { name: 'Search all users', exact: true })
  const roleFilter = page.getByRole('combobox', { name: 'Filter users by role', exact: true })
  const stateFilter = page.getByRole('combobox', { name: 'Filter users by state', exact: true })
  const tab = label => tabs.locator('button').filter({ hasText: new RegExp('^' + label + '\\b') })
  const shows = person => preview.getByRole('heading', { name: person.displayName, exact: true }).waitFor()
  const directoryReads = () => fixture.reads.filter(({ pathname }) => pathname === directoryPath)
  const expectRead = (after, accepts, reason) => until(() => directoryReads().slice(after).some(({ params }) => accepts(params)), reason)
  const expectCount = (label, total) => until(async () => new RegExp('\\b' + total + '\\b').test(await tab(label).innerText()), label + ' has the whole server count')
  const selectRow = person => page.locator('.user-row-select').filter({ hasText: person.displayName }).click()

  await page.goto(origin + '/users')
  await shows(selectedCustomer)
  assert.ok(directoryReads().some(({ params }) => params.includeCounts === 'true'), 'The directory requests server counts')
  await expectCount('All users', 56)
  await expectCount('Customers', 49)
  await expectCount('Relay operators', 2)
  await expectCount('Merchants', 2)
  await expectCount('Admins', 1)
  assert.equal(await rows.count(), pageSize, 'Counts cover users on later pages')
  for (const { id } of directory.slice(0, pageSize)) assert.ok(!(await preview.innerText()).includes(id), 'Preview hides internal IDs')
  if (process.env.USERS_DIRECTORY_SCREENSHOT && engine.name() === 'chromium') {
    await page.screenshot({ path: process.env.USERS_DIRECTORY_SCREENSHOT })
  }

  let after = directoryReads().length
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expectRead(after, params => params.page === '1', 'Next requests the next server page')
  await shows(directory[pageSize])
  await expectCount('All users', 56)
  await page.getByRole('button', { name: 'Previous', exact: true }).click()
  await shows(selectedCustomer)

  after = directoryReads().length
  await tab('Relay operators').click()
  await expectRead(after, params => params.group === 'relay' && (params.page ?? '0') === '0', 'The relay tab sends the server group')
  await shows(relayOperator)
  await until(() => rows.count().then(count => count === 2), 'Both relay operators are shown')

  after = directoryReads().length
  const suspended = (await stateFilter.locator('option').evaluateAll(options => options.find(option => option.value.toLowerCase() === 'suspended')?.value))
  assert.ok(suspended, 'Suspended is available as an explicit state filter')
  await stateFilter.selectOption(suspended)
  await expectRead(after, params => params.state?.toLowerCase() === 'suspended' && params.group === 'relay', 'State and group are both sent')
  await shows(relaySuspended)
  await expectCount('All users', 1)
  await expectCount('Relay operators', 1)
  const allStates = await stateFilter.locator('option').evaluateAll(options =>
    options.find(option => /^(?:all|)$/i.test(option.value) || /all states|all statuses/i.test(option.textContent))?.value)
  assert.notEqual(allStates, undefined, 'The state filter has an all-states option')
  await stateFilter.selectOption(allStates)
  await expectCount('Relay operators', 2)

  after = directoryReads().length
  await tab('Merchants').click()
  await expectRead(after, params => params.group === 'merchants', 'The merchants tab sends a group, not a single merchant role')
  await shows(merchantOwner)
  await rows.filter({ hasText: merchantStaff.displayName }).waitFor()
  after = directoryReads().length
  await roleFilter.selectOption('MERCHANT_STAFF')
  await expectRead(after, params => params.group === 'merchants' && params.role === 'MERCHANT_STAFF', 'The role filter remains precise within a group')
  await shows(merchantStaff)
  assert.equal(await rows.count(), 1)
  await expectCount('Merchants', 2)

  await tab('All users').click()
  await expectCount('All users', 56)
  after = directoryReads().length
  await search.fill(selectedCustomer.publicReference.toLowerCase())
  await expectRead(after, params => params.q === selectedCustomer.publicReference.toLowerCase() &&
    (!params.group || params.group === 'all') && !params.role, 'Changing groups clears the exact role and reference search goes to the server')
  await shows(selectedCustomer)
  assert.equal(await search.evaluate(node => node === document.activeElement), true, 'Search remains focused as results update')
  await expectCount('All users', 1)
  await search.fill('')
  await expectCount('All users', 56)

  await selectRow(relayOperator)
  await shows(relayOperator)
  assert.equal(await page.locator('.user-row-select').filter({ hasText: relayOperator.displayName }).getAttribute('aria-pressed'), 'true')
  await preview.getByRole('button', { name: 'Open full profile', exact: true }).click()
  await page.locator('.workspace-layer').getByText('Account access and roles', { exact: true }).first().waitFor()
  assert.ok(fixture.reads.some(({ pathname }) => pathname === '/api/admin/web/users/' + relayOperator.id + '/access'),
    'The preview routes through the existing guarded account access workspace')
  await page.locator('.workspace-layer').getByRole('button', { name: /back to users/i }).click()
  await shows(relayOperator)
  assert.deepEqual(fixture.writes, [], 'Directory access and preview are read-only')
  assert.deepEqual(fixture.pageErrors, [])
}

async function run(engine) {
  const chrome = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await engine.launch({ headless: true, ...(engine.name() === 'chromium' ? chrome : {}) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  try {
    await exercise(page, engine)
    console.log(`PASS ${engine.name()}: Users counts, grouped filters, pagination, account preview and guarded profile navigation`)
  } finally { await browser.close() }
}

Promise.allSettled([chromium, webkit].filter(engine => mode === 'both' || engine.name() === mode).map(run)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1 }
})
