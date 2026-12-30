import assert from 'node:assert/strict'
import { localDeadline } from '../src/adminVisibleDeadline.ts'
import { formatAdminCode, formatAdminNotification, translateAdminControlCopy } from '../src/adminControlCopy.ts'
import test from 'node:test'
import { adminReasonSuggestions } from '../src/adminActionReasons.ts'
import {
  adminControlCatalog,
  adminControlsFor,
  getAdminControl,
  buildAdminControlRequest,
  availableDeletionReviewStatuses,
  availableMerchantCancellationDecisions,
  permitsControlRole,
  readAdminControl,
  runAdminControlAction,
} from '../src/adminControls.ts'

const groups = ['users', 'merchants', 'catalog', 'riders', 'orders', 'deliveries', 'relay', 'returns', 'payments', 'commissions', 'negotiations', 'cooperatives', 'benefits', 'notifications', 'audit', 'settings']

test('role filters keep readable workspaces and reserve supervisor or Owner controls', () => {
  const operations = ['ADMIN'];
  const staffManager = ['STAFF_MANAGER'];
  const owner = ['SUPER_ADMIN'];
  assert.ok(adminControlsFor('users', operations).some(control => control.id === 'user-access-management'));
  assert.ok(!adminControlsFor('users', staffManager).some(control => control.id === 'owner-create-personnel'));
  assert.ok(adminControlsFor('users', owner).some(control => control.id === 'owner-create-personnel'));

  const membership = getAdminControl('merchant-memberships').actions[0];
  const deletion = getAdminControl('account-deletion-case').actions[0];
  assert.equal(permitsControlRole(membership, operations), false);
  assert.equal(permitsControlRole(membership, staffManager), true);
  assert.equal(permitsControlRole(deletion, staffManager), false);
  assert.equal(permitsControlRole(deletion, owner), true);
});

test('Activity history requests the operational feed and offers human-facing columns', () => {
  const { path } = buildAdminControlRequest('activity-journal', null, {
    page: 2, actorUserId: 'fixture-actor', operationId: 'fixture-operation', targetReference: 'orderId=internal',
  })
  const query = new URL(path, 'https://admin.example').searchParams
  assert.equal(query.get('operationalOnly'), 'true')
  assert.equal(query.get('page'), '2')
  assert.equal(query.get('actorUserId'), 'fixture-actor')
  assert.equal(query.get('operationId'), 'fixture-operation')
  assert.equal(query.has('targetReference'), false)
  assert.deepEqual(getAdminControl('activity-journal').read.columns.map(column => column.label),
    ['When', 'Activity', 'Performed by', 'Result'])
})

test('all navigation domains expose supported controls or an explicit capability gap', () => {
  const createOnlyRoles = { 'owner-create-personnel': ['SUPER_ADMIN'], 'merchant-support-offer': ['ADMIN'] }
  assert.deepEqual([...new Set(adminControlCatalog.map(control => control.group))].sort(), groups.sort())
  assert.equal(new Set(adminControlCatalog.map(control => control.id)).size, adminControlCatalog.length)
  for (const control of adminControlCatalog) {
    assert.ok(control.description)
    if (!control.supported) assert.ok(control.reason)
    else if (!control.read) {
      assert.ok(Object.hasOwn(createOnlyRoles, control.id))
      assert.deepEqual(control.allowedRoles, createOnlyRoles[control.id])
      assert.ok(control.actions.some(action => action.method === 'POST' && action.supported))
    }
    for (const action of control.actions) {
      if (!action.supported) assert.ok(action.reason)
      else assert.ok(action.confirmation)
      if (action.readback) assert.ok(getAdminControl(action.readback.controlId).read)
      const names = action.fields.map(field => field.name)
      assert.equal(names.length, new Set(names).size, `${control.id}/${action.id} duplicate fields`)
    }
  }
})

test('only the shop support control creates an offer and it requires a shop', () => {
  const support = getAdminControl('merchant-support-offer')
  assert.equal(permitsControlRole(support, ['ADMIN']), true)
  assert.equal(permitsControlRole(support, ['SUPPORT_AGENT']), false)
  assert.equal(permitsControlRole(support, ['MERCHANT_OWNER']), false)
  assert.throws(() => buildAdminControlRequest('catalog-products', 'create', { name: 'Rice', merchantId: 'merchant-a' }), /not supported/)
  assert.throws(() => buildAdminControlRequest('merchant-support-offer', 'create', { name: 'Rice' }), /Merchant reference: required/)
  assert.deepEqual(buildAdminControlRequest('merchant-support-offer', 'create', {
    name: ' Rice ', merchantId: 'merchant-a', basePriceCfa: '1400', bargainingEnabled: 'false',
    idempotencyKey: 'create-1', cameraVerified: true, capturedAtLabel: 'made-up', actorUserId: 'foreign',
  }), {
    path: '/api/catalog/products', method: 'POST', body: {
      merchantId: 'merchant-a', name: 'Rice', kind: 'SellerSpecific', status: 'INACTIVE',
      basePriceCfa: 1400, bargainingEnabled: false,
    },
  })
})

