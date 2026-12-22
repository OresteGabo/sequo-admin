import assert from 'node:assert/strict'
import test from 'node:test'
import {
  availableMerchantReportActions,
  buildMerchantReportSubmission,
  merchantReportMessageMax,
  mergeMerchantReportPage,
} from '../src/merchantReports.ts'

const report = {
  id: 'report-a',
  merchantId: 'shop-a',
  merchantName: 'Fixture shop',
  createdAt: '2026-03-05T13:00:00Z',
  reason: 'UNSAFE_PRODUCT',
  status: 'OPEN',
  version: 3,
  entries: [],
  suspension: null,
  canCommunicate: true,
  canSuspend: false,
}

test('the Admin queue shows only actions authorized by the API', () => {
  assert.deepEqual(availableMerchantReportActions(report), ['REQUEST_EXPLANATION', 'WARN', 'RESOLVE'])
  assert.deepEqual(availableMerchantReportActions({ ...report, status: 'AWAITING_VENDOR' }), [
    'REQUEST_EXPLANATION', 'WARN', 'RESOLVE',
  ])
  assert.deepEqual(availableMerchantReportActions({ ...report, canCommunicate: false }), [])
  assert.deepEqual(availableMerchantReportActions({ ...report, canSuspend: true }), [
    'REQUEST_EXPLANATION', 'WARN', 'SUSPEND', 'RESOLVE',
  ])
  assert.equal(buildMerchantReportSubmission(report, 'SUSPEND', 'Reason', 24, 'fixture-request'), undefined)
})

test('only the originating case can lift an active suspension, even after resolution', () => {
  const resolved = {
    ...report,
    status: 'RESOLVED',
    canSuspend: true,
    suspension: { caseId: report.id, reason: 'Reason', endsAt: '2026-03-06T13:00:00Z' },
  }
  assert.deepEqual(availableMerchantReportActions(resolved), ['LIFT_SUSPENSION'])
  const otherCase = { ...resolved, status: 'OPEN', id: 'report-b' }
  assert.deepEqual(availableMerchantReportActions(otherCase), ['REQUEST_EXPLANATION', 'WARN', 'RESOLVE'])
})

test('actions carry the version and unchanged request identity for retries', () => {
  const managerReport = { ...report, canSuspend: true }
  const submission = buildMerchantReportSubmission(
    managerReport, 'SUSPEND', '  Seller-facing reason  ', 48, 'fixture-request',
  )
  assert.deepEqual(submission, {
    action: 'SUSPEND', message: 'Seller-facing reason', expectedVersion: 3, requestId: 'fixture-request',
    durationHours: 48,
  })
  assert.equal(buildMerchantReportSubmission(report, 'WARN', 'Message', 24, 'fixture-request').durationHours, undefined)
})

test('the confirmation requires a message and a bounded whole-hour suspension', () => {
  const managerReport = { ...report, canSuspend: true }
  for (const hours of [0, 721, 1.5, Number.NaN]) {
    assert.equal(buildMerchantReportSubmission(managerReport, 'SUSPEND', 'Reason', hours, 'fixture-request'), undefined)
  }
  for (const hours of [1, 720]) {
    assert.equal(buildMerchantReportSubmission(managerReport, 'SUSPEND', 'Reason', hours, 'fixture-request').durationHours, hours)
  }
  assert.equal(buildMerchantReportSubmission(report, 'WARN', ' ', 24, 'fixture-request'), undefined)
  assert.equal(buildMerchantReportSubmission(report, 'WARN', 'a'.repeat(merchantReportMessageMax + 1), 24, 'fixture-request'), undefined)
})

test('a filtered refresh keeps the exact case available for an uncertain retry', () => {
  const secondReport = { ...report, id: 'report-b' }
  assert.deepEqual(mergeMerchantReportPage([report], [secondReport], 0, report), [secondReport, report])
  assert.deepEqual(mergeMerchantReportPage([report], [secondReport], 0), [secondReport])
})

test('the next queue page appends cases and uses the latest copy of overlapping rows', () => {
  const updated = { ...report, version: 4 }
  const secondReport = { ...report, id: 'report-b' }
  assert.deepEqual(mergeMerchantReportPage([report], [secondReport, updated], 1), [updated, secondReport])
})
