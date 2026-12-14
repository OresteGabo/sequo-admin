import assert from 'node:assert/strict'
import test from 'node:test'
import { localizeAdminReadGroup, paymentUpdateSummary, readAdminSection } from '../src/adminReads.ts'
import { encodeReference } from '../src/humanReference.ts'

const publicReference = encodeReference('CHECKOUT', '123456')
const event = {
  id: 'internal-event-id',
  provider: 'kkiapay',
  eventId: 'private-provider-event-id',
  checkoutId: 'canonical-session-id',
  paymentReference: 'mismatched-reported-reference',
  providerReference: 'private-provider-transaction',
  amountCfa: 4500,
  status: 'VALIDATED',
  receivedAt: '2026-11-08T11:00:01Z',
  reconciliationStatus: 'REVIEW_REQUIRED',
  reconciliationReason: 'payment_reference_mismatch',
}

test('routine payment updates show a public reference and distinct provider and order outcomes', async () => {
  const checkout = {
    checkoutId: event.checkoutId,
    paymentReference: 'KKIAPAY_SANDBOX:canonical-session-id',
    publicReference,
  }
  const groups = await readAdminSection('payments', async url => {
    assert.equal(url, '/api/admin/web/payments')
    return { merchantPayouts: [], webhookEvents: [event], checkouts: [checkout] }
  })
  const report = groups.find(group => group.key === 'payment-events')
  const [detail] = report.paymentUpdates
  assert.equal(detail.checkoutId, checkout.checkoutId)
  assert.equal(detail.eventId, event.eventId)
  assert.equal(detail.paymentReference, event.paymentReference)
  assert.equal(detail.providerReference, event.providerReference)

  const en = paymentUpdateSummary(detail, 'en')
  assert.equal(en.checkoutReference, publicReference)
  assert.equal(en.amount, '4,500 CFA')
  assert.equal(en.providerStatus, 'Payment verified')
  assert.equal(en.orderUpdate, 'Needs review')
  assert.equal(en.reason, 'Payment references differ')
  assert.match(en.mode, /Sandbox payment/)

  const fr = paymentUpdateSummary(detail, 'fr')
  assert.match(fr.amount, /^4\s500 CFA$/)
  assert.equal(fr.providerStatus, 'Paiement vérifié')
  assert.equal(fr.orderUpdate, 'À examiner')
  for (const language of ['en', 'fr']) {
    const row = localizeAdminReadGroup(report, language).rows[0]
    const formatted = paymentUpdateSummary(detail, language)
    assert.equal(row.cells[0], publicReference)
    assert.equal(row.cells[3], formatted.providerStatus)
    assert.equal(row.cells[4], formatted.orderUpdate)
    assert.equal(row.cells[6], formatted.mode)
    const shown = JSON.stringify([row.cells, row.details])
    for (const raw of [event.checkoutId, event.eventId, event.paymentReference, event.providerReference]) {
      assert.ok(!shown.includes(raw), `Routine report text revealed ${raw}`)
    }
  }
})

test('mode uses the recorded checkout before considering a reported reference', () => {
  const reportedTest = { ...event, paymentReference: 'TEST_NO_FUNDS:reported-test-session' }
  assert.equal(paymentUpdateSummary(reportedTest, 'en').mode, 'Test reference on this update')
  assert.equal(paymentUpdateSummary({ ...reportedTest, checkoutPaymentReference: 'known-live-session' }, 'en').mode, '')
})