test('account access shortcuts require an auditable reason and send the reviewed text', () => {
  const control = 'user-access-management'
  const [suggestedReason] = adminReasonSuggestions(control, 'suspend')[0]
  const values = { userId: 'target-user', expectedUpdatedAt: '2026-01-10T12:00:00.123456Z', idempotencyKey: 'suspend-1' }
  assert.deepEqual(buildAdminControlRequest(control, 'suspend', { ...values, reason: '  ' + suggestedReason + '  ' }), {
    path: '/api/admin/web/users/target-user/access', method: 'PUT', body: {
      active: false, status: 'SUSPENDED', expectedUpdatedAt: values.expectedUpdatedAt, reason: suggestedReason, idempotencyKey: 'suspend-1',
    },
  })
  assert.deepEqual(buildAdminControlRequest(control, 'restore', { ...values, reason: 'Revue terminée.', idempotencyKey: 'restore-1' }), {
    path: '/api/admin/web/users/target-user/access', method: 'PUT', body: {
      active: true, status: 'ACTIVE', expectedUpdatedAt: values.expectedUpdatedAt, reason: 'Revue terminée.', idempotencyKey: 'restore-1',
    },
  })
  for (const action of ['suspend', 'restore']) {
    for (const reason of [undefined, '   ']) assert.throws(() => buildAdminControlRequest(control, action, { ...values, reason }), /reason.*required/i)
  }
  for (const [service, action] of [['courier-availability', 'pause'], ['owner-merchants', 'archive'], ['owner-hubs', 'restore'], ['relay-site-detail', 'remove-operator']]) {
    assert.ok(adminReasonSuggestions(service, action).length > 0)
    assert.ok(getAdminControl(service).actions.find(item => item.id === action)?.fields.some(field => field.name === 'reason' && field.required))
  }
})

test('path identifiers cannot traverse and query IDs are encoded independently', () => {
  for (const productId of ['.', '..']) assert.throws(() => buildAdminControlRequest('catalog-products', 'archive', { productId }), /Check the record reference/)
  const encoded = buildAdminControlRequest('catalog-products', 'archive', { productId: 'merchant/id?x=#' })
  assert.equal(encoded.path, '/api/catalog/products/merchant%2Fid%3Fx%3D%23/archive')
  assert.equal(buildAdminControlRequest('merchant-orders', null, { merchantId: 'a&history=false', history: false }).path,
    '/api/merchant/sub-orders?merchantId=a%26history%3Dfalse&history=false')
})

test('rider delivery history requires a courier and requests only recorded completion states', () => {
  const control = getAdminControl('rider-delivery-history')
  assert.deepEqual(control.actions, [])
  assert.deepEqual(buildAdminControlRequest(control.id, null, { courierId: 'rider-a' }), {
    path: '/api/delivery/missions?courierId=rider-a&status=DELIVERED_TO_CUSTOMER', method: 'GET',
  })
  assert.equal(buildAdminControlRequest(control.id, null, {
    courierId: 'rider-a', status: 'RELEASED_BY_RELAY',
  }).path, '/api/delivery/missions?courierId=rider-a&status=RELEASED_BY_RELAY')
  assert.throws(() => buildAdminControlRequest(control.id, null, {}), /required/)
  assert.throws(() => buildAdminControlRequest(control.id, null, {
    courierId: 'rider-a', status: 'CREATED',
  }), /available option/i)
})

test('optional patch fields never acquire create defaults or overwrite absent fields', () => {
  assert.deepEqual(buildAdminControlRequest('catalog-products', 'edit', { productId: 'p', bargainingEnabled: false }), {
    path: '/api/catalog/products/p', method: 'PATCH', body: { bargainingEnabled: false },
  })
  assert.deepEqual(buildAdminControlRequest('catalog-products', 'edit', { productId: 'p', detail: 'First line\nSecond line' }).body,
    { detail: 'First line\nSecond line' })
  assert.throws(() => buildAdminControlRequest('catalog-products', 'edit', { productId: 'p', detail: 'control\u0000text' }), /invalid/)
  assert.throws(() => buildAdminControlRequest('catalog-products', 'archive', { productId: 'p\nq' }), /invalid/)
})

test('number, enum, boolean, required and datetime fields fail closed before transport', () => {
  for (const value of [-1, 1.5, 'Infinity', false]) assert.throws(() => buildAdminControlRequest('merchant-support-offer', 'create', { merchantId: 'shop-a', name: 'Rice', basePriceCfa: value }), /range|number/)
  assert.throws(() => buildAdminControlRequest('merchant-support-offer', 'create', { merchantId: 'shop-a', name: 'Rice', kind: 'FOOD' }), /available option/)
  assert.throws(() => buildAdminControlRequest('catalog-products', 'edit', { productId: 'p', bargainingEnabled: 'yes' }), /Yes or No/)
  assert.throws(() => buildAdminControlRequest('merchant-orders', null), /Merchant reference: required/)
  assert.throws(() => buildAdminControlRequest('courier-availability', 'pause', { courierId: 'c', reason: 'Review', pausedUntil: 'not-a-time' }), /valid date/)
  assert.equal(buildAdminControlRequest('courier-availability', 'pause', { courierId: 'c', reason: 'Review', pausedUntil: '2026-11-08T12:00:00+01:00', idempotencyKey: 'pause-key-1' }).body.pausedUntil, '2026-11-08T11:00:00.000Z')
})

