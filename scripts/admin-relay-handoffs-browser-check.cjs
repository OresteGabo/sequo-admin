/* Runs the relay handoffs in the built Admin against a same-origin synthetic API. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const now = '2026-03-08T12:00:00Z'
const actor = 'fixture-relay-admin'
const adminToken = 'synthetic-relay-admin'
const outsideToken = 'synthetic-relay-partner'
const otherRelayId = 'relay-outside'
const site = {
  id: 'relay-one', publicReference: 'S00-000-1P4', name: 'Fixture relay', status: 'ACTIVE',
  city: 'Lomé', neighborhood: 'Centre', landmark: null, operatorUserId: null,
  latitude: 6.18, longitude: 1.22, updatedAt: now,
}
const makeParcel = (id, publicReference, options = {}) => ({
  id, publicReference, relayPointId: site.id, relayReference: site.publicReference,
  orderId: 'fixture-order', orderReference: 'C00-000-1TV', category: 'GenericSealedItem',
  status: 'Deposited', createdAt: now, updatedAt: now, depositedAt: now,
  pickedUpAt: null, collectedAt: null, history: [],
  custody: { reviewDue: false, storageFeeEligible: false },
  ...options,
})
const numeric = makeParcel('parcel-numeric', 'P00-000-1ZP')
const qr = makeParcel('parcel-qr', 'P00-000-2WG')
const seller = makeParcel('parcel-merchant', 'P00-000-3D3', {
  status: 'ReturnToSellerReview',
  depositedAt: '2025-11-01T12:00:00Z',
  custody: {
    reviewDue: true, storageFeeEligible: true,
    reviewDueAt: '2025-12-01T12:00:00Z',
    allowedAction: 'RETURN_TO_SELLER_REVIEW',
  },
})
const outside = makeParcel('parcel-other-relay', 'P00-000-4TW', { relayPointId: otherRelayId })
const droppedReturn = {
  id: 'return-exact', publicReference: 'R00-000-173', orderId: 'fixture-order',
  orderReference: 'C00-000-1TV', status: 'AwaitingRelayDropoff',
  relayPointId: null, droppedAt: null, requestedAt: now, updatedAt: now,
  requestedRefundCfa: 2500, reason: 'Wrong size',
}
const otherReturn = {
  ...droppedReturn, id: 'return-other-relay', publicReference: 'R00-000-245',
  relayPointId: otherRelayId, status: 'DroppedAtRelay', droppedAt: now,
}
const parcels = [numeric, qr, seller, outside]
const returns = [droppedReturn, otherReturn]
const codes = { numeric: '825197', qr: 'synthetic-qr-credential', pin: '807125' }
const failures = [], calls = []
const eventBodies = new Map()
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
let loseSellerAcknowledgement = true
let sellerReadbackUnavailable = false
let retryReceiptBody

function json(response, value, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(value))
}

async function reply(request, response, url) {
  const { pathname, searchParams } = url
  const method = request.method
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const rawBody = Buffer.concat(chunks).toString('utf8')
  const body = rawBody ? JSON.parse(rawBody) : undefined
  const bearer = request.headers.authorization
  calls.push({ pathname, search: searchParams.toString(), method, body, bearer })

  if (pathname === '/api/admin-auth/development-access') return json(response, { enabled: false })
  if (pathname === '/api/auth/me') {
    if (bearer === `Bearer ${outsideToken}`) return json(response, {
      id: 'fixture-relay-partner', active: true, status: 'ACTIVE', roles: ['RELAY_PARTNER'], provider: 'EMAIL',
    })
    if (bearer !== `Bearer ${adminToken}`) return json(response, {}, 401)
    return json(response, { id: actor, email: 'admin@fixture.invalid', active: true, status: 'ACTIVE', roles: ['ADMIN'], provider: 'EMAIL' })
  }
  assert.equal(bearer, `Bearer ${adminToken}`, `The signed-in Admin bearer must be used for ${pathname}`)

  if (pathname === '/api/admin/web/overview') return json(response, { totals: {} })
  if (pathname === '/api/admin/monitoring/operations') return json(response, {})
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json(response, { RIDER: 0, VENDOR: 0, HUB: 0 })
  if (pathname === '/api/admin/web/relay') return json(response, { parcels: [], storageFeeAssessmentCount: 0 })
  if (pathname === '/api/admin/web/relay-sites') return json(response, [site])
  if (pathname === `/api/admin/web/relay-sites/${site.id}`) return json(response, { site, history: [] })
  if (pathname === `/api/admin/web/relay-sites/${site.id}/setup`) return json(response, { site, slots: [], history: [] })
  if (pathname === '/api/relay/parcels/sites') return json(response, [{ id: site.id, name: site.name, canReturnToSeller: true }])

  if (pathname === '/api/relay/parcels' || pathname === '/api/relay/parcels/overdue') {
    assert.equal(searchParams.get('relayPointId'), site.id)
    return json(response, parcels.filter(parcel => parcel.relayPointId === site.id))
  }
  if (pathname === '/api/references/resolve' && method === 'POST') {
    const records = ({ RETURN: returns, PARCEL: parcels, RELAY: [site] })[body.kind] ?? []
    const record = records.find(item => body.legacyId ? item.id === body.reference : item.publicReference === body.reference)
    return record ? json(response, { id: record.id, kind: body.kind, publicReference: record.publicReference }) : json(response, {}, 404)
  }
  if (pathname === '/api/returns/relay') {
    assert.equal(searchParams.get('relayPointId'), site.id)
    return json(response, returns.filter(item => item.relayPointId === site.id))
  }

  const returnRoute = /^\/api\/returns\/([^/]+)(?:\/([^/]+))?$/.exec(pathname)
  if (returnRoute) {
    const record = returns.find(item => item.id === returnRoute[1])
    if (!record) return json(response, {}, 404)
    if (method === 'GET') return json(response, record)
    assert.equal(returnRoute[2], 'relay-dropoff')
    assert.equal(method, 'POST')
    assert.equal(record.id, droppedReturn.id)
    assert.equal(body.relayPointId, site.id)
    assert.equal(body.operatorId, undefined)
    assert.ok(body.idempotencyKey)
    if (body.rawReturnPin !== codes.pin) return json(response, { code: 'invalid_return_pin' }, 400)
    if (!retryReceiptBody) {
      retryReceiptBody = JSON.stringify(body)
      return json(response, {}, 503)
    }
    assert.equal(JSON.stringify(body), retryReceiptBody, 'Retry must preserve the exact receipt and idempotency key')
    record.status = 'DroppedAtRelay'
    record.relayPointId = site.id
    record.droppedAt = now
    record.history = [{ type: 'RELAY_DROPOFF', actorUserId: actor, createdAt: now, idempotencyKey: body.idempotencyKey }]
    return json(response, record)
  }

  const parcelRoute = /^\/api\/relay\/parcels\/([^/]+)(?:\/([^/]+))?$/.exec(pathname)
  if (parcelRoute) {
    const parcel = parcels.find(item => item.id === parcelRoute[1])
    const action = parcelRoute[2]
    if (!parcel) return json(response, {}, 404)
    if (method === 'GET') {
      assert.equal(searchParams.get('relayPointId'), site.id, 'Exact parcel reads retain relay scope')
      if (parcel.id === seller.id && sellerReadbackUnavailable) return json(response, {}, 503)
      return json(response, parcel)
    }
    assert.equal(method, 'POST')
    assert.notEqual(parcel.id, outside.id)
    if (action === 'pickup-credential') {
      assert.equal(parcel.id, numeric.id)
      assert.ok(!body || Object.keys(body).length === 0, 'Managed issuance sends no raw code')
      return json(response, { id: 'fixture-managed-credential', expiresAt: '2026-03-09T12:00:00Z' })
    }
    assert.ok(body.idempotencyKey && body.eventId)
    assert.equal(body.actorUserId, undefined)
    const previousBody = eventBodies.get(parcel.id)
    if (previousBody) {
      assert.equal(JSON.stringify(body), previousBody, 'Retry must preserve exact body and event/idempotency IDs')
      sellerReadbackUnavailable = false
    } else {
      eventBodies.set(parcel.id, JSON.stringify(body))
      if (action === 'release') {
        assert.equal(body.relayPointId, site.id)
        assert.equal(body.identityDocumentMatched, true)
        const isQr = parcel.id === qr.id
        assert.equal(body.rawNumericCode ?? null, isQr ? null : codes.numeric)
        assert.equal(body.rawQrNonce ?? null, isQr ? codes.qr : null)
        parcel.status = 'PickedUp'
        parcel.pickedUpAt = now
      } else {
        assert.equal(parcel.id, seller.id)
        assert.equal(action, 'return-to-seller')
        assert.equal(body.metadata, 'Returned to the merchant in person.')
        parcel.status = 'ReturnedToSeller'
        parcel.collectedAt = now
      }
      parcel.history.push({
        id: body.eventId, type: action === 'release' ? 'RelayRelease' : 'ReturnDropoff',
        actorUserId: actor, actorReference: 'A00-000-1ZF', createdAt: now,
      })
    }
    if (parcel.id === seller.id && loseSellerAcknowledgement) {
      loseSellerAcknowledgement = false
      sellerReadbackUnavailable = true
      return json(response, {}, 503)
    }
    return json(response, { parcel, pickupCode: null, eventId: body.eventId })
  }
  return json(response, {}, 404)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (url.pathname.startsWith('/api/')) {
    void reply(request, response, url).catch(error => {
      failures.push(error.message)
      if (!response.headersSent) json(response, {}, 500)
      else response.end()
    })
    return
  }
  const file = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404).end()
    return
  }
  response.setHeader('Content-Type', mime[path.extname(file)] || 'text/html')
  response.end(fs.readFileSync(file))
})

const visible = (page, selector) => page.waitForSelector(selector, { visible: true })
async function button(page, name, scope = 'body', enable = true) {
  const match = await page.waitForFunction((wanted, root, requireEnabled) =>
    [...document.querySelectorAll(`${root} button`)].find(node =>
      (node.getAttribute('aria-label')?.trim() === wanted || node.textContent.trim() === wanted) &&
      node.getClientRects().length > 0 && (!requireEnabled || !node.disabled)), {}, name, scope, enable)
  return match.asElement()
}
async function click(page, name, scope) {
  const target = await button(page, name, scope)
  await target.click()
}
async function input(page, selector, text) {
  const field = await visible(page, selector)
  await field.type(text)
}
async function textIn(page, selector, text) {
  await page.waitForFunction((css, expected) =>
    document.querySelector(css)?.textContent.includes(expected), {}, selector, text)
}

async function openPage(browser, origin, token) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1100 })
  page.setDefaultTimeout(7500)
  page.on('pageerror', failure => failures.push(failure.message))
  await page.setRequestInterception(true)
  page.on('request', request => void (new URL(request.url()).origin === origin ? request.continue() : request.abort()))
  await page.evaluateOnNewDocument(value => sessionStorage.setItem('sequo_admin_access_token', value), token)
  await page.goto(origin)
  return page
}

const operations = () => calls.filter(({ pathname, method }) => method === 'POST' && /\/(release|pickup-credential|relay-dropoff|return-to-seller)$/.test(pathname))
const actionCount = (suffix, id) => operations().filter(call => call.pathname.endsWith(`/${id}/${suffix}`)).length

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
    const page = await openPage(browser, origin, adminToken)
    const openTabs = (await browser.pages()).length
    await page.locator('.nav-button[href="/relay"]').click()
    await click(page, 'Open Fixture relay', '.relay-administration')
    await click(page, 'Pickups and returns', '.relay-tabs')
    await click(page, 'Customer pickup', '.relay-administration')
    const parcelPanel = '.relay-parcel-handoff'
    const returnsPanel = '.relay-customer-returns'
    await visible(page, parcelPanel)
    assert.doesNotMatch(await page.$eval(parcelPanel, node => node.textContent), /P00-000-4TW/)

    await click(page, `Open parcel ${numeric.publicReference}`, parcelPanel)
    await click(page, 'Prepare pickup code', parcelPanel)
    await textIn(page, parcelPanel, 'The code is available in the customer app.')
    assert.equal(actionCount('pickup-credential', numeric.id), 1)
    await input(page, `${parcelPanel} input[name="pickupCode"]`, codes.numeric)
    const pickup = await button(page, 'Confirm customer pickup', parcelPanel, false)
    assert.equal(await pickup.evaluate(node => node.disabled), true)
    assert.equal(actionCount('release', numeric.id), 0)
    await page.click(`${parcelPanel} input[name="identityMatched"]`)
    await click(page, 'Confirm customer pickup', parcelPanel)
    await textIn(page, parcelPanel, 'Customer pickup recorded.')
    assert.equal(actionCount('release', numeric.id), 1)

    await click(page, `Open parcel ${qr.publicReference}`, parcelPanel)
    await (await visible(page, `${parcelPanel} input[type="radio"][value="qr"]`)).click()
    await input(page, `${parcelPanel} input[name="qrProof"]`, codes.qr)
    assert.equal(await (await button(page, 'Confirm customer pickup', parcelPanel, false)).evaluate(node => node.disabled), true)
    assert.equal(actionCount('release', qr.id), 0)
    await page.click(`${parcelPanel} input[name="identityMatched"]`)
    const qrField = await visible(page, `${parcelPanel} input[name="qrProof"]`)
    await page.$eval(`${parcelPanel} form`, form => {
      form.addEventListener('submit', () => { form.dataset.fixtureSubmitted = 'true' })
    })
    await qrField.press('Enter')
    assert.equal(await page.$eval(`${parcelPanel} form`, form => form.dataset.fixtureSubmitted), undefined,
      'The Enter suffix on scanner input cannot confirm a physical handoff')
    await click(page, 'Confirm customer pickup', parcelPanel)
    await textIn(page, parcelPanel, 'Customer pickup recorded.')
    assert.equal(actionCount('release', qr.id), 1)

    await click(page, 'Receive customer return', '.relay-administration')
    await visible(page, returnsPanel)
    const returnReferenceInput = `${returnsPanel} #relay-return-reference`
    await input(page, returnReferenceInput, otherReturn.publicReference)
    await click(page, 'Find return', returnsPanel)
    await textIn(page, returnsPanel, 'This return belongs to another relay point.')
    assert.equal(await page.$(`${returnsPanel} input[name="returnPin"]`), null)
    await page.$eval(returnReferenceInput, node => {
      node.value = ''
      node.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await input(page, returnReferenceInput, droppedReturn.publicReference)
    await click(page, 'Find return', returnsPanel)
    const pinInput = `${returnsPanel} input[name="returnPin"]`
    const receiptProof = `${returnsPanel} input[name="physicalReceipt"]`
    await input(page, pinInput, '000000')
    assert.equal(await (await button(page, 'Record return receipt', returnsPanel, false)).evaluate(node => node.disabled), true)
    assert.equal(actionCount('relay-dropoff', droppedReturn.id), 0)
    await page.click(receiptProof)
    await click(page, 'Record return receipt', returnsPanel)
    await textIn(page, returnsPanel, 'The return PIN is incorrect.')
    assert.equal(await page.$eval(pinInput, node => node.value), '')
    assert.equal(await page.$eval(receiptProof, node => node.checked), false)
    await input(page, pinInput, codes.pin)
    await page.click(receiptProof)
    await click(page, 'Record return receipt', returnsPanel)
    await click(page, 'Retry receipt', returnsPanel)
    await textIn(page, returnsPanel, 'Return received at this relay point.')
    assert.equal(actionCount('relay-dropoff', droppedReturn.id), 3)
    assert.equal(droppedReturn.history.length, 1)

    await click(page, 'Return to merchant', '.relay-administration')
    await click(page, `Open parcel ${seller.publicReference}`, parcelPanel)
    await input(page, `${parcelPanel} textarea[name="returnNote"]`, 'Returned to the merchant in person.')
    assert.equal(await (await button(page, 'Confirm return to merchant', parcelPanel, false)).evaluate(node => node.disabled), true)
    await page.click(`${parcelPanel} input[name="returnConfirmed"]`)
    await click(page, 'Confirm return to merchant', parcelPanel)
    await click(page, 'Retry same action', parcelPanel)
    await textIn(page, parcelPanel, 'Return to the merchant recorded.')
    assert.equal(actionCount('return-to-seller', seller.id), 2)
    assert.equal(seller.history.length, 1)
    const hasStoredProof = await page.evaluate(proofs => [localStorage, sessionStorage].some(storage =>
      Object.values(storage).some(value => proofs.some(proof => value.includes(proof)))), Object.values(codes))
    assert.equal(hasStoredProof, false, 'Pickup codes, QR text and PINs stay out of browser storage')
    await click(page, 'Français')
    await textIn(page, parcelPanel, 'Retour au commerçant enregistré.')
    await click(page, 'Recevoir un retour client', '#relay-panel-handoffs')
    await textIn(page, returnsPanel, 'Retours reçus à ce point relais')
    await click(page, '‹ Points relais', '.relay-site-picker')
    await visible(page, '.relay-footer a')
    assert.match(await page.$eval('.relay-footer a', link => link.pathname), /\/relay-operator\.html$/)
    assert.equal(new URL(page.url()).origin, origin)
    assert.equal((await browser.pages()).length, openTabs, 'Handoff actions stay in the Admin tab')
    assert.ok(operations().every(call => call.bearer === `Bearer ${adminToken}`))
    const relayReads = () => calls.filter(call => /^\/api\/(?:relay\/parcels|returns\/relay)/.test(call.pathname)).length
    const before = relayReads()
    const denied = await openPage(browser, origin, outsideToken)
    await textIn(denied, 'body', 'Ce compte n’est pas autorisé à utiliser SEQUO Admin.')
    assert.equal(await denied.$('.relay-administration'), null)
    assert.equal(relayReads(), before)
    await denied.close()
    assert.deepEqual(failures, [])
    console.log('Verified site-scoped Admin pickup, QR, return receipt and seller return, same-session bearer, proof gates, stable retry, live French switch, credential privacy and role denial.')
  } finally {
    await browser?.close()
    server.close()
  }
}

run().catch(error => {
  console.error(error)
  if (failures.length) console.error(failures.join('\n'))
  process.exitCode = 1
})
