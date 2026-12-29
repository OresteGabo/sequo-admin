/*
 * Run from the Admin root after a same-origin LOCAL_FIXTURE build.
 * ADMIN_FIXTURE_DIST=/path/to/dist NODE_PATH=/path/to/browser-tools/node_modules node scripts/return-operations-browser-check.cjs
 */
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer-core')
const { encodeReference } = require('../src/humanReference.ts')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const now = new Date().toISOString()
const makeReturn = (id, status, sequence) => {
  const numericReference = String(sequence).padStart(6, '0')
  return {
    id,
    publicReference: encodeReference('RETURN', numericReference),
    orderId: 'order-' + id,
    orderReference: encodeReference('ORDER', numericReference),
    customerId: 'customer-fixture',
    customerReference: encodeReference('USER', numericReference),
    status,
    reason: 'Wrong size fixture',
    requestedAt: new Date(Date.parse(now) - sequence * 60_000).toISOString(),
    requestedRefundCfa: 3000,
    relayPointId: 'relay-fixture',
    relayReference: encodeReference('RELAY', '000001'),
    droppedAt: status === 'DroppedAtRelay' ? now : null,
    receivedBySequoAt: status === 'ReceivedBySequo' ? now : null,
    receivingOperatorId: status === 'ReceivedBySequo' ? 'legacy-operator' : null,
    conditionAssessment: status === 'ReceivedBySequo' ? 'Legacy receipt; inspection pending' : null,
    responsibility: null,
    refundAmountCfa: null,
    updatedAt: now,
    refundInstructionState: 'NOT_INSTRUCTED',
    refundDeadlineState: 'UNCONFIGURED',
    history: [],
  }
}
const parcel = makeReturn('return-fixture', 'DroppedAtRelay', 1)
const legacyReceipt = makeReturn('return-legacy', 'ReceivedBySequo', 2)
const legacyRequested = { ...makeReturn('legacy-requested-key', 'Requested', 3), refundInstructionState: 'LEGACY_REVIEW_REQUIRED' }
const legacyInspected = {
  ...makeReturn('legacy-received-key', 'ReceivedBySequo', 4),
  refundInstructionState: 'LEGACY_REVIEW_REQUIRED',
  inspectionDecision: 'ACCEPTED',
  conditionAssessment: 'Accepted fixture inspection',
  responsibility: 'Merchant',
}
const otherReturns = Array.from({ length: 9 }, (_, index) => makeReturn('queued-return-' + index, 'Requested', index + 10))
const oldest = otherReturns.at(-1)
oldest.requestedAt = new Date(Date.parse(now) - 8 * 86_400_000).toISOString()
oldest.relayPointId = 'second-relay-fixture'
oldest.relayReference = encodeReference('RELAY', '000002')
const returns = [parcel, legacyReceipt, legacyRequested, legacyInspected, ...otherReturns]
const bodies = { collection: [], receipt: [], refund: [] }
const keys = new Map()
let expired = false
let challengeCollection = true
let failReceiptReadback = false
let failRefundResponse = true
let refundInstructions = 0
let returnReads = 0