test('merchant, dispatch, relay and cooperative mutations use their actual server contracts', () => {
  assert.deepEqual(buildAdminControlRequest('merchant-orders', 'mark-packed', { subOrderId: 's', merchantId: 'm', packageCount: '2', customerId: 'forged' }), {
    path: '/api/merchant/sub-orders/s/mark-packed', method: 'POST', body: { merchantId: 'm', packageCount: 2 },
  })
  assert.deepEqual(buildAdminControlRequest('delivery-missions', 'assign', { missionId: 'd', courierId: 'c', workforceType: 'SequoSalaried', reason: 'Reviewed assignment', idempotencyKey: 'assign-key-1' }), {
    path: '/api/delivery/missions/d/assign', method: 'POST', body: { courierId: 'c', reason: 'Reviewed assignment', idempotencyKey: 'assign-key-1' },
  })
  assert.deepEqual(buildAdminControlRequest('relay-parcels', 'review', { parcelId: 'p', eventId: 'e', idempotencyKey: 'k', metadata: 'Inspected\nAwaiting decision', evaluatedAt: '2000-01-01' }), {
    path: '/api/relay/parcels/p/review', method: 'POST', body: { eventId: 'e', idempotencyKey: 'k', metadata: 'Inspected\nAwaiting decision' },
  })
  assert.deepEqual(buildAdminControlRequest('cooperatives', 'review', { cooperativeId: 'g', status: 'APPROVED', reason: 'Verified', actorUserId: 'forged', at: '2000-01-01' }), {
    path: '/api/admin/cooperatives/g/review', method: 'POST', body: { status: 'APPROVED', reason: 'Verified' },
  })
})

test('unsupported provider, unapproved tariff, incomplete media lookup and generic nested editing do not send requests', async () => {
  let calls = 0
  const request = async () => { calls++; throw new Error('Must not send') }
  for (const id of ['provider-money-actions', 'catalog-media']) {
    await assert.rejects(readAdminControl(id, {}, request))
  }
  await assert.rejects(runAdminControlAction('relay-fees', 'assess', {}, request), /approved tariff/)
  await assert.rejects(runAdminControlAction('catalog-customizations', 'edit', {}, request), /structured group\/option/)
  assert.equal(calls, 0)
})

test('read selectors match real wrapped arrays and provider identity; valid empty arrays stay empty', async () => {
  const checkouts = await readAdminControl('payment-checkouts', {}, async path => {
    assert.equal(path, '/api/admin/web/payments?limit=50')
    return { checkouts: [{ checkoutId: 'co', status: 'PAYMENT_PENDING' }], webhookEvents: [] }
  })
  assert.equal(checkouts.rows[0].checkoutId, 'co')
  const providers = await readAdminControl('payment-providers', {}, async () => [{ providerId: 'YAS', integrationStatus: 'NOT_CONNECTED' }])
  assert.equal(providers.rows[0].providerId, 'YAS')
  assert.deepEqual((await readAdminControl('catalog-products', {}, async () => [])).rows, [])
  const price = await readAdminControl('delivery-pricing', {}, async () => ({ active: { profile: 'CURRENT', minimumDeliveryFeeCfa: 400 } }))
  assert.equal(price.rows[0].minimumDeliveryFeeCfa, 400)
})

test('authentication, network, malformed and missing-identity reads never become fabricated empty data', async () => {
  for (const status of [401, 403, 500]) {
    const failure = new Error(`HTTP ${status}`)
    await assert.rejects(readAdminControl('catalog-products', {}, async () => { throw failure }), error => error === failure)
  }
  for (const malformed of [null, {}, ['fake'], [null], [{ name: 'missing ID' }]]) {
    await assert.rejects(readAdminControl('catalog-products', {}, async () => malformed), /Could not read|Could not identify/)
  }
  await assert.rejects(readAdminControl('payment-checkouts', {}, async () => ({ checkouts: null })), /Could not read|Could not identify/)
})

test('mutation is sent once without automatic refresh replay and readback preserves server state', async () => {
  const calls = []
  const result = await runAdminControlAction('merchant-orders', 'start-preparation', { subOrderId: 's', merchantId: 'm' }, async (...args) => {
    calls.push(args)
    return args[2] === 'POST' ? { id: 's', status: 'PREPARING' } : { id: 's', status: 'PREPARING', packageCount: 1 }
  })
  assert.deepEqual(calls[0], ['/api/merchant/sub-orders/s/start-preparation', false, 'POST', { merchantId: 'm' }])
  assert.deepEqual(calls[1], ['/api/merchant/sub-orders/s'])
  assert.equal(result.readback.rows[0].status, 'PREPARING')
  assert.equal(result.readbackError, null)
})

