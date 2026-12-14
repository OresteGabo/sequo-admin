import assert from 'node:assert/strict'
import test from 'node:test'
import { readPaymentCheckout, readPaymentCheckoutQueue } from '../src/paymentInvestigationReads.ts'
import { paymentReconciliationLabel } from '../src/paymentDisplay.ts'

const checkout = { checkoutId: 'checkout:1', paymentProvider: 'yas_togo', paymentReference: 'pay-1', providerReference: null,
  amountCfa: 4500, currency: 'XOF', status: 'AWAITING_WEBHOOK', createdAt: '2026-11-08T12:00:00Z', updatedAt: '2026-11-08T12:00:00Z', completedAt: null, orderId: null, orderStatus: null }

test('queue reads stored pending checkout even with no callback and distinguishes empty from unavailable', async () => {
  assert.deepEqual(await readPaymentCheckoutQueue(async path => {
    assert.equal(path, '/api/admin/web/payments'); return { checkouts: [checkout], webhookEvents: [] }
  }), [checkout])
  assert.deepEqual(await readPaymentCheckoutQueue(async () => ({ checkouts: [] })), [])
  await assert.rejects(readPaymentCheckoutQueue(async () => ({ webhookEvents: [] })), /Payment records are unavailable/)
})

test('exact lookup reads only the requested persisted checkout with safe encoding', async () => {
  const detail = { checkout, events: [] }
  assert.deepEqual(await readPaymentCheckout(' checkout:1 ', async path => {
    assert.equal(path, '/api/admin/web/payments/checkouts/checkout%3A1'); return detail
  }), detail)
  let calls = 0
  for (const id of ['', '../another', 'x'.repeat(129)]) await assert.rejects(readPaymentCheckout(id, async () => { calls++; return detail }), /Check the payment reference/)
  assert.equal(calls, 0)
})

test('failed or mismatched detail cannot become a successful investigation', async () => {
  await assert.rejects(readPaymentCheckout('checkout:1', async () => { throw new Error('session_ended') }), /session_ended/)
  await assert.rejects(readPaymentCheckout('checkout:1', async () => ({ checkout: { ...checkout, checkoutId: 'foreign' }, events: [] })), /A different payment was returned/)
  await assert.rejects(readPaymentCheckout('checkout:1', async () => ({ checkout, events: [{ checkoutId: 'foreign' }] })), /A different payment was returned/)
})

test('callback receipt and fulfillment outcomes remain distinct without inferring a transfer', async () => {
  assert.equal(paymentReconciliationLabel('PENDING', 'en'), 'Verification pending')
  assert.equal(paymentReconciliationLabel('FULFILLED', 'en'), 'Order recorded')
  assert.equal(paymentReconciliationLabel('IGNORED', 'en'), 'No change to the order')
  assert.equal(paymentReconciliationLabel('REVIEW_REQUIRED', 'en'), 'Needs review')
  assert.equal(paymentReconciliationLabel('ERROR', 'en'), 'Processing failed')
  assert.equal(paymentReconciliationLabel('LEGACY_REVIEW_REQUIRED', 'en'), 'Older payment needs review')
  assert.equal(paymentReconciliationLabel(null, 'en'), 'Outcome unavailable')
  assert.equal(paymentReconciliationLabel('NEW_STATE', 'fr'), 'Résultat indisponible')
})
