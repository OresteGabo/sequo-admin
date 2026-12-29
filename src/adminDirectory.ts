import { AdminDisplayError } from './adminErrors.ts'

export const userDirectoryRoles = [
  'CUSTOMER',
  'COURIER',
  'MERCHANT_OWNER',
  'MERCHANT_STAFF',
  'RELAY_PARTNER',
  'SUPPORT_AGENT',
  'ADMIN',
  'STAFF_MANAGER',
  'SUPER_ADMIN',
] as const
export type RoleCode = typeof userDirectoryRoles[number]
export const userGroups = ['all', 'customers', 'relay', 'merchants', 'admins'] as const
export type UserGroup = typeof userGroups[number]
export type UserStateFilter = 'all' | 'active' | 'inactive' | 'pending' | 'locked' | 'suspended' | 'deleted'
export type UserDirectoryCounts = Record<UserGroup, number>
export type AdminUserRow = {
  id: string
  email?: string | null
  phoneNumber?: string | null
  displayName?: string | null
  publicReference?: string | null
  provider?: string | null
  status: string
  active: boolean
  roles: readonly string[]
}

export type DirectoryFilters = {
  query: string
  page: number
  role?: string
  group?: UserGroup
  state?: UserStateFilter
  includeCounts?: boolean
}

export type AdminDirectoryPage<T> = {
  items: T[]
  page: number
  limit: number
  hasNext: boolean
  counts?: UserDirectoryCounts
}

export async function readAdminDirectory<T>(
  directory: 'users' | 'merchants',
  filters: DirectoryFilters,
  request: (path: string) => Promise<unknown>,
): Promise<AdminDirectoryPage<T>> {
  const search = new URLSearchParams({ page: String(filters.page), limit: '50' })
  if (filters.query.trim()) search.set('q', filters.query.trim())
  if (directory === 'users') {
    if (filters.role && filters.role !== 'ALL') search.set('role', filters.role)
    if (filters.group && filters.group !== 'all') search.set('group', filters.group)
    if (filters.state && filters.state !== 'all') search.set('state', filters.state)
    if (filters.includeCounts) search.set('includeCounts', 'true')
  }
  const response = await request(`/api/admin/web/${directory}/search?${search}`)
  const result = parseAdminDirectoryPage<T>(response, filters.page, 50)
  if (directory === 'users' && filters.includeCounts && (search.has('group') || search.has('state')) && !result.counts) {
    throw new AdminDisplayError(
      'This directory filter is unavailable until the API is updated.',
      'Ce filtre sera disponible après la mise à jour de l’API.',
    )
  }
  return result
}

export function parseAdminDirectoryPage<T>(response: unknown, page: number, limit: number): AdminDirectoryPage<T> {
  const result = response as Partial<AdminDirectoryPage<T>> | null
  if (!result || result.page !== page || result.limit !== limit || typeof result.hasNext !== 'boolean' ||
      !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' ||
        !('id' in item) || typeof item.id !== 'string' || !item.id)) {
    throw new Error('The server returned an invalid directory page.')
  }
  const counts = result.counts
  if (counts && userGroups.every(group => Number.isSafeInteger(counts[group]) && counts[group] >= 0)) {
    return { ...result, counts } as AdminDirectoryPage<T>
  }
  const { counts: _, ...pageData } = result
  return pageData as AdminDirectoryPage<T>
}
