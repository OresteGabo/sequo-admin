import assert from 'node:assert/strict'
import test from 'node:test'
import { localizeAdminReadGroup, readAdminSection } from '../src/adminReads.ts'

test('delivery view renders the refreshed API state for the same order', async () => {
  for (const [status, caption] of [
    ['OFFERED_TO_COURIER', 'Offered to a rider'],
    ['ACCEPTED_BY_COURIER', 'Accepted by the rider'],
    ['PICKED_UP_FROM_SELLER', 'Collected from merchant'],
    ['DELIVERED_TO_CUSTOMER', 'Delivered'],
  ]) {
    const groups = await readAdminSection('deliveries', async (path) => {
      assert.equal(path, '/api/admin/web/deliveries')
      return {
        missions: [{
          id: 'mission-1', deliveryCode: 'delivery-1', orderId: 'order-1', publicReference:'DZ9-X8W-7P3', orderReference:'C12-345-6E6', courierReference:'TZ9-X8W-791',
          courierId: 'courier-1', deliveryMode: 'STANDARD', destinationType: 'CUSTOMER_ADDRESS',
          status, updatedAt: '2026-11-07T10:00:00Z',
        }],
        merchantSubOrderCounts: { HANDED_TO_COURIER: 1 },
      }
    })
    const row = groups[0].rows[0]
    assert.equal(row.id, 'mission-1')
    assert.match(row.cells[0], /C12-345-6E6/)
    assert.match(row.cells[1], /TZ9-X8W-791/)
    assert.ok(row.cells[2].startsWith(caption), row.cells[2])
  }
})

test('expired or denied admin reads propagate to the existing error handler', async () => {
  await assert.rejects(readAdminSection('deliveries', async () => {
    throw new Error('Session expired')
  }), /Session expired/)
})

test('operations renders the persisted choice ETA price and workforce priority', async () => {
  const groups = await readAdminSection('deliveries', async () => ({
    missions: [{id:'mode-mission',deliveryCode:'mode-delivery',orderId:'mode-order',courierId:'salary-rider',
      deliveryMode:'STANDARD',destinationType:'CUSTOMER_ADDRESS',status:'ACCEPTED_BY_COURIER',updatedAt:'2026-11-08T00:00:00Z',
      deliveryOption:{id:'CLASSIC',etaMinMinutes:120,etaMaxMinutes:240,deliveryFeeCfa:400,zoneId:'LOCAL_FIXTURE_ONLY'},
      assignmentWorkforceType:'SequoSalaried',subscriberPriority:true,assignmentReason:'Subscriber order assigned to salaried Sequo delivery capacity.'}],
    merchantSubOrderCounts:{ACCEPTED_BY_SELLER:1},
  }))
  const assignment = groups[0].rows[0].cells[1]
  for (const value of ['Classic','120–240 min','400 CFA','Sequo employee','Subscriber priority']) assert.ok(assignment.includes(value),assignment)
  assert.doesNotMatch(assignment, /LOCAL_FIXTURE_ONLY/)
  const french = localizeAdminReadGroup(groups[0], 'fr').rows[0].cells[1]
  assert.match(french, /Salarié Sequo/)
  assert.match(french, /400 CFA/)
})
