const assert = require('node:assert/strict');
const test = require('node:test');
const contract = require('./src/relayAdministration.ts');
const { relayIntent, validRelayIntent, relayAcknowledged, relayConfirmed } = contract;
function fixture() {
  const intent = relayIntent('CREATE_SLOT', 'admin-A', 'site-A', { lockerCode: 'A1', reason: 'Physical storage verified', expectedUpdatedAt: '2026-11-08T09:00:00.123456Z' });
  const operation = { id: 'operation-A', actorUserId: 'admin-A', relayPointId: 'site-A', action: 'CREATE_SLOT', idempotencyKey: intent.body.idempotencyKey };
  const record = { site: { id: 'site-A' }, history: [operation] };
  return { intent, operation, record };
}
test('confirmed intents freeze the payload, preserve exact revision and generate only the supported route', () => {
  const { intent } = fixture();
  assert.equal(intent.path, '/api/admin/web/relay-sites/site-A/slots');
  assert.equal(intent.method, 'POST');
  assert.equal(intent.body.expectedUpdatedAt, '2026-11-08T09:00:00.123456Z');
  assert.equal(Object.isFrozen(intent.body), true);
  assert.equal(Reflect.set(intent.body, 'lockerCode', 'B2'), false);
  assert.throws(() => relayIntent('CREATE_SITE', 'admin-A', null, { reason: ' ' }));
  assert.throws(() => relayIntent('SEQUO_DEPOSIT', 'admin-A', null, { reason: 'Verified' }));
});
test('success requires canonical actor, target, key and action then independent history readback', () => {
  const { intent, operation, record } = fixture();
  assert.equal(relayAcknowledged({ operation, record }, intent), true);
  assert.equal(relayConfirmed(record, intent), false);
  assert.equal(relayConfirmed(record, { ...intent, operationId: operation.id }), true);
  for (const patch of [{ actorUserId: 'admin-B' }, { relayPointId: 'site-B' }, { action: 'SEQUO_DEPOSIT' }, { idempotencyKey: 'other' }]) {
    assert.equal(relayAcknowledged({ record, operation: { ...operation, ...patch } }, intent), false);
    assert.equal(relayConfirmed({ ...record, history: [{ ...operation, ...patch }] }, { ...intent, operationId: operation.id }), false);
  }
  assert.equal(relayAcknowledged({ record: {}, operation }, intent), false);
  assert.equal(relayConfirmed({ ...record, history: [] }, { ...intent, operationId: operation.id }), false);
});
test('pending restore is actor scoped and cannot become a generic API request', () => {
  const { intent } = fixture();
  assert.equal(validRelayIntent(JSON.parse(JSON.stringify(intent)), 'admin-A'), true);
  assert.equal(validRelayIntent(intent, 'admin-B'), false);
  assert.equal(validRelayIntent({ ...intent, path: '/api/auth/logout-all' }, 'admin-A'), false);
  assert.equal(validRelayIntent({ ...intent, method: 'DELETE' }, 'admin-A'), false);
  assert.equal(validRelayIntent({ ...intent, action: 'UNKNOWN' }, 'admin-A'), false);
  assert.equal(validRelayIntent({ ...intent, body: null }, 'admin-A'), false);
});
test('malformed or foreign response identities never become current site or mission previews', () => {
  const s = { id: 'site-A', name: 'Recorded site', status: 'ACTIVE', operatorUserId: null, latitude: 6.1, longitude: 1.2, city: null, neighborhood: null, landmark: null, updatedAt: '2026-11-08T09:00:00.123456Z' };
  assert.equal(contract.parseRelaySites([s])[0].updatedAt, s.updatedAt);
  assert.throws(() => contract.parseRelaySites({}));
  assert.throws(() => contract.parseRelaySites([{ ...s, latitude: 200 }]));
  const detail = { site: s, slots: [{ id: 'slot-A', relayPointId: 'site-A', lockerCode: 'A1', status: 'AVAILABLE', updatedAt: s.updatedAt }], history: [] };
  assert.equal(contract.parseRelaySetup(detail, 'site-A').site.id, 'site-A');
  assert.throws(() => contract.parseRelaySetup(detail, 'site-B'));
  assert.throws(() => contract.parseRelaySetup({ ...detail, slots: [{ ...detail.slots[0], relayPointId: 'site-B' }] }, 'site-A'));
  assert.throws(() => contract.parseRelaySetup({ ...detail, history: undefined }, 'site-A'));
  const m = { id: 'mission-A', orderId: 'order-A', relayPointId: 'site-A', status: 'PICKED_UP_FROM_SELLER', destinationType: 'RELAY_POINT', courierId: 'courier-A', pickupAt: s.updatedAt, updatedAt: s.updatedAt };
  assert.equal(contract.parseRelayMission(m, 'mission-A').id, 'mission-A');
  assert.throws(() => contract.parseRelayMission(m, 'mission-B'));
  assert.throws(() => contract.parseRelayMission({ ...m, updatedAt: null }, 'mission-A'));
});
test('a grid change scopes the frozen retry to the selected grid and its exact revision', () => {
  const expectedUpdatedAt = '2026-11-08T09:00:00.123456Z';
  const intent = relayIntent('SET_GRID_AVAILABILITY', 'admin-A', 'site-A', {
    active: false, reason: 'Safety inspection', expectedUpdatedAt,
  }, 'grid A');
  assert.equal(intent.path, '/api/admin/web/relay-sites/site-A/grids/grid%20A/availability');
  assert.equal(intent.method, 'PUT');
  assert.equal(intent.body.expectedUpdatedAt, expectedUpdatedAt);
  assert.equal(validRelayIntent(JSON.parse(JSON.stringify(intent)), 'admin-A'), true);
  assert.equal(validRelayIntent({ ...intent, path: intent.path.replace('/grids/', '/slots/') }, 'admin-A'), false);
  assert.throws(() => relayIntent('SET_GRID_AVAILABILITY', 'admin-A', 'site-A', { reason: 'Safety inspection' }));
});
test('locker health, recorded custody, and grid availability remain independent', () => {
  const free = { status: 'AVAILABLE', acceptsDeposits: true, hasRecordedCustody: false };
  const staleFree = { ...free, hasRecordedCustody: true };
  const brokenWithParcel = { status: 'MAINTENANCE', availabilityReason: 'BROKEN_DOOR', hasRecordedCustody: true };
  assert.equal(contract.lockerState(free, { active: true }), 'AVAILABLE');
  assert.equal(contract.lockerState(free, { active: false }), 'GRID_INACTIVE');
  assert.equal(contract.lockerAcceptsDeposit(free, { active: false }), false);
  assert.equal(contract.lockerState({ ...free, acceptsDeposits: false }), 'UNAVAILABLE');
  assert.equal(contract.lockerState(staleFree, { active: true }), 'OCCUPIED');
  assert.equal(contract.lockerAcceptsDeposit(staleFree, { active: true }), false);
  assert.equal(contract.lockerState(brokenWithParcel, { active: false }), 'BROKEN');
  assert.equal(contract.lockerHasParcel(brokenWithParcel), true);
  assert.equal(contract.lockerAcceptsDeposit(brokenWithParcel, { active: true }), false);
  assert.equal(contract.lockerState({ status: 'MAINTENANCE', availabilityReason: 'WRONG_CONTENTS' }), 'MAINTENANCE');
  assert.equal(contract.canChangeLockerAvailability({ status: 'OCCUPIED' }), false);
  assert.equal(contract.canChangeLockerAvailability({ status: 'OCCUPIED', hasRecordedCustody: true }), true);
});
test('grid responses require a site-owned grid and recorded slot eligibility flags', () => {
  const updatedAt = '2026-11-08T09:00:00.123456Z';
  const site = { id: 'site-A', name: 'Relay', status: 'ACTIVE', operatorUserId: null, city: null, neighborhood: null, landmark: null, latitude: null, longitude: null, updatedAt };
  const grid = { id: 'grid-A', relayPointId: site.id, gridCode: 'G1', label: 'East cabinet', active: true, updatedAt };
  const slot = { id: 'slot-A', relayPointId: site.id, relayLockerGridId: grid.id, lockerCode: 'A01', status: 'AVAILABLE', updatedAt, acceptsDeposits: true, hasRecordedCustody: false };
  const setup = { site, grids: [grid], slots: [slot], history: [] };
  assert.equal(contract.parseRelaySetup(setup, site.id).grids[0].updatedAt, updatedAt);
  assert.throws(() => contract.parseRelaySetup({ ...setup, grids: [{ ...grid, relayPointId: 'site-B' }] }, site.id));
  assert.throws(() => contract.parseRelaySetup({ ...setup, slots: [{ ...slot, acceptsDeposits: undefined }] }, site.id));
});
