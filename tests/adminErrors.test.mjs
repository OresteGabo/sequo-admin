import assert from 'node:assert/strict'
import test from 'node:test'
import { AdminDisplayError, displayAdminError, readAdminJson } from '../src/adminErrors.ts'

import { setAdminLanguage } from '../src/adminLocale.ts'
import { orderStatusMessage } from '../src/orderStatusCopy.ts'

const requestId = 'ccef63d2-8d35-4ae3-aa0f-24b5694e6a14'
const fallback = 'Could not load orders. Try again.'
const internalMessage = 'SQL error under /private/app/internal.kt'
const safariTrace = 'FAIL Second Safari Admin tab update did not arrive: {"ready":"complete","stage":"Lockers","socket":{"events":0}}'

test('only approved local validation and stable business codes become UI messages', async () => {
  assert.equal(displayAdminError(new Error(internalMessage), fallback), fallback)
  assert.equal(displayAdminError(new AdminDisplayError('Choose an order first.'), fallback), 'Choose an order first.')
  await assert.rejects(readAdminJson(Response.json({
    message: internalMessage, reason: internalMessage, code: 'access_stale_revision', stack: internalMessage,
  }, { status: 409, headers: { 'X-Request-ID': requestId } })), failure => {
    assert.equal(failure.code, 'access_stale_revision')
    assert.equal(failure.requestId, requestId)
    assert.equal(displayAdminError(failure, fallback), 'Account access changed. Refresh the record and review your action.')
    return true
  })
})

test('unexpected API, proxy and malformed JSON failures display a safe fallback', async () => {
  const responses = [
    Response.json({ message: internalMessage, reason: internalMessage, code: 'account_exists', requestId }, { status: 500 }),
    Response.json({ code: 'unknown_backend_error', error: safariTrace, message: safariTrace, stack: safariTrace, requestId }, { status: 409 }),
    new Response(safariTrace, { status: 502, headers: { 'X-Request-ID': requestId } }),
    new Response(internalMessage, { status: 200, headers: { 'X-Request-ID': requestId } }),
  ]
  for (const response of responses) {
    await assert.rejects(readAdminJson(response), failure => {
      assert.equal(failure.requestId, requestId)
      assert.equal(displayAdminError(failure, fallback), fallback)
      return true
    })
  }
})

test('invalid diagnostic codes and request references are discarded', async () => {
  await assert.rejects(readAdminJson(Response.json({
    requestId: internalMessage,
    code: internalMessage,
    message: internalMessage,
  }, { status: 400, headers: { 'X-Request-ID': internalMessage } })), failure => {
    assert.equal(failure.code, undefined)
    assert.equal(failure.requestId, undefined)
    assert.equal(displayAdminError(failure, fallback), fallback)
    return true
  })
  assert.equal(displayAdminError({ requestId, message: safariTrace }, fallback), fallback)
})

test('operators get localized guidance for known codes without backend text or IDs', async () => {
  const { readAdminRequestError } = await import('../src/adminErrors.ts')
  const failure = await readAdminRequestError(Response.json({
    code: 'partner_contact_change_requires_verification',
    message: safariTrace,
    requestId,
  }, { status: 409 }))
  assert.match(displayAdminError(failure, fallback), /^Use the verified email or phone number/)
  try {
    setAdminLanguage('fr')
    const message = displayAdminError(failure, fallback)
    assert.match(message, /^Utilisez l’adresse e-mail ou le numéro de téléphone vérifié/)
    assert.equal(message.includes(requestId), false)
    assert.equal(message.includes(safariTrace), false)
    assert.equal(orderStatusMessage(safariTrace, 'REFUNDED'), '')
    assert.equal(orderStatusMessage('Refund confirmation is unavailable.', 'REFUNDED'),
      'La confirmation du remboursement est indisponible.')
  } finally {
    setAdminLanguage('en')
  }
})

test('temporary failures preserve the API retry window and exponential delays stay capped', async () => {
  const { isTemporaryAdminFailure, readAdminRequestError } = await import('../src/adminErrors.ts')
  const { pollDelay } = await import('../src/adminPolling.ts')
  const throttled = await readAdminRequestError(new Response(null, {
    status: 429, headers: { 'Retry-After': '120' },
  }))
  assert.equal(isTemporaryAdminFailure(throttled), true)
  assert.equal(throttled.retryAfterMs, 120_000)
  assert.equal(pollDelay(30_000, 240_000, 1, throttled.retryAfterMs), 120_000)
  assert.equal(pollDelay(30_000, 240_000, 8), 240_000)
  assert.equal(pollDelay(30_000, 240_000, 0), 30_000)
  const forbidden = await readAdminRequestError(new Response(null, {
    status: 403, headers: { 'Retry-After': 'invalid' },
  }))
  assert.equal(isTemporaryAdminFailure(forbidden), false)
  assert.equal(forbidden.retryAfterMs, undefined)
})

test('request deadlines and network errors produce safe feedback', async () => {
  const { AdminNetworkError, withAdminDeadline } = await import('../src/adminErrors.ts')
  const controller = new AbortController()
  await assert.rejects(withAdminDeadline(signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }), controller, 5), failure => failure instanceof AdminNetworkError
    && failure.kind === 'timeout'
    && displayAdminError(failure, fallback).includes('took too long'))
  await assert.rejects(withAdminDeadline(async () => { throw new TypeError(internalMessage) }),
    failure => failure instanceof AdminNetworkError && failure.kind === 'network'
      && !displayAdminError(failure, fallback).includes(internalMessage))
  const finished = new AbortController()
  assert.equal(await withAdminDeadline(async () => 'confirmed', finished), 'confirmed')
  assert.equal(finished.signal.aborted, false)
})

test('a pending validation error changes language when redisplayed', () => {
  const failure = new AdminDisplayError('Choose an order first.', 'Choisissez d’abord une commande.')
  assert.equal(displayAdminError(failure, fallback), 'Choose an order first.')
  try {
    setAdminLanguage('fr')
    assert.equal(displayAdminError(failure, fallback), 'Choisissez d’abord une commande.')
    assert.equal(failure.message, 'Choose an order first.')
  } finally {
    setAdminLanguage('en')
  }
})
