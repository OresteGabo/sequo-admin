import test from 'node:test'
import assert from 'node:assert/strict'
import { accountAccessNotice, accountAccessShortcut, canChangeAccountAccess, canChangeAccountRoles, hasAdminAccess, canManagePersonnel, canManageAccount, grantableRoles, adminTierLabel, hasAdminRole } from '../src/adminPermissions.ts'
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

test('role changes require an eligible active account, independently of sign-in permissions', () => {
  const active = { user: { id: 'customer', roles: ['CUSTOMER'], active: true, status: 'ACTIVE' }, canChangeAccess: false }
  assert.equal(canChangeAccountAccess(['STAFF_MANAGER'], 'manager', active), false)
  assert.equal(canChangeAccountRoles(['STAFF_MANAGER'], 'manager', active), true)
  assert.equal(canChangeAccountRoles(['ADMIN'], 'operator', active), false)
  assert.equal(canChangeAccountRoles(['SUPER_ADMIN'], 'customer', active), false)
  assert.equal(canChangeAccountRoles(['STAFF_MANAGER'], 'manager', { user: { ...active.user, roles: ['ADMIN'] } }), false)
  for (const [status, authenticated] of [['ACTIVE', false], ['LOCKED', true], ['SUSPENDED', false], ['PENDING', false], ['DELETED', false]]) {
    assert.equal(canChangeAccountRoles(['SUPER_ADMIN'], 'owner', { user: { ...active.user, status, active: authenticated } }), false)
  }
})

test('account notices distinguish role and target restrictions from account lifecycle', () => {
  const active = { user: { ...person, active: true, status: 'ACTIVE' }, canChangeAccess: true }
  assert.equal(accountAccessNotice(['SUPER_ADMIN'], 'owner', active), undefined)
  assert.equal(accountAccessNotice(['SUPER_ADMIN'], 'owner', null), undefined)
  const notice = accountAccessNotice(['ADMIN'], 'operator', active)
  assert.equal(notice.permission, true)
  assert.match(notice.message[0], /staff manager or owner/)
  assert.match(notice.message[1], /responsable du personnel/)
  assert.match(accountAccessNotice(['SUPER_ADMIN'], 'person', active).message[0], /another authorized administrator/)
  assert.match(accountAccessNotice(['STAFF_MANAGER'], 'manager', { user: { ...active.user, roles: ['ADMIN'] } }).message[0], /this administrator/)
  assert.match(accountAccessNotice(['STAFF_MANAGER'], 'manager', { user: { ...active.user, roles: ['CUSTOMER'] } }).message[0], /Only an owner/)
  assert.match(accountAccessNotice(['SUPER_ADMIN'], 'owner', { ...active, canChangeAccess: false }).message[0], /don’t have permission/)

  const suspended = accountAccessNotice(['SUPER_ADMIN'], 'owner', {
    ...active, user: { ...active.user, active: false, status: 'SUSPENDED' },
  })
  assert.equal(suspended.permission, false)
  assert.match(suspended.message[0], /Restore sign-in/)
  const pending = accountAccessNotice(['SUPER_ADMIN'], 'owner', { user: { ...active.user, status: 'PENDING' } })
  assert.equal(pending.permission, false)
  assert.match(pending.message[0], /status prevents/)
})