test('write rejection propagates without readback; successful write plus failed readback remains an acknowledged partial result', async () => {
  let calls = 0
  const rejection = new Error('Payment not validated')
  await assert.rejects(runAdminControlAction('merchant-orders', 'accept', { subOrderId: 's', merchantId: 'm' }, async () => { calls++; throw rejection }), error => error === rejection)
  assert.equal(calls, 1)
  const result = await runAdminControlAction('merchant-orders', 'accept', { subOrderId: 's', merchantId: 'm' }, async (_path, _retry, method) => {
    calls++
    if (method === 'POST') return { id: 's', status: 'ACCEPTED' }
    throw new Error('Offline')
  })
  assert.equal(calls, 3)
  assert.equal(result.acknowledged, true)
  assert.equal(result.readback, null)
  assert.match(result.readbackError, /Action received.*Refresh and check/)
})

test('eligibility evaluation sends no client timestamp or provider instruction', () => {
  assert.deepEqual(buildAdminControlRequest('payout-eligibility', 'evaluate', { evaluatedAt: '2099-01-01', amountCfa: 900000, provider: 'YAS', markPaid: true }), {
    path: '/api/settlements/merchant-payouts/evaluate-eligible', method: 'POST',
  })
  assert.deepEqual(buildAdminControlRequest('notification-inbox', 'unarchive', { messageId: 'n' }), {
    path: '/api/notifications/inbox/n/archive', method: 'DELETE',
  })
})


test('guarded workforce and relay changes preserve exact server revisions and require stable keys', () => {
  const revision = '2026-11-08T12:00:00.123456789Z'
  const values = { courierId: 'c', workforceType: 'Freelancer', expectedUpdatedAt: revision, reason: 'Approved contract change', idempotencyKey: 'workforce-key-1' }
  assert.deepEqual(buildAdminControlRequest('couriers', 'workforce', values), {
    path: '/api/admin/web/couriers/c/workforce', method: 'PUT', body: {
      workforceType: 'Freelancer', expectedUpdatedAt: revision, reason: 'Approved contract change', idempotencyKey: 'workforce-key-1',
    },
  })
  assert.throws(() => buildAdminControlRequest('couriers', 'workforce', { ...values, expectedUpdatedAt: '' }), /Could not prepare this action/)
  assert.throws(() => buildAdminControlRequest('couriers', 'workforce', { ...values, idempotencyKey: '' }), /Could not prepare this action/)
  assert.deepEqual(buildAdminControlRequest('relay-site-management', 'remove-operator', {
    relayPointId: 'site', expectedUpdatedAt: revision, reason: 'Approved reassignment', idempotencyKey: 'relay-key-1', operatorUserId: 'not-sent',
  }), {
    path: '/api/admin/web/relay-sites/site/operator', method: 'DELETE', body: {
      expectedUpdatedAt: revision, reason: 'Approved reassignment', idempotencyKey: 'relay-key-1',
    },
  })
  assert.deepEqual(getAdminControl('couriers').actions[0].allowedRoles, ['STAFF_MANAGER', 'SUPER_ADMIN'])
})

test('selected rider uses the existing workforce write and reads its exact rider record', async () => {
  const control = getAdminControl('courier-detail')
  assert.deepEqual(control.actions[0].allowedRoles, ['STAFF_MANAGER', 'SUPER_ADMIN'])
  const values = {
    courierId: 'selected-rider',
    workforceType: 'SequoSalaried',
    expectedUpdatedAt: '2026-11-08T12:00:00.123456789Z',
    reason: 'Recorded workforce change',
    idempotencyKey: 'workforce-key',
  }
  const calls = []
  const result = await runAdminControlAction(control.id, 'workforce', values, async (...request) => {
    calls.push(request)
    return { courier: { id: 'selected-rider', workforceType: 'SequoSalaried' } }
  })
  assert.deepEqual(calls, [
    ['/api/admin/web/couriers/selected-rider/workforce', false, 'PUT', {
      workforceType: values.workforceType, expectedUpdatedAt: values.expectedUpdatedAt, reason: values.reason, idempotencyKey: values.idempotencyKey,
    }],
    ['/api/admin/web/couriers/selected-rider'],
  ])
  assert.equal(result.readback.rows[0].courier.id, 'selected-rider')
  assert.deepEqual(getAdminControl('courier-pay-overview').actions, [])
  await assert.rejects(readAdminControl('courier-pay-overview', { courierId: 'selected-rider' }, async () => ({
    courier: { id: 'another-rider' }, payOverview: {},
  })), /different record/)
})

