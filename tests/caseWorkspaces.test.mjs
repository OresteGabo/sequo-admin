import assert from 'node:assert/strict'
import test from 'node:test'
import { paymentReportGroups, readAdminSection } from '../src/adminReads.ts'
import { paymentTimeline } from '../src/paymentInvestigationReads.ts'
import { awaitsReturnInspection, nextReturnAction, returnTimeline } from '../src/returnWorkflow.ts'

const requestedAt = '2026-01-03T08:00:00Z'
const droppedAt = '2026-01-03T09:00:00Z'
const collectedBySequoAt = '2026-01-03T10:00:00Z'
const receivedBySequoAt = '2026-01-03T11:00:00Z'
const inspectedAt = '2026-01-03T12:00:00Z'
const basicReturn = { requestedAt, requestedRefundCfa: 1000 }

test('the next return action requires the recorded custody stage and an operator role', () => {
  const dropped = { ...basicReturn, status: 'DroppedAtRelay', droppedAt }
  const collected = { ...dropped, status: 'CollectedBySequo', collectedBySequoAt }
  const received = { ...collected, status: 'ReceivedBySequo', receivedBySequoAt }
  const inspected = {
    ...received, inspectionDecision: 'ACCEPTED', inspectedAt, inspectingOperatorId: 'operator',
    conditionAssessment: 'Complete', responsibility: 'Merchant',
  }
  assert.equal(nextReturnAction(dropped, true), 'collection')
  assert.equal(nextReturnAction(collected, true), 'receipt')
  assert.equal(nextReturnAction(received, true), 'inspection')
  assert.equal(nextReturnAction(inspected, true), 'refund')
  assert.equal(nextReturnAction(inspected, false), null)
  assert.equal(nextReturnAction({ ...received, receivedBySequoAt: null }, true), null)
  assert.equal(nextReturnAction({ ...inspected, inspectedAt: null }, true), null)
  assert.equal(nextReturnAction({ ...inspected, refundInstructionState: 'LEGACY_REVIEW_REQUIRED' }, true), null)
  assert.equal(nextReturnAction({ ...inspected, inspectionDecision: 'REJECTED' }, true), null)
  assert.equal(awaitsReturnInspection(received), true)
  assert.equal(awaitsReturnInspection(inspected), false)
  assert.equal(awaitsReturnInspection(collected), false)
})

test('the return timeline merges custody history and actual milestone timestamps without duplicate events', () => {
  const receipt = { action: 'PHYSICAL_RECEIPT', createdAt: receivedBySequoAt, actorUserId: 'operator', metadata: 'Receipt condition' }
  const history = returnTimeline({
    ...basicReturn, status: 'ReceivedBySequo', droppedAt, receivedBySequoAt, history: [receipt],
  })
  assert.deepEqual(history.map(event => event.action), ['RETURN_REQUESTED', 'RELAY_DROPOFF', 'PHYSICAL_RECEIPT'])
  assert.deepEqual(history.at(-1), receipt)
})

test('checkout timeline orders actual provider receipts without making missing terminal events', () => {
  const timeline = paymentTimeline({
    checkout: { createdAt: requestedAt, completedAt: null },
    events: [{ id: 'later', receivedAt: receivedBySequoAt }, { id: 'earlier', receivedAt: droppedAt }],
  })
  assert.deepEqual(timeline.map(entry => entry.kind === 'callback' ? entry.event.id : entry.kind), ['created', 'earlier', 'later'])
})

test('the payout dashboard shortcut filters the payout snapshot to monitoring statuses alone', async () => {
  const statuses = ['Accrued', 'Eligible', 'Failed', 'HeldDispute', 'HeldReturnWindow', 'Paid']
  const groups = await readAdminSection('payments', async path => {
    assert.equal(path, '/api/admin/web/payments')
    return {
      merchantPayouts: statuses.map(status => ({ id: status, status, merchantNetCfa: 100 })),
      webhookEvents: [{ id: 'callback', provider: 'Yas', status: 'Pending', amountCfa: 100, eventId: 'event' }],
    }
  })
  assert.deepEqual(paymentReportGroups(groups, 'merchant-payouts', true)[0].rows.map(row => row.status), statuses.slice(0, 3))
  assert.equal(paymentReportGroups(groups, 'merchant-payouts')[0].rows.length, statuses.length)
  assert.deepEqual(paymentReportGroups(groups, 'payment-events')[0].rows.map(row => row.id), ['callback'])
})
