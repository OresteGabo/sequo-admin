import assert from 'node:assert/strict'
import test from 'node:test'
import { adminControlCatalog } from '../src/adminControls.ts'
import { controlRefreshAreas } from '../src/adminLiveCoverage.ts'
import { adminOperationsAreas } from '../src/adminOperationsRealtime.ts'

test('every implemented Admin read control is wired to supported live areas or the private inbox', () => {
  const readableControls = adminControlCatalog.filter(control => control.supported && control.read)
  assert.ok(readableControls.some(control => control.id === 'notification-inbox'))
  for (const control of readableControls) {
    const areas = controlRefreshAreas(control.id)
    if (control.id === 'notification-inbox') {
      assert.deepEqual(areas, [], 'Inbox data uses the dedicated per-account signal')
      continue
    }
    assert.ok(areas.length, 'Missing refresh coverage for ' + control.id)
    assert.equal(new Set(areas).size, areas.length, 'Duplicate areas for ' + control.id)
    assert.ok(areas.every(area => adminOperationsAreas.includes(area)), 'Unknown area for ' + control.id)
  }
  assert.deepEqual(controlRefreshAreas('unknown-workspace-control'), [])
})

test('cross-domain record views retain the writers that can change their visible data', () => {
  const dependencies = {
    'order-detail': ['ORDERS', 'DELIVERIES', 'RETURNS'],
    'return-detail': ['RETURNS', 'LOCKERS', 'PAYMENTS'],
    'courier-pay-overview': ['DELIVERIES', 'PAYMENTS'],
    'merchant-memberships': ['USERS', 'MERCHANTS'],
    'business-parameters': ['SETTINGS', 'BENEFITS', 'COMMISSIONS', 'PAYMENTS'],
    'operations-monitoring': ['DASHBOARD', 'ORDERS', 'DELIVERIES', 'LOCKERS', 'PAYMENTS', 'RETURNS', 'NOTIFICATION_OUTBOX'],
  }
  for (const [control, areas] of Object.entries(dependencies)) {
    assert.deepEqual(controlRefreshAreas(control), areas, control)
  }
})