test('exact detail reads reject a different resource including nested admin projections', async () => {
  await assert.rejects(readAdminControl('merchant-order-detail', { subOrderId: 'mine' }, async () => ({ id: 'other' })), /different record/)
  await assert.rejects(readAdminControl('courier-detail', { courierId: 'mine' }, async () => ({ courier: { id: 'other' } })), /different record/)
  const order = await readAdminControl('order-detail', { orderId: 'order-1' }, async () => ({ order: { id: 'order-1' }, lines: [], snapshotState: 'UNAVAILABLE_LEGACY', history: [] }))
  assert.equal(order.rows[0].snapshotState, 'UNAVAILABLE_LEGACY')
})


test('access writes are guarded for staff managers and Owners, and legacy support is revoke-only', () => {
  const revision = '2026-11-08T12:00:00.123456789Z'
  const control = getAdminControl('user-access-management')
  control.actions.forEach(action => assert.deepEqual(action.allowedRoles, ['STAFF_MANAGER', 'SUPER_ADMIN']))
  const legacyRemoval = { userId: 'existing', roleCode: 'SUPPORT_AGENT', expectedUpdatedAt: revision, reason: 'Approved removal', idempotencyKey: 'role-key-1', actorUserId: 'forged', authorizationVersion: 'forged' }
  assert.throws(() => buildAdminControlRequest(control.id, 'grant-role', legacyRemoval), /available option/)
  assert.deepEqual(buildAdminControlRequest(control.id, 'revoke-role', legacyRemoval), {
    path: '/api/admin/web/users/existing/roles/SUPPORT_AGENT', method: 'DELETE', body: { expectedUpdatedAt: revision, reason: 'Approved removal', idempotencyKey: 'role-key-1' },
  })
  assert.throws(() => buildAdminControlRequest(control.id, 'access', { userId: 'existing', active: true, status: 'DELETED', expectedUpdatedAt: revision, reason: 'Not allowed', idempotencyKey: 'access-key-1' }), /available option/)
})