function addHistory(record, action, metadata) {
  record.history.push({ action, metadata, createdAt: now, actorUserId: 'admin-fixture' })
}
function json(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
}
async function respond(req, res) {
  const url = new URL(req.url, 'http://fixture.invalid')
  if (!url.pathname.startsWith('/api/')) {
    const asset = /^\/(assets|brand)\//.test(url.pathname) ? url.pathname.slice(1) : 'index.html'
    const file = path.resolve(dist, asset)
    const mimeTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html' }
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end()
    return res.writeHead(200, { 'Content-Type': mimeTypes[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file))
  }
  if (expired) return json(res, {}, 401)
  const { pathname, searchParams } = url
  if (pathname === '/api/admin-auth/development-access') return json(res, { enabled: false })
  if (pathname === '/api/auth/me') {
    const roles = [req.headers.authorization?.includes('nonadmin') ? 'CUSTOMER' : 'ADMIN']
    return json(res, { id: 'admin-fixture', email: 'fixture@example.invalid', active: true, roles, provider: 'EMAIL' })
  }
  if (pathname === '/api/auth/refresh') {
    return json(res, { accessToken: 'refreshed-admin-fixture', refreshToken: 'refreshed-refresh-fixture' })
  }
  let raw = ''
  for await (const part of req) raw += part
  const body = raw ? JSON.parse(raw) : undefined
  if (pathname === '/api/references/resolve' && req.method === 'POST') {
    const record = returns.find(item => (body.legacyId ? item.id : item.publicReference) === body.reference)
    return record && body.kind === 'RETURN'
      ? json(res, { kind: 'RETURN', id: record.id, publicReference: record.publicReference })
      : json(res, {}, 404)
  }
  if (pathname === '/api/admin/web/overview') return json(res, { totals: { orders: 0 } })
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json(res, { HUB: 0, RIDER: 0, VENDOR: 0 })
  if (pathname === '/api/admin/monitoring/operations') {
    return json(res, { returnBottlenecks: { returnsAwaitingInspection: 1 } })
  }
  if (!pathname.startsWith('/api/returns')) {
    return json(res, {}, req.method === 'GET' ? 404 : 405)
  }
  assert.ok(req.headers.authorization?.startsWith('Bearer '))
  if (pathname === '/api/returns') {
    assert.equal(req.method, 'GET')
    returnReads++
    const status = searchParams.get('status')
    return json(res, returns.filter(item => !status || item.status === status))
  }
  const [id, action] = pathname.slice('/api/returns/'.length).split('/')
  const record = returns.find(item => item.id === id)
  assert.ok(record, 'Unexpected return reference: ' + id)
  if (req.method === 'GET') {
    returnReads++
    if (failReceiptReadback) {
      failReceiptReadback = false
      return json(res, { message: 'Fixture readback temporarily unavailable' }, 503)
    }
    return json(res, record)
  }
  assert.equal(req.method, 'POST')
  assert.ok(body.idempotencyKey)
  for (const field of ['receivedAt', 'collectedAt', 'actorUserId', 'requestedAt']) {
    assert.equal(body[field], undefined)
  }
  if (action === 'collection') {
    bodies.collection.push(body)
    if (challengeCollection) {
      challengeCollection = false
      return json(res, {}, 401)
    }
  }
  if (action === 'physical-receipt') bodies.receipt.push(body)
  if (action === 'refund') bodies.refund.push(body)
  if (keys.has(body.idempotencyKey)) {
    assert.deepEqual(keys.get(body.idempotencyKey), body)
    return json(res, record)
  }
  keys.set(body.idempotencyKey, body)
  if (action === 'collection') {
    assert.equal(record.status, 'DroppedAtRelay')
    assert.equal(body.metadata, 'Collected fixture parcel')
    Object.assign(record, { status: 'CollectedBySequo', collectedBySequoAt: now, collectingOperatorId: 'admin-fixture' })
    addHistory(record, 'SEQUO_COLLECTION', body.metadata)
  } else if (action === 'physical-receipt') {
    assert.equal(record.status, 'CollectedBySequo')
    assert.equal(body.responsibility, 'Sequo')
    Object.assign(record, {
      status: 'ReceivedBySequo',
      receivedBySequoAt: now,
      receivingOperatorId: 'admin-fixture',
      receiptResponsibility: body.responsibility,
      receiptConditionAssessment: body.conditionAssessment,
    })
    addHistory(record, 'PHYSICAL_RECEIPT', body.conditionAssessment)
    failReceiptReadback = true
  } else if (action === 'inspection') {
    assert.equal(record.status, 'ReceivedBySequo')
    assert.ok(body.conditionAssessment)
    Object.assign(record, {
      inspectionDecision: body.decision,
      inspectedAt: now,
      inspectingOperatorId: 'admin-fixture',
      conditionAssessment: body.conditionAssessment,
      responsibility: body.responsibility,
    })
    if (body.decision === 'REJECTED') record.status = 'Rejected'
    addHistory(record, 'CONDITION_INSPECTION', body.conditionAssessment)
  } else if (action === 'refund') {
    assert.equal(record.inspectionDecision, 'ACCEPTED')
    assert.equal(body.amountCfa, 2500)
    assert.equal(body.reason, undefined)
    Object.assign(record, {
      status: 'RefundPending',
      refundAmountCfa: body.amountCfa,
      refundInstructionState: 'REQUESTED',
      refundInstruction: {
        id: 'refund-instruction-fixture',
        amountCfa: body.amountCfa,
        currency: 'XOF',
        requestedAt: now,
        requestedByUserId: 'admin-fixture',
        status: 'REQUESTED',
        paymentStatus: 'NOT_SUBMITTED',
      },
    })
    refundInstructions++
    addHistory(record, 'REFUND_INSTRUCTION', 'Instruction saved; provider not submitted')
    if (failRefundResponse) {
      failRefundResponse = false
      return json(res, { message: 'Fixture response lost after save' }, 503)
    }
  } else assert.fail('Unexpected return action ' + action)
  return json(res, record)
}

const errors = []
const server = http.createServer((req, res) => void respond(req, res).catch(error => {
  errors.push(error.message)
  if (!res.headersSent) json(res, {}, 500)
  else res.end()
}))

async function fixturePage(browser, origin, tokens) {
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.setViewport({ width: 1440, height: 880 })
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', request => void (new URL(request.url()).origin === origin ? request.continue() : request.abort()))
  await page.evaluateOnNewDocument(session => {
    localStorage.setItem('sequo_admin_language', 'en')
    if (session?.access) sessionStorage.setItem('sequo_admin_access_token', session.access)
    if (session?.refresh) sessionStorage.setItem('sequo_admin_refresh_token', session.refresh)
  }, tokens ?? null)
  return page
}

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    const page = await fixturePage(browser, origin, { access: 'admin-fixture', refresh: 'refresh-fixture' })
    let cancelNext = false
    const confirmations = []
    page.on('dialog', async dialog => {
      confirmations.push(dialog.message())
      if (cancelNext) {
        cancelNext = false
        await dialog.dismiss()
      } else await dialog.accept()
    })
    const withinReturns = selector => '.return-operations ' + selector
    const includes = (copy, selector = '.return-operations') => page.waitForFunction(
      (element, expected) => document.querySelector(element)?.innerText.includes(expected), {}, selector, copy,
    )
    const button = async (label, type) => {
      const match = await page.waitForFunction(
        (text, buttonType) => [...document.querySelectorAll('.return-operations button')]
          .find(node => node.textContent.trim() === text && node.getClientRects().length && (!buttonType || node.type === buttonType)),
        {}, label, type,
      )
      return match.asElement()
    }
    const click = async (label, type) => (await button(label, type)).click()
    const disabled = async (label, type) => (await button(label, type)).evaluate(node => node.disabled)
    const field = async (label, value) => {
      const handle = await page.waitForFunction(text =>
        [...document.querySelectorAll('.return-operations label')].find(node => node.textContent.trim().startsWith(text))?.querySelector('input,textarea,select'),
      {}, label)
      const input = handle.asElement()
      if (await input.evaluate(node => node.tagName === 'SELECT')) await input.select(value)
      else {
        await input.evaluate(node => {
          node.value = ''
          node.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await input.type(value)
      }
    }
    const goToReturns = () => page.goto(origin + '/returns')
    const caseHeading = () => withinReturns('.return-card h3')
    const open = async record => {
      if (await page.$(caseHeading())) await click('Back to return queue')
      await click(record.publicReference)
      await includes(record.publicReference, caseHeading())
    }
    const modalTitle = copy => includes(copy, caseHeading())
    const hasAction = label => page.evaluate(text => [...document.querySelectorAll('.return-next-action button')]
      .some(node => node.textContent.trim() === text), label)

    const queueTable = withinReturns('.return-queue-table')
    const queueRows = queueTable + ' tbody tr'
    const tab = async label => {
      const match = await page.waitForFunction(text => [...document.querySelectorAll('.return-queue-tabs button')]
        .find(node => node.textContent.trim().startsWith(text)), {}, label)
      return match.asElement()
    }
    const search = withinReturns('input[aria-label="Search returns by reference"]')
    const enterSearch = async value => {
      await page.$eval(search, (input, query) => {
        input.value = query
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, value)
    }
    const clearSearch = () => enterSearch('')
    const exportCsv = () => page.evaluate(async () => {
      const createUrl = URL.createObjectURL
      const download = HTMLAnchorElement.prototype.click
      let csv
      let filename
      URL.createObjectURL = blob => {
        csv = blob
        return createUrl.call(URL, blob)
      }
      HTMLAnchorElement.prototype.click = function () { filename = this.download }
      try {
        [...document.querySelectorAll('.page-actions button')]
          .find(node => node.textContent.trim() === 'Export CSV').click()
        return { filename, csv: await csv.text() }
      } finally {
        URL.createObjectURL = createUrl
        HTMLAnchorElement.prototype.click = download
      }
    })

    await goToReturns()
    await includes(parcel.publicReference, queueTable)
    if (process.env.RETURN_QUEUE_SCREENSHOT) {
      await page.screenshot({ path: process.env.RETURN_QUEUE_SCREENSHOT, fullPage: true })
    }
    const fullExport = await exportCsv()
    assert.match(fullExport.filename, /^sequo-returns-.*\.csv$/)
    assert.equal(fullExport.csv.split('\r\n').length, returns.length + 1)
    assert.ok(fullExport.csv.includes(parcel.publicReference))
    assert.ok(fullExport.csv.includes(parcel.orderReference))
    for (const privateValue of [parcel.id, parcel.orderId, parcel.customerId, parcel.reason]) {
      assert.equal(fullExport.csv.includes(privateValue), false)
    }
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 10)
    await click('Next')
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 3)
    await click('Previous')
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 10)

    const inspectionTab = await tab('Awaiting inspection')
    await inspectionTab.click()
    assert.equal(await inspectionTab.evaluate(node => node.getAttribute('aria-pressed')), 'true')
    await includes(legacyReceipt.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 1)
    assert.equal(await page.$eval(queueTable, (node, reference) => node.innerText.includes(reference), legacyInspected.publicReference), false)

    await (await tab('Requested')).click()
    await includes(legacyRequested.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 10)

    await page.select(withinReturns('select[aria-label="More stages"]'), 'AwaitingRelayDropoff')
    await page.waitForFunction(selector => !document.querySelector(selector), {}, queueRows)
    await (await tab('All returns')).click()

    await enterSearch(parcel.orderReference.toLowerCase())
    await includes(parcel.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 1)
    const filteredExport = await exportCsv()
    assert.equal(filteredExport.csv.split('\r\n').length, 2)
    assert.equal(filteredExport.csv.includes(legacyReceipt.publicReference), false)
    await enterSearch(legacyReceipt.customerReference)
    await includes(legacyReceipt.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 1)
    await clearSearch()

    await page.select(withinReturns('.return-filters label:first-child select'), oldest.relayReference)
    await includes(oldest.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 1)
    await page.select(withinReturns('.return-filters label:nth-child(2) select'), '7')
    await includes('No returns in this queue.')
    await click('Clear filters')
    await includes(parcel.publicReference, queueTable)
    assert.equal(await page.$$eval(queueRows, rows => rows.length), 10)

    await page.setViewport({ width: 390, height: 844 })
    assert.deepEqual(await page.$eval(withinReturns('.return-table-wrap'), wrapper => ({
      tableScrolls: wrapper.scrollWidth > wrapper.clientWidth,
      fitsViewport: wrapper.getBoundingClientRect().right <= window.innerWidth,
    })), { tableScrolls: true, fitsViewport: true })
    await page.setViewport({ width: 1440, height: 880 })

    const lookup = await page.waitForFunction(() => [...document.querySelectorAll('.return-operations summary')]
      .find(node => node.textContent.trim() === 'Find by reference'))
    await lookup.asElement().click()
    await page.type(withinReturns('input[placeholder="XXX-XXX-XXX"]'), legacyRequested.publicReference)
    await page.waitForFunction(() => [...document.querySelectorAll('.return-operations button')]
      .some(node => node.textContent.trim() === 'Load return' && !node.disabled))
    await click('Load return', 'submit')
    await modalTitle(legacyRequested.publicReference)
    await click('Back to return queue')

    await enterSearch(parcel.publicReference)
    await includes(parcel.publicReference, queueTable)
    await click('Record collection')
    await modalTitle(parcel.publicReference)
    assert.equal(await hasAction('Confirm physical receipt'), false)
    assert.equal(await hasAction('Record refund instruction'), false)
    assert.equal(await hasAction('Close action'), true)
    await field('Collection receipt note', 'Collected fixture parcel')
    cancelNext = true
    await click('Record SEQUO collection', 'submit')
    await page.waitForFunction(() => !document.querySelector('.return-operations button[type=submit]')?.disabled)
    assert.equal(bodies.collection.length, 0)
    assert.ok(confirmations.at(-1).includes(parcel.publicReference))
    await click('Record SEQUO collection', 'submit')
    await modalTitle('Collected by Sequo')
    assert.equal(bodies.collection.length, 2)
    assert.deepEqual(bodies.collection[0], bodies.collection[1])

    await click('Confirm physical receipt', 'button')
    await field('Physical receipt note', 'Received; inspection pending')
    await field('Responsibility', 'Sequo')
    await click('Confirm physical receipt', 'submit')
    await includes('Action received. Its result could not be verified.', withinReturns('[role=alert]'))
    assert.equal(await page.$(withinReturns('textarea')), null)
    await click('Retry saved action')
    await modalTitle('Received by Sequo')
    assert.deepEqual(bodies.receipt[0], bodies.receipt[1])
    assert.equal(await hasAction('Record refund instruction'), false)

    await click('Record condition inspection')
    await field('Condition inspection decision', 'ACCEPTED')
    await field('Condition inspection assessment', 'Sealed product verified at fixture inspection')
    await field('Inspected responsibility', 'Merchant')
    await click('Record condition decision', 'submit')
    await includes('Sealed product verified at fixture inspection', withinReturns('.return-timeline'))
    await includes('Accepted', withinReturns('.return-timeline'))

    await click('Back to return queue')
    await clearSearch()
    await open(legacyReceipt)
    await click('Record condition inspection')
    assert.equal(await page.$$eval(withinReturns('textarea'), nodes => nodes.length === 1 && nodes[0].value === ''), true)
    await open(parcel)
    await click('Record refund instruction', 'button')
    await field('Refund instruction amount (CFA)', '2500')
    cancelNext = true
    await click('Record refund instruction', 'submit')
    assert.equal(bodies.refund.length, 0)
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sequo_return_pending:admin-fixture')), null)
    assert.match(confirmations.at(-1), /2,500 CFA/)
    assert.match(confirmations.at(-1), /no provider transfer/)
    await click('Record refund instruction', 'submit')
    await includes('Action was not confirmed.', withinReturns('[role=alert]'))
    const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sequo_return_pending:admin-fixture')))
    assert.equal(stored.body.amountCfa, 2500)
    await page.reload()
    await modalTitle('Refund pending')
    assert.equal(refundInstructions, 1)
    assert.equal(bodies.refund.length, 1)
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sequo_return_pending:admin-fixture')), null)
    await page.click(withinReturns('.return-history summary'))
    await includes('Not sent', withinReturns('.return-history'))
    await includes('No deadline recorded', withinReturns('.return-history'))
    assert.equal(await hasAction('Record refund instruction'), false)

    await open(legacyReceipt)
    await click('Record condition inspection')
    await field('Condition inspection decision', 'REJECTED')
    await field('Condition inspection assessment', 'Damaged fixture packaging')
    await field('Inspected responsibility', 'Courier')
    await click('Record condition decision', 'submit')
    await modalTitle('Declined')
    assert.equal(await hasAction('Record refund instruction'), false)
    assert.equal(legacyReceipt.collectedBySequoAt, undefined)

    for (const record of [legacyRequested, legacyInspected]) {
      await open(record)
      await page.click(withinReturns('.return-history summary'))
      await includes('An operator must review the legacy refund before any further instruction.', withinReturns('.return-history'))
      assert.equal(await hasAction('Record refund instruction'), false)
    }
    await page.evaluate(returnId => {
      sessionStorage.setItem('sequo_return_pending:admin-fixture', JSON.stringify({
        returnId,
        action: 'refund',
        body: { amountCfa: 2500, idempotencyKey: 'legacy-frozen-intent-key' },
        acknowledged: true,
      }))
    }, legacyInspected.id)
    await page.reload()
    await modalTitle(legacyInspected.publicReference)
    const legacyIntent = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sequo_return_pending:admin-fixture')))
    assert.equal(legacyIntent.body.idempotencyKey, 'legacy-frozen-intent-key')
    assert.equal(legacyIntent.body.amountCfa, 2500)
    assert.equal(refundInstructions, 1)
    assert.equal(bodies.refund.length, 1)
    await click('Edit after refreshing')
    assert.equal(await hasAction('Record refund instruction'), false)

    expired = true
    await click('Refresh case')
    await page.waitForFunction(() => !document.querySelector('.return-operations'))
    assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('sequo_return_pending:'))), false)
    expired = false
    for (const access of ['nonadmin-fixture', null]) {
      const another = await fixturePage(browser, origin, access ? { access } : null)
      const before = returnReads
      await another.goto(origin + '/returns')
      await another.waitForFunction(signedIn => document.body.innerText.includes(signedIn ? 'not allowed' : 'SEQUO'), {}, Boolean(access))
      assert.equal(await another.$('.return-operations'), null)
      assert.equal(returnReads, before)
      await another.close()
    }
    assert.deepEqual(errors, [])
    console.log('PASS: return queue stages, reference search and lookup, paging, filtered CSV with public references, contextual actions, collection and receipt retry, accepted and declined inspection, cleared notes between cases, one refund instruction recovered after reload, provider status and deadline, legacy refund gating, canceled confirmations, and fail-closed sessions.')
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
