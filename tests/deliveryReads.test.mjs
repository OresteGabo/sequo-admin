import assert from 'node:assert/strict'
import test from 'node:test'
import { localizeAdminReadGroup, readAdminSection } from '../src/adminReads.ts'
import { deliveryIncidentPhotoEvidence, deliveryIncidentPhotoUrl, readDeliveryIncidentPhoto } from '../src/deliveryIncidentEvidence.ts'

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
    assert.equal(row.cells[0], 'DZ9-X8W-7P3')
    assert.equal(row.cells[1], 'C12-345-6E6')
    assert.equal(row.cells[2], 'TZ9-X8W-791')
    assert.equal(row.cells[4], caption)
    assert.ok(row.cells[5] !== '—')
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
  const row = groups[0].rows[0]
  assert.equal(row.cells[3], 'Classic')
  assert.deepEqual(row.details, [
    { label: 'Destination', value: 'Home delivery' },
    { label: 'Employment type', value: 'Sequo employee' },
    { label: 'Subscriber priority', value: 'Yes' },
    { label: 'Estimated delivery time', value: '120–240 min' },
    { label: 'Quoted delivery fee', value: '400 CFA' },
    { label: 'Assignment reason', value: 'Subscriber order assigned to a Sequo employee' },
  ])
  const rendered = JSON.stringify([row.cells, row.details])
  assert.doesNotMatch(rendered, /LOCAL_FIXTURE_ONLY|salary-rider|mode-mission/)
  const french = localizeAdminReadGroup(groups[0], 'fr').rows[0].details
  assert.ok(french.some(item => item.label === 'Statut professionnel' && item.value === 'Salarié Sequo'))
  assert.ok(french.some(item => item.label === 'Tarif de livraison annoncé' && item.value === '400 CFA'))
})

test('relay reports distinguish a customer pickup, rider collection, and return to merchant', async () => {
  const common = { depositedAt: '2026-11-07T10:00:00Z', relayPointId: 'private-hub-id', lockerId: 'private-locker-id' }
  const time = '2026-11-07T12:00:00Z'
  const groups = await readAdminSection('relay', async () => ({
    storageFeeAssessmentCount: 0,
    parcels: [
      { ...common, id: 'private-1', status: 'PickedUp', pickedUpAt: time },
      { ...common, id: 'private-2', status: 'CollectedByCourier', collectedAt: time },
      { ...common, id: 'private-3', status: 'ReturnedToSeller', collectedAt: time },
    ],
  }))
  const rows = groups[0].rows
  assert.deepEqual(rows.map(row => row.details[0]?.label), ['Customer collection', 'Collected by the rider', 'Returned to merchant'])
  assert.deepEqual(rows.map(row => row.details.length), [1, 1, 1])
  assert.doesNotMatch(JSON.stringify(rows.map(row => [row.cells, row.details])), /private-/)
})

test('incident photo previews require the current mission and bounded JPEG evidence', async () => {
  const bytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)
  const photo = { id: 'fixture-photo', contentType: 'image/jpeg', byteSize: bytes.byteLength }
  const headers = { 'Content-Type': 'image/jpeg' }
  assert.deepEqual(deliveryIncidentPhotoEvidence(photo), photo)
  assert.equal(deliveryIncidentPhotoUrl('fixture-mission', photo.id), '/api/delivery/missions/fixture-mission/incident-photo/fixture-photo')
  assert.throws(() => deliveryIncidentPhotoUrl('..', photo.id))
  assert.equal(deliveryIncidentPhotoEvidence({ ...photo, byteSize: 1_048_577 }), undefined)
  assert.equal(deliveryIncidentPhotoEvidence({ ...photo, contentType: 'image/svg+xml' }), undefined)
  const image = await readDeliveryIncidentPhoto(new Response(bytes, { headers }), photo)
  assert.equal(image.type, 'image/jpeg')
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), bytes)
  await assert.rejects(readDeliveryIncidentPhoto(new Response('{}', { status: 403 }), photo), error => error.status === 403)
  await assert.rejects(readDeliveryIncidentPhoto(new Response('<p>x', { headers }), photo))
  await assert.rejects(readDeliveryIncidentPhoto(new Response(bytes, { headers }), { ...photo, byteSize: 3 }))
})
