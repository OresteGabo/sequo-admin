export const workspaceSections = [
  'dashboard', 'live-map', 'incidents', 'users', 'merchants', 'orders', 'deliveries', 'payments', 'commissions', 'returns',
  'relay', 'settings', 'kyc-verification', 'settlements', 'catalog', 'riders', 'negotiations', 'cooperatives', 'benefits', 'notifications', 'audit',
] as const

export type SectionId = typeof workspaceSections[number]

export function isWorkspaceSection(section: string): section is SectionId {
  return (workspaceSections as readonly string[]).includes(section)
}

export function workspacePath(section: SectionId): string {
  return `/${section}`
}

export function readWorkspaceSection({ pathname, hash }: Pick<Location, 'pathname' | 'hash'>): SectionId | undefined {
  const section = pathname.replace(/^\/|\/$/g, '')
  if (isWorkspaceSection(section)) return section
  if (pathname !== '/' && pathname !== '/index.html') return

  // Recognize existing bookmarks only on the entry paths that used hash routing.
  const legacySection = hash.replace(/^#\/?/, '').split('/')[0] ?? ''
  return isWorkspaceSection(legacySection) ? legacySection : 'dashboard'
}
