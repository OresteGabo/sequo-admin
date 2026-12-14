import assert from 'node:assert/strict'
import test from 'node:test'
import { formatPaymentCfa, paymentMode, paymentModeLabel, paymentReconciliationLabel, paymentReconciliationReason } from '../src/paymentDisplay.ts'

test('only persisted test markers distinguish simulated payments from the provider sandbox', () => {
  const simulated = paymentMode('TEST_NO_FUNDS:cart-fixture')
  const sandbox = paymentMode('KKIAPAY_SANDBOX:cart-fixture')
  assert.equal(simulated, 'test')
  assert.equal(sandbox, 'sandbox')
  assert.match(paymentModeLabel(simulated, 'en'), /no funds moved/)
  assert.match(paymentModeLabel(simulated, 'fr'), /aucun fonds débité/)
  assert.match(paymentModeLabel(sandbox, 'en'), /Sandbox payment/)
  assert.match(paymentModeLabel(sandbox, 'fr'), /environnement de test/)
  assert.equal(paymentMode('cart-TEST_NO_FUNDS:other'), undefined)
  assert.equal(paymentMode('live:provider-reference'), undefined)
  assert.equal(paymentModeLabel(paymentMode(null), 'fr'), '')
})

test('the same amount uses CFA for local currency aliases in both languages', () => {
  for (const currency of ['XOF', 'CFA', 'fcfa', 'F CFA', null, undefined]) {
    assert.equal(formatPaymentCfa(10300, 'en', currency), '10,300 CFA')
    assert.equal(formatPaymentCfa(10300, 'fr', currency), '10\u202f300 CFA')
  }
  assert.equal(formatPaymentCfa(-4500, 'en'), '-4,500 CFA')
  assert.equal(formatPaymentCfa(10300, 'en', 'USD'), '10,300 USD')
  assert.equal(formatPaymentCfa(10300, 'en', '<unexpected value>'), '10,300 · currency unavailable')
  assert.equal(formatPaymentCfa(10300, 'en', 952), '10,300 · currency unavailable')
  assert.equal(formatPaymentCfa(NaN, 'fr'), 'Montant indisponible')
})

test('order reconciliation outcomes and reasons stay separate from the provider result', () => {
  assert.equal(paymentReconciliationLabel('FULFILLED', 'en'), 'Order recorded')
  assert.equal(paymentReconciliationLabel('IGNORED', 'en'), 'No change to the order')
  assert.equal(paymentReconciliationLabel('REVIEW_REQUIRED', 'fr'), 'À examiner')
  assert.equal(paymentReconciliationLabel('VALIDATED', 'en'), 'Outcome unavailable')
  assert.equal(paymentReconciliationReason('payment_failed', 'en'), 'Payment failed')
  assert.equal(paymentReconciliationReason('currency_mismatch', 'fr'), 'La devise ne correspond pas à la commande')
  assert.equal(paymentReconciliationReason('unknown_internal_reason', 'en'), 'Reason unavailable')
})