test('deletion review keeps the current status, evidence, and audited readback', async () => {
  assert.deepEqual(availableDeletionReviewStatuses('REQUESTED'), ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'])
  assert.deepEqual(availableDeletionReviewStatuses('COMPLETED'), [])
  const control = getAdminControl('account-deletion-case')
  assert.deepEqual(control.actions[0].allowedRoles, ['SUPER_ADMIN'])
  const values = { deletionRequestId: 'request-a', expectedStatus: 'APPROVED', status: 'COMPLETED', reason: 'Processing reviewed', idempotencyKey: 'review-key' }
  assert.throws(() => buildAdminControlRequest(control.id, 'review-deletion', values), /reference confirming deletion is required/)
  assert.throws(() => buildAdminControlRequest(control.id, 'review-deletion', { ...values, expectedStatus: 'REQUESTED' }), /current deletion request status/)
  const calls = []
  const outcome = await runAdminControlAction(control.id, 'review-deletion', { ...values, completionEvidence: 'receipt-123' }, async (...args) => {
    calls.push(args)
    return { id: 'request-a', status: 'COMPLETED', reviewHistory: [{ status: 'COMPLETED', completionEvidence: 'receipt-123' }] }
  })
  assert.deepEqual(calls, [
    ['/api/admin/web/account-deletion-requests/request-a/review', false, 'POST', {
      status: 'COMPLETED', expectedStatus: 'APPROVED', reason: 'Processing reviewed', completionEvidence: 'receipt-123', idempotencyKey: 'review-key',
    }],
    ['/api/admin/web/account-deletion-requests/request-a'],
  ])
  assert.equal(outcome.readback.rows[0].status, 'COMPLETED')
  const reject = buildAdminControlRequest(control.id, 'review-deletion', { ...values, status: 'REJECTED', expectedStatus: 'REQUESTED', completionEvidence: 'old draft' })
  assert.equal(Object.hasOwn(reject.body, 'completionEvidence'), false)
})

test('merchant cancellation review accepts only decisions from the open case and reads it back', async () => {
  const control = getAdminControl('merchant-cancellation-case')
  assert.deepEqual(control.actions[0].allowedRoles, ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'])
  assert.deepEqual(availableMerchantCancellationDecisions({ reviewStatus: 'OPEN', availableReviewDecisions: ['CONTINUE_FULFILLMENT'] }), ['CONTINUE_FULFILLMENT'])
  assert.deepEqual(availableMerchantCancellationDecisions({ reviewStatus: 'CANCEL_ORDER', availableReviewDecisions: ['CANCEL_ORDER'] }), [])
  const calls = []
  const result = await runAdminControlAction(control.id, 'resolve-cancellation', {
    operationId: 'case-1', decision: 'CONTINUE_FULFILLMENT', reason: 'Merchant confirmed continuation', idempotencyKey: 'merchant-review-key',
  }, async (...args) => {
    calls.push(args)
    return { id: 'case-1', reviewStatus: 'CONTINUE_FULFILLMENT' }
  })
  assert.deepEqual(calls, [
    ['/api/merchant/sub-orders/cancellation-operations/case-1/resolution', false, 'POST', {
      decision: 'CONTINUE_FULFILLMENT', reason: 'Merchant confirmed continuation', idempotencyKey: 'merchant-review-key',
    }],
    ['/api/merchant/sub-orders/cancellation-operations/case-1'],
  ])
  assert.equal(result.readback.rows[0].reviewStatus, 'CONTINUE_FULFILLMENT')
  const stale = await runAdminControlAction(control.id, 'resolve-cancellation', {
    operationId: 'case-1', decision: 'CONTINUE_FULFILLMENT', reason: 'Merchant confirmed continuation', idempotencyKey: 'merchant-review-key',
  }, async () => ({ id: 'case-1', reviewStatus: 'OPEN' }))
  assert.equal(stale.readback, null)
  assert.match(stale.readbackError, /Refresh and check/)
})

test('an inactive hub can be assigned from exact site detail before the separate Owner restoration', () => {
  const assign = buildAdminControlRequest('relay-site-detail', 'assign-operator', {
    relayPointId: 'archived-hub', operatorUserId: 'replacement-user', expectedUpdatedAt: '2026-12-12T12:00:00.123456Z',
    reason: 'Replacement approved', idempotencyKey: 'stage-replacement',
  })
  assert.equal(assign.path, '/api/admin/web/relay-sites/archived-hub/operator')
  assert.equal(assign.body.operatorUserId, 'replacement-user')
  assert.equal(Object.hasOwn(assign.body, 'status'), false)
  const restore = buildAdminControlRequest('owner-hubs', 'restore', {
    relayPointId: 'archived-hub', status: 'ACTIVE', expectedUpdatedAt: '2026-12-12T12:00:00.123457Z',
    reason: 'Replacement assigned', idempotencyKey: 'restore-hub',
  })
  assert.equal(restore.path, '/api/admin/web/directory/hubs/archived-hub')
  assert.equal(restore.body.status, 'ACTIVE')
})

test('merchant membership never sends a global role array or silently accepts a different merchant read', async () => {
  assert.deepEqual(buildAdminControlRequest('merchant-memberships', 'set-membership', { merchantId: 'm', userId: 'u', roleCode: 'MERCHANT_STAFF', active: false, expectedUpdatedAt: 'exact-version', reason: 'Scope removal', idempotencyKey: 'membership-key-1', roles: ['ADMIN'] }), {
    path: '/api/admin/web/merchant-memberships/m/u/MERCHANT_STAFF', method: 'PUT', body: { active: false, expectedUpdatedAt: 'exact-version', reason: 'Scope removal', idempotencyKey: 'membership-key-1' },
  })
  assert.throws(() => buildAdminControlRequest('merchant-memberships', 'set-membership', { merchantId: 'm', userId: 'u', roleCode: 'ADMIN' }), /available option/)
  await assert.rejects(readAdminControl('merchant-memberships', { merchantId: 'm' }, async () => ({ merchantId: 'foreign', memberships: [], history: [] })), /different record/)
})


test('merchant availability uses the persisted structured store contract instead of a local-only placeholder', () => {
  const control = getAdminControl('merchant-store-settings')
  assert.equal(control.supported, true)
  assert.equal(control.group, 'merchants')
  assert.deepEqual(buildAdminControlRequest(control.id, null, { merchantId: 'existing-merchant' }), {
    path: '/api/admin/web/merchants/existing-merchant/store', method: 'GET',
  })
  assert.deepEqual(control.actions, [], 'Structured editor owns the nested reviewed settings write')
})


test('manual dispatch and availability decisions carry reasons and replay keys', () => {
  for (const action of ['assign', 'reassign', 'assign-policy', 'offer']) {
    const record = getAdminControl('delivery-missions').actions.find(item => item.id === action)
    assert.ok(record.fields.some(field => field.name === 'reason' && field.required && field.maxLength === 1000))
    assert.ok(record.fields.some(field => field.name === 'idempotencyKey' && field.required))
  }
  assert.deepEqual(buildAdminControlRequest('delivery-missions', 'assign-policy', { missionId: 'm', reason: 'Reviewed policy assignment', idempotencyKey: 'policy-key-1', courierId: 'forged', workforceType: 'SequoSalaried', courierFeeCfa: 1, priority: 'forged' }), {
    path: '/api/delivery/missions/m/assign-policy', method: 'POST', body: { reason: 'Reviewed policy assignment', idempotencyKey: 'policy-key-1' },
  })
  assert.deepEqual(buildAdminControlRequest('courier-availability', 'unpause', { courierId: 'c', reason: 'Reviewed return to work', idempotencyKey: 'resume-key-1' }), {
    path: '/api/delivery/missions/couriers/unpause', method: 'POST', body: { courierId: 'c', reason: 'Reviewed return to work', idempotencyKey: 'resume-key-1' },
  })
  assert.deepEqual(buildAdminControlRequest('courier-availability', 'pause', { courierId: 'c', reason: 'Reviewed pause', idempotencyKey: 'pause-key-1' }), {
    path: '/api/delivery/missions/couriers/pause', method: 'POST', body: { courierId: 'c', reason: 'Reviewed pause', idempotencyKey: 'pause-key-1' },
  })
  assert.throws(() => buildAdminControlRequest('courier-availability', 'pause', { courierId: 'c', reason: 'Reviewed pause' }))
  assert.equal(buildAdminControlRequest('delivery-admin-history', null, { missionId: 'm' }).path, '/api/delivery/missions/m/admin-actions')
  assert.equal(buildAdminControlRequest('courier-admin-history', null, { courierId: 'c' }).path, '/api/delivery/missions/couriers/c/admin-actions')
  assert.equal(getAdminControl('user-access-management').read.columns.find(column => column.key === 'user.roles').label, 'Roles')
})


test('administrator bargaining oversight is read-only and uses redacted admin routes rather than participant identity', async () => {
  const control = getAdminControl('negotiation-oversight')
  assert.equal(control.supported, true)
  assert.deepEqual(control.actions, [])
  assert.deepEqual(buildAdminControlRequest(control.id, null, { merchantId: 'm' }), {
    path: '/api/admin/web/bargaining-threads?limit=50&merchantId=m', method: 'GET',
  })
  assert.equal(buildAdminControlRequest('negotiation-detail', null, { threadId: 'thread' }).path, '/api/admin/web/bargaining-threads/thread')
  let calls = 0
  await assert.rejects(runAdminControlAction(control.id, 'counteroffer', { threadId: 'thread', amountCfa: 1 }, async () => { calls++; return {} }), /not supported/)
  assert.equal(calls, 0)
})


test('approved delivery tariff edits preserve the exact revision and exclude client actor or effective-time overrides', () => {
  const value = { minimumDeliveryFeeCfa: 400, extraKmFeeCfa: 100, includedKm: 5,
    approvalReference: 'Approved tariff record', reason: 'Confirmed by SEQUO', expectedRevision: 'exact-server-revision',
    idempotencyKey: 'tariff-reviewed-key', actorUserId: 'forged', effectiveFrom: '2000-01-01', active: true }
  const built = buildAdminControlRequest('delivery-price-management', 'set-prices', value)
  assert.equal(built.path, '/api/admin/web/delivery-pricing/manage')
  assert.equal(built.body.expectedRevision, value.expectedRevision)
  assert.equal(built.body.idempotencyKey, value.idempotencyKey)
  assert.equal(built.body.actorUserId, undefined)
  assert.equal(built.body.effectiveFrom, undefined)
  assert.equal(built.body.active, undefined)
  assert.throws(() => buildAdminControlRequest('delivery-price-management', 'set-prices', { ...value, approvalReference: '' }), /approval reference.*required/i)
  assert.throws(() => buildAdminControlRequest('delivery-price-management', 'set-prices', { ...value, includedKm: 1.5 }), /whole|integer|number|range/i)
})

test('every configured operator choice has a plain label while keeping its original code', () => {
  for (const control of adminControlCatalog) {
    const fields = [...(control.read?.fields ?? []), ...control.actions.flatMap(action => action.fields)]
    for (const value of fields.flatMap(field => field.options ?? [])) {
      assert.notEqual(formatAdminCode(value, 'en'), 'Not listed', value)
      assert.notEqual(formatAdminCode(value, 'fr'), 'Non répertorié', value)
    }
  }
  assert.equal(formatAdminCode('SUPER_ADMIN', 'fr'), 'Propriétaire')
  assert.equal(formatAdminCode('VALIDATED', 'en'), 'Payment verified')
  assert.equal(formatAdminCode('PointDeRelai', 'fr'), 'Point relais')
  assert.equal(formatAdminCode('UNKNOWN_TECHNICAL_STATE', 'en'), 'Not listed')
})

test('every configured operator caption has French copy', () => {
  const languageNeutral = new Set(['', 'Description', 'Page', '+228…', 'Options', 'Note', 'Action', 'Code'])
  for (const control of adminControlCatalog) {
    const descriptors = [
      control,
      ...(control.read?.fields ?? []),
      ...(control.read?.columns ?? []),
      ...control.actions.flatMap(action => [action, ...action.fields]),
    ]
    for (const descriptor of descriptors) {
      for (const key of ['label', 'description', 'reason', 'placeholder', 'confirmation']) {
        const caption = descriptor[key]
        if (typeof caption === 'string' && !languageNeutral.has(caption)) {
          assert.notEqual(translateAdminControlCopy(caption, 'fr'), caption, `${control.id} ${key}: ${caption}`)
        }
      }
    }
  }
})

test('the notification list limits results to the Admin inbox while keeping the list filters', () => {
  const request = buildAdminControlRequest('notification-inbox', null, { limit: 25, includeArchived: true })
  const { pathname, searchParams } = new URL(request.path, 'https://api.example.test')
  assert.equal(pathname, '/api/notifications/inbox')
  assert.equal(searchParams.get('appFamily'), 'SEQUO_ADMIN')
  assert.equal(searchParams.get('limit'), '25')
  assert.equal(searchParams.get('includeArchived'), 'true')
})

test('the inbox labels test notifications in both languages', () => {
  const row = {
    eventType: 'ADMIN_LIVE_UPDATE_TEST',
    title: 'Live updates test',
    body: 'This test notification was sent to your Admin inbox.',
  }
  assert.equal(formatAdminCode(row.eventType, 'en'), 'Live updates test')
  assert.equal(formatAdminCode(row.eventType, 'fr'), 'Test des mises à jour en direct')
  assert.equal(formatAdminNotification(row, 'title', 'fr'), 'Test des mises à jour en direct')
  assert.equal(formatAdminNotification(row, 'body', 'fr'),
    'Cette notification de test a été envoyée dans votre boîte de réception Admin.')
})

test('inbox translates recognized platform notices and preserves written messages', () => {
  const payment = {
    eventType: 'PAYMENT_CONFIRMED',
    title: 'Payment confirmed',
    body: 'Payment was confirmed and fulfillment can continue.',
  }
  assert.equal(formatAdminNotification(payment, 'title', 'fr'), 'Paiement confirmé')
  assert.equal(formatAdminNotification(payment, 'body', 'fr'), 'Le paiement est confirmé. La commande peut être traitée.')
  const written = { ...payment, body: 'Please verify this order with the merchant.' }
  assert.equal(formatAdminNotification(written, 'title', 'fr'), written.title)
  assert.equal(formatAdminNotification(written, 'body', 'fr'), written.body)
  const cancellation = {
    eventType: 'MERCHANT_CANCELLED_ORDER',
    title: 'Commande annulée par le vendeur',
    body: 'Le paiement reste confirmé. Aucun remboursement n’a été effectué.',
  }
  assert.equal(formatAdminNotification(cancellation, 'title', 'en'), 'Merchant cancelled the order')
  const request = {
    eventType: 'RETURN_REQUESTED',
    title: 'Return requested',
    body: 'Return return-123 was requested for order order-456.',
  }
  assert.equal(formatAdminNotification(request, 'body', 'fr'), 'Le retour return-123 a été demandé pour la commande order-456.')
  assert.equal(formatAdminNotification(request, 'body', 'en'), request.body)
})

test('catalog creation reads back only the listing created for that shop', async () => {
  const calls = []
  const result = await runAdminControlAction('merchant-support-offer', 'create', { name: 'Rice', merchantId: 'shop-a' }, async (path, _retry, method) => {
    calls.push(path)
    return method === 'POST' ? { id: 'listing-a' } : [{ id: 'listing-a', merchantId: 'shop-a' }]
  })
  assert.deepEqual(calls, [
    '/api/catalog/products',
    '/api/catalog/products?merchantId=shop-a&productId=listing-a&includeArchived=true',
  ])
  assert.equal(result.readback?.rows[0].id, 'listing-a')

  for (const response of [{ id: 'listing-a' }, {}]) {
    const reads = []
    const confirmation = await runAdminControlAction('merchant-support-offer', 'create', { name: 'Rice', merchantId: 'shop-a' }, async (path, _retry, method) => {
      if (method === 'POST') return response
      reads.push(path)
      return [{ id: 'listing-b' }]
    })
    assert.deepEqual(reads, 'id' in response ? ['/api/catalog/products?merchantId=shop-a&productId=listing-a&includeArchived=true'] : [])
    assert.equal(confirmation.acknowledged, true)
    assert.equal(confirmation.readback, null)
    assert.match(confirmation.readbackError, /Action received/)
  }
})

test('overdue relay reads expose an upcoming deadline even for an empty queue', async () => {
  const values = { relayPointId: 'tokoin-test' }
  const metadata = {
    parcels: [],
    evaluatedAt: '2026-03-05T13:00:00Z',
    nextDeadlineAt: '2026-03-05T13:01:00Z',
  }
  const result = await readAdminControl('relay-overdue', values, async path => {
    const { pathname, searchParams } = new URL(path, 'https://api.example.test')
    assert.equal(pathname, '/api/relay/parcels/overdue')
    assert.equal(searchParams.get('relayPointId'), values.relayPointId)
    assert.equal(searchParams.get('includeNextDeadline'), 'true')
    return metadata
  })
  assert.deepEqual(result.rows, [])
  assert.equal(localDeadline(result.data.nextDeadlineAt, result.data.evaluatedAt, Date.parse('2026-03-05T12:55:00Z')),
    '2026-03-05T12:56:00.000Z')
  assert.equal(localDeadline(null, metadata.evaluatedAt), undefined)

  const legacy = await readAdminControl('relay-overdue', values, async () => [{ id: 'legacy-parcel' }])
  assert.deepEqual(legacy.rows, [{ id: 'legacy-parcel' }])
})
