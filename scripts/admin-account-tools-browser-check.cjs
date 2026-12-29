/*
 * Run against a same-origin LOCAL_FIXTURE build. Requests are intercepted in Playwright.
 * ADMIN_FIXTURE_DIST=/path/to/dist NODE_PATH=/path/to/browser-tools/node_modules node scripts/admin-account-tools-browser-check.cjs
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium, webkit } = require('playwright-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.resolve('dist'))
const mode = process.argv[2] || 'both'
assert.ok(['both', 'chromium', 'webkit'].includes(mode), 'Unrecognized browser engine')
const origin = 'http://127.0.0.1:39191'
const auditPath = '/api/admin/web/activity'
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html' }
const recordedAt = '2026-03-05T13:00:00Z'
const actorReference = encodeReference('USER', '000031')
const account = {
  id: 'fixture-directory-account',
  publicReference: encodeReference('USER', '000032'),
  displayName: 'Fixture Account',
  email: 'account@fixture.invalid',
  provider: 'EMAIL',
  roles: ['CUSTOMER'],
  status: 'ACTIVE',
  active: true,
  updatedAt: recordedAt,
  createdAt: recordedAt,
}
const auditRows = [
  {
    id: 'fixture-activity-record-1',
    operationId: 'fixture-activity-operation-1',
    actorUserId: 'private-fixture-actor-id',
    actorReference,
    action: 'PUT /api/admin/web/users/{userId}/roles/{roleCode}',
    targetReference: 'userId=private-fixture-target-id',
    phase: 'HTTP_SUCCEEDED',
    httpStatus: 200,
    createdAt: recordedAt,
  },
  {
    id: 'fixture-activity-record-2',
    operationId: 'fixture-activity-operation-2',
    actorUserId: 'private-fixture-actor-id',
    actorReference,
    action: 'POST /api/admin/web/directory/accounts',
    targetReference: '',
    phase: 'HTTP_FAILED',
    httpStatus: 409,
    createdAt: recordedAt,
  },
]

async function installFixture(page, role) {
  const token = 'fixture-account-tools-' + role
  const reads = []
  const writes = []
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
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
      return json({ id: token, displayName: 'Fixture Staff', roles: [role], active: true })
    }
    if (pathname === '/api/admin/web/notifications/unread-count') return json({ unreadCount: 0 })
    if (pathname === '/api/admin/web/orders/attention-count') return json({ attentionCount: 0, evaluatedAt: recordedAt })
    if (pathname === '/api/admin/web/returns/inspection-count') return json({ awaitingInspection: 0 })
    if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ VENDOR: 0, HUB: 0, RIDER: 0 })
    if (pathname === '/api/admin/web/users/search') {
      return json({
        items: [account], page: Number(params.page ?? 0), limit: Number(params.limit ?? 50), hasNext: false,
        ...(params.includeCounts === 'true' && { counts: { all: 1, customers: 1, relay: 0, merchants: 0, admins: 0 } }),
      })
    }
    if (pathname === '/api/admin/web/account-deletion-requests') return json([])
    if (pathname === auditPath) return json(auditRows)
    return json({}, 404)
  })
  return { reads, writes, errors }
}

const ownerTools = [
  'users', 'owner-create-personnel', 'owner-accounts', 'user-access-management', 'merchant-memberships',
  'account-deletion-requests', 'account-deletion-case', 'activity-journal',
].sort()
const ownerOnly = new Set(['owner-create-personnel', 'owner-accounts'])
const operatorTools = ownerTools.filter(id => !ownerOnly.has(id))
const toolValues = picker => picker.locator('option').evaluateAll(options => options.map(option => option.value).filter(Boolean).sort())

async function openHub(page) {
  await page.goto(origin + '/users')
  const opener = page.getByRole('button', { name: 'Account tools', exact: true })
  await opener.focus()
  await opener.press('Enter')
  const hub = page.locator('.account-tools-workspace')
  await hub.waitFor()
  return hub
}

async function verifyRecentActivity(hub, reads) {
  const recent = hub.locator('.account-tools-activity')
  await recent.getByText('Grant account role', { exact: true }).waitFor()
  await recent.getByText('Create personnel account', { exact: true }).waitFor()
  await recent.getByText('Request accepted', { exact: true }).waitFor()
  await recent.getByText('Request failed', { exact: true }).waitFor()
  assert.match(await recent.innerText(), new RegExp(actorReference))
  assert.doesNotMatch(await recent.innerText(), /\/api\/|private-fixture-|fixture-activity-operation/)
  assert.ok(reads.some(({ pathname, params }) => pathname === auditPath &&
    params.operationalOnly === 'true' && params.accountOnly === 'true' && params.limit === '6'),
    'Recent account activity is filtered on the server before pagination')
}

async function exerciseOwner(page, engine) {
  const fixture = await installFixture(page, 'SUPER_ADMIN')
  const hub = await openHub(page)
  const picker = hub.locator('.workspace-tool-picker select')
  const cards = hub.locator('.account-tool-card')
  assert.deepEqual(await toolValues(picker), ownerTools, 'All previously available account tools are accessible')
  assert.equal(await cards.count(), ownerTools.length)
  await verifyRecentActivity(hub, fixture.reads)

  if (process.env.ACCOUNT_TOOLS_SCREENSHOT && engine.name() === 'chromium') {
    await page.evaluate(() => document.activeElement?.blur())
    await page.screenshot({ path: process.env.ACCOUNT_TOOLS_SCREENSHOT })
  }

  await page.evaluate(() => {
    const actorId = sessionStorage.getItem('sequo_admin_access_token')
    const controlId = 'owner-create-personnel'
    sessionStorage.setItem(`sequo_admin_control_pending:${actorId}:${controlId}`, JSON.stringify({
      actorId, controlId, actionId: 'create', acknowledged: false,
      values: {
        email: 'approved.personnel@fixture.invalid',
        displayName: 'Fixture Approved Personnel',
        roleCode: 'MERCHANT_STAFF',
        reason: 'Fixture pending action for manual review',
        idempotencyKey: 'fixture-pending-action',
      },
    }))
  })
  await hub.getByRole('button', { name: 'Provisioning', exact: true }).click()
  assert.ok(await cards.count() < ownerTools.length, 'Group selection limits the visible cards')
  const addAccount = cards.filter({ has: page.getByRole('heading', { name: 'Add personnel account', exact: true }) })
  assert.equal(await addAccount.count(), 1)
  await addAccount.getByText('Pending action', { exact: true }).waitFor()
  await addAccount.getByRole('button').first().click()
  const layer = page.locator('.workspace-layer')
  await layer.getByRole('heading', { name: 'Add personnel account', exact: true }).first().waitFor()
  await layer.getByText('Check the record before you retry the previous action.', { exact: true }).waitFor()
  await layer.getByRole('button', { name: 'Back to account tools', exact: true }).click()
  await hub.waitFor()

  await picker.selectOption('account-deletion-requests')
  await layer.getByRole('heading', { name: 'Account deletion requests', exact: true }).first().waitFor()
  assert.ok(fixture.reads.some(({ pathname }) => pathname === '/api/admin/web/account-deletion-requests'))
  await layer.getByRole('button', { name: 'Back to account tools', exact: true }).click()
  const auditReadsBefore = fixture.reads.length
  await hub.getByRole('button', { name: 'View audit log', exact: true }).first().click()
  await layer.getByRole('heading', { name: /(?:account )?activity history|audit log/i }).first().waitFor()
  await layer.getByText('Grant account role', { exact: true }).waitFor()
  assert.ok(fixture.reads.slice(auditReadsBefore).some(({ pathname, params }) => pathname === auditPath &&
    params.accountOnly === 'true' && Number(params.limit) > 6), 'The full audit keeps the account scope and opens the complete history')
  await layer.getByRole('button', { name: 'Back to account tools', exact: true }).click()
  await layer.getByRole('button', { name: 'Back to users', exact: true }).click()
  await page.locator('.users-directory').waitFor()
  await page.waitForFunction(() => {
    const focused = document.activeElement
    return focused?.matches('.page-actions button') && focused.textContent.trim() === 'Account tools'
  })
  assert.deepEqual(fixture.writes, [])
  assert.deepEqual(fixture.errors, [])
}

async function exerciseOperator(page) {
  const fixture = await installFixture(page, 'ADMIN')
  const hub = await openHub(page)
  const picker = hub.locator('.workspace-tool-picker select')
  assert.deepEqual(await toolValues(picker), operatorTools, 'Owner-only account tools stay out of an operator’s picker')
  assert.equal(await hub.locator('.account-tool-card').count(), operatorTools.length)
  assert.equal(await hub.getByRole('heading', { name: 'Add personnel account', exact: true }).count(), 0)
  await verifyRecentActivity(hub, fixture.reads)
  assert.deepEqual(fixture.writes, [])
  assert.deepEqual(fixture.errors, [])
}

async function run(engine) {
  const chrome = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await engine.launch({ headless: true, ...(engine.name() === 'chromium' ? chrome : {}) })
  try {
    const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    owner.setDefaultTimeout(7500)
    await exerciseOwner(owner, engine)
    await owner.close()
    const operator = await browser.newPage({ viewport: { width: 1000, height: 740 } })
    operator.setDefaultTimeout(7500)
    await exerciseOperator(operator)
    await operator.close()
    console.log(`PASS ${engine.name()}: role-gated account cards, preserved tools, recent audit activity, and return focus`)
  } finally { await browser.close() }
}

Promise.allSettled([chromium, webkit].filter(engine => mode === 'both' || engine.name() === mode).map(run)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1 }
})
