/** User-facing tiers; backend authorization remains authoritative. */
export const adminRoles = ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'] as const
export const personnelRoles = ['COURIER', 'RELAY_PARTNER', 'MERCHANT_OWNER', 'MERCHANT_STAFF'] as const
export const isOwner = (roles: readonly string[]) => roles.includes('SUPER_ADMIN')
export const canManagePersonnel = (roles: readonly string[]) => isOwner(roles) || roles.includes('STAFF_MANAGER')
export const hasAdminAccess = (roles: readonly string[]) => roles.some(role => (adminRoles as readonly string[]).includes(role))
export const hasAdminRole = (roles: readonly string[], role: string) => roles.includes(role) || (role === 'ADMIN' && canManagePersonnel(roles)) || (role === 'STAFF_MANAGER' && isOwner(roles))
export const adminTierLabel = (roles: readonly string[]) => isOwner(roles) ? 'Owner' : roles.includes('STAFF_MANAGER') ? 'Staff manager' : 'Operations · support included'
export const grantableRoles = (roles: readonly string[]): readonly string[] => isOwner(roles) ? ['CUSTOMER', ...personnelRoles, ...adminRoles] : canManagePersonnel(roles) ? personnelRoles : []
type AccountUser = { id: string; roles: readonly string[]; status?: unknown; active?: unknown }
type AccountAccessRecord = { user?: AccountUser; canChangeAccess?: unknown }
type AccountAccessNotice = { permission: boolean; message: readonly [english: string, french: string] }

function isAccountUser(value: unknown): value is AccountUser {
  if (!value || typeof value !== 'object') return false
  const user = value as Partial<AccountUser>
  return typeof user.id === 'string' && Array.isArray(user.roles) && user.roles.every(role => typeof role === 'string')
}

export function canManageAccount(roles: readonly string[], actorId: string, target: unknown, requirePersonnel = false): boolean {
  if (!isAccountUser(target) || target.id === actorId) return false
  if (isOwner(roles)) return true
  return canManagePersonnel(roles) && !target.roles.some(role => [...adminRoles, 'SUPPORT_AGENT'].includes(role)) &&
    (!requirePersonnel || target.roles.some(role => (personnelRoles as readonly string[]).includes(role)))
}

function isManagedAccountStatus(status: unknown): boolean {
  return status === 'ACTIVE' || status === 'LOCKED' || status === 'SUSPENDED'
}

export function canChangeAccountAccess(roles: readonly string[], actorId: string, record: unknown): boolean {
  if (!record || typeof record !== 'object') return false
  const { user, canChangeAccess } = record as AccountAccessRecord
  return (canChangeAccess === undefined || canChangeAccess === true) && isManagedAccountStatus(user?.status) &&
    canManageAccount(roles, actorId, user, true)
}

export function canChangeAccountRoles(roles: readonly string[], actorId: string, record: unknown): boolean {
  if (!record || typeof record !== 'object') return false
  const { user } = record as AccountAccessRecord
  return user?.status === 'ACTIVE' && user.active === true && canManageAccount(roles, actorId, user)
}

export function accountAccessNotice(roles: readonly string[], actorId: string, record: unknown): AccountAccessNotice | undefined {
  if (!record || typeof record !== 'object') return
  const { user } = record as AccountAccessRecord
  if (!isAccountUser(user)) return
  if (!canManagePersonnel(roles)) return { permission: true, message: [
    'You can view this account’s sign-in and roles. Ask a staff manager or owner to review changes.',
    'Vous pouvez consulter l’accès et les rôles de ce compte. Demandez à un responsable du personnel ou à un propriétaire d’examiner les modifications.',
  ] }
  if (user.id === actorId) return { permission: true, message: [
    'Ask another authorized administrator to change your own sign-in or roles.',
    'Demandez à un autre administrateur autorisé de modifier vos droits de connexion ou vos rôles.',
  ] }
  if (!isManagedAccountStatus(user.status)) return { permission: false, message: [
    'This account’s status prevents changes to sign-in and roles.',
    'L’état de ce compte empêche de modifier ses droits de connexion et ses rôles.',
  ] }
  if (!canManageAccount(roles, actorId, user)) return { permission: true, message: [
    'Only an owner can change this administrator’s sign-in or roles.',
    'Seul un propriétaire peut modifier les droits de connexion ou les rôles de cet administrateur.',
  ] }
  if (!canChangeAccountAccess(roles, actorId, record)) {
    if (!canManageAccount(roles, actorId, user, true)) return { permission: true, message: [
      'Only an owner can change sign-in for this account.',
      'Seul un propriétaire peut modifier les droits de connexion de ce compte.',
    ] }
    return { permission: true, message: [
      'You don’t have permission to change sign-in for this account.',
      'Vous n’avez pas l’autorisation de modifier les droits de connexion de ce compte.',
    ] }
  }
  if (!canChangeAccountRoles(roles, actorId, record)) return { permission: false, message: [
    'Restore sign-in before changing roles.',
    'Rétablissez l’accès au compte avant de modifier ses rôles.',
  ] }
}

export function accountAccessShortcut(roles: readonly string[], actorId: string, record: unknown): 'suspend' | 'restore' | undefined {
  if (!canChangeAccountAccess(roles, actorId, record)) return
  const { user } = record as AccountAccessRecord
  if (typeof user?.active !== 'boolean') return
  return user.active && user.status === 'ACTIVE' ? 'suspend' : 'restore'
}
