export type AdminDirectoryPage<T> = {
  items: T[]
  page: number
  limit: number
  hasNext: boolean
}

export async function readAdminDirectory<T>(
  directory: 'users' | 'merchants',
  filters: { query: string; page: number; role?: string },
  request: (path: string) => Promise<unknown>,
): Promise<AdminDirectoryPage<T>> {
  const search = new URLSearchParams({ page: String(filters.page), limit: '50' })
  if (filters.query.trim()) search.set('q', filters.query.trim())
  if (directory === 'users' && filters.role && filters.role !== 'ALL') search.set('role', filters.role)
  const response = await request(`/api/admin/web/${directory}/search?${search}`)
  const result = response as Partial<AdminDirectoryPage<T>> | null
  if (!result || result.page !== filters.page || result.limit !== 50 || typeof result.hasNext !== 'boolean' ||
      !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' ||
        !('id' in item) || typeof item.id !== 'string' || !item.id)) {
    throw new Error('The server returned an invalid directory page.')
  }
  return result as AdminDirectoryPage<T>
}
