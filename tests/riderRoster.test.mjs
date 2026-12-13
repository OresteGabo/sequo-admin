import assert from 'node:assert/strict'
import test from 'node:test'
import { filterRiderRoster, readRiderRoster } from '../src/riderRoster.ts'

const assigned = {
  id: 'private-courier-id',
  publicReference: 'TZ9-X8W-791',
  displayName: 'Élodie Fixture',
  vehicleType: 'Moto',
  workforceType: 'Freelancer',
  status: 'ACTIVE',
  dispatchStatus: 'ASSIGNED',
  paused: true,
  completedMissionCount: 7,
  missions: [{
    id: 'private-mission-id',
    orderId: 'private-order-id',
    publicReference: 'DZ9-X8W-7P3',
    orderReference: 'C12-345-6E6',
    status: 'ACCEPTED_BY_COURIER',
    deliveryMode: 'STANDARD',
    destinationType: 'CUSTOMER_ADDRESS',
    updatedAt: '2026-12-10T12:30:00Z',
  }],
}
const available = {
  id: 'private-available-id',
  displayName: 'Sam Fixture',
  vehicleType: 'Bicycle',
  workforceType: 'SequoSalaried',
  status: 'ACTIVE',
  dispatchStatus: 'AVAILABLE',
  paused: false,
  completedMissionCount: 0,
  missions: [],
}
const roster = [assigned, available]
const emptyFilters = { search: '', dispatchStatus: '', vehicle: '', workforce: '' }

test('rider roster search matches accented names and public references across separators', () => {
  for (const search of ['  elodie', 'tz9x8w791', 'dz9 x8w 7p3', 'C12 345 6E6']) {
    assert.deepEqual(filterRiderRoster(roster, { ...emptyFilters, search }), [assigned])
  }
  assert.deepEqual(filterRiderRoster(roster, { ...emptyFilters, search: assigned.id }), [])
})

test('workforce, vehicle and dispatch state narrow the roster without deriving a state from a pause', () => {
  assert.deepEqual(filterRiderRoster(roster, { ...emptyFilters, dispatchStatus: 'ASSIGNED', vehicle: 'MOTO', workforce: 'FREELANCER' }), [assigned])
  assert.deepEqual(filterRiderRoster(roster, { ...emptyFilters, dispatchStatus: 'PAUSED' }), [])
  assert.deepEqual(filterRiderRoster(roster, { ...emptyFilters, vehicle: 'BICYCLE', workforce: 'SEQUOSALARIED' }), [available])
})

test('rider roster read validates the response before presenting counts and mission links', async () => {
  const result = await readRiderRoster(async path => {
    assert.equal(path, '/api/admin/web/rider-roster')
    return { riders: roster }
  })
  assert.deepEqual(result, roster)
  await assert.rejects(readRiderRoster(async () => ({ riders: [assigned, assigned] })), /Duplicate rider/)
  await assert.rejects(readRiderRoster(async () => ({ riders: [{ ...available, completedMissionCount: -1 }] })), /Invalid rider roster/)
  await assert.rejects(readRiderRoster(async () => ({ riders: [{ ...assigned, missions: [{ status: 'CREATED' }] }] })), /Invalid rider roster/)
})
