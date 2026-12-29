import { formatAdminCode } from './adminControlCopy'
import { adminLanguage, t } from './adminLocale'
import type { AdminUserRow } from './adminDirectory'
import { workspaceText } from './workspaceFrench'

export function userDisplayName(user: AdminUserRow): string {
  return user.displayName?.trim() || user.email || user.phoneNumber || t('Unnamed user', 'Utilisateur sans nom')
}

export function userInitials(user: AdminUserRow): string {
  return user.displayName?.trim().split(/\s+/u).slice(0, 2)
    .map(word => [...word][0]?.toLocaleUpperCase(adminLanguage.value)).join('') || ''
}

const roleLabels = new Map<string, readonly [string, string]>([
  ['RELAY_PARTNER', ['Relay operator', 'Opérateur de point relais']],
  ['SUPPORT_AGENT', ['Legacy support (read only)', 'Ancien support (lecture seule)']],
  ['ADMIN', ['Operations (support included)', 'Opérations (support inclus)']],
  ['STAFF_MANAGER', ['Staff manager', 'Responsable du personnel']],
  ['SUPER_ADMIN', ['Owner', 'Propriétaire']],
] as const)

export function userRoleLabel(role: string): string {
  const label = roleLabels.get(role)
  return label ? t(...label) : formatAdminCode(role, adminLanguage.value)
}

export function userState(user: AdminUserRow): { label: string; tone: string } {
  switch (user.status) {
    case 'ACTIVE': return user.active
      ? { label: workspaceText('Active'), tone: 'positive' }
      : { label: workspaceText('Inactive'), tone: 'warning' }
    case 'LOCKED': return { label: t('Locked', 'Verrouillé'), tone: 'warning' }
    case 'SUSPENDED': return { label: t('Suspended', 'Suspendu'), tone: 'negative' }
    case 'DELETED': return { label: t('Deleted', 'Supprimé'), tone: 'negative' }
    case 'PENDING': return { label: t('Pending', 'En attente'), tone: 'warning' }
    default: return { label: t('Status unavailable', 'Statut indisponible'), tone: 'neutral' }
  }
}
