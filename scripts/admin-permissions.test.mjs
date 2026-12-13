import test from 'node:test'
import assert from 'node:assert/strict'
import { accountAccessShortcut, canChangeAccountAccess, hasAdminAccess, canManagePersonnel, canManageAccount, grantableRoles, adminTierLabel, hasAdminRole } from '../src/adminPermissions.ts'
const person = { id: 'person', roles: ['COURIER', 'CUSTOMER'] }
test('three tiers merge support into operations without promoting legacy support', () => {
  assert.equal(adminTierLabel(['ADMIN']), 'Operations · support included')
  assert.equal(adminTierLabel(['STAFF_MANAGER']), 'Staff manager')
  assert.equal(adminTierLabel(['SUPER_ADMIN']), 'Owner')
  assert.equal(hasAdminAccess(['STAFF_MANAGER']), true)
  assert.equal(hasAdminAccess(['SUPPORT_AGENT']), false)
  assert.equal(canManagePersonnel(['ADMIN']), false)
  assert.equal(hasAdminRole(['STAFF_MANAGER'], 'ADMIN'), true)
})
test('operations cannot grant roles or manage account access', () => {
  assert.deepEqual(grantableRoles(['ADMIN']), [])
  assert.equal(canManageAccount(['ADMIN'], 'operator', person), false)
})
test('staff managers only manage other operational personnel', () => {
  assert.equal(canManageAccount(['STAFF_MANAGER'], 'manager', person, true), true)
  assert.equal(canManageAccount(['STAFF_MANAGER'], 'manager', { id: 'customer', roles: ['CUSTOMER'] }, true), false)
  assert.equal(canManageAccount(['STAFF_MANAGER'], 'manager', { id: 'customer', roles: ['CUSTOMER'] }), true)
  for (const role of ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN', 'SUPPORT_AGENT']) {
    assert.equal(grantableRoles(['STAFF_MANAGER']).includes(role), false)
    assert.equal(canManageAccount(['STAFF_MANAGER'], 'manager', { id: 'other', roles: [role, 'COURIER'] }), false)
  }
})
test('owners may appoint administrators but self changes stay disabled', () => {
  assert.equal(grantableRoles(['SUPER_ADMIN']).includes('STAFF_MANAGER'), true)
  assert.equal(canManageAccount(['SUPER_ADMIN'], 'owner', { id: 'other', roles: ['SUPER_ADMIN'] }), true)
  for (const roles of [['STAFF_MANAGER'], ['SUPER_ADMIN']]) {
    assert.equal(canManageAccount(roles, 'self', { id: 'self', roles }), false)
    assert.equal(canManageAccount(roles, 'self', null), false)
  }
})

test('account access shortcuts follow record state and current authority', () => {
  const active = { user: { ...person, status: 'ACTIVE', active: true }, canChangeAccess: true }
  assert.equal(accountAccessShortcut(['STAFF_MANAGER'], 'manager', active), 'suspend')
  assert.equal(accountAccessShortcut(['STAFF_MANAGER'], 'manager', {
    ...active, user: { ...active.user, status: 'SUSPENDED', active: false },
  }), 'restore')
  assert.equal(accountAccessShortcut(['SUPER_ADMIN'], 'owner', {
    ...active, user: { ...active.user, status: 'LOCKED' },
  }), 'restore')
  assert.equal(accountAccessShortcut(['SUPER_ADMIN'], 'owner', { ...active, canChangeAccess: false }), undefined)
  assert.equal(accountAccessShortcut(['ADMIN'], 'operator', active), undefined)
  assert.equal(accountAccessShortcut(['SUPER_ADMIN'], 'person', active), undefined)
  assert.equal(canChangeAccountAccess(['SUPER_ADMIN'], 'owner', { ...active, user: { ...active.user, status: 'PENDING' } }), false)
  assert.equal(canChangeAccountAccess(['STAFF_MANAGER'], 'manager', { ...active, user: { ...active.user, roles: ['ADMIN', 'COURIER'] } }), false)
  assert.equal(canChangeAccountAccess(['STAFF_MANAGER'], 'manager', { user: active.user }), true)
})
