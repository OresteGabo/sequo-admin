import { parseAdminDirectoryPage, type AdminDirectoryPage } from './adminDirectory.ts'
import { t } from './adminLocale.ts'

export type CatalogOverview = {
  shopCount: number
  activeShopCount: number
  listingCount: number
  unassignedListingCount: number
  activeListingCount: number
  availableListingCount: number
}

export type CatalogShop = {
  id: string
  name: string
  status: string
  publicReference?: string | null
  supportReference?: string | null
  listingCount?: number
  categories?: string[]
}

export type CatalogShopStatus = '' | 'ACTIVE' | 'NOT_ACTIVE'
export type CatalogShopFilters = { query: string; status: CatalogShopStatus; category: string; page: number }
export type CatalogShopPage = AdminDirectoryPage<CatalogShop> & { total: number }

export const catalogShopPageSize = 20

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function parseCatalogOverview(response: unknown): CatalogOverview {
  const counts = response as Partial<CatalogOverview> | null
  if (!counts || !isCount(counts.shopCount) || !isCount(counts.activeShopCount) ||
      !isCount(counts.listingCount) || !isCount(counts.unassignedListingCount) ||
      !isCount(counts.activeListingCount) || !isCount(counts.availableListingCount) ||
      counts.activeShopCount > counts.shopCount || counts.unassignedListingCount > counts.listingCount ||
      counts.activeListingCount > counts.listingCount || counts.availableListingCount > counts.activeListingCount) {
    throw new Error('Invalid catalog overview')
  }
  return counts as CatalogOverview
}

export function catalogShopPath(filters: CatalogShopFilters) {
  const query = new URLSearchParams({ page: String(filters.page), limit: String(catalogShopPageSize) })
  if (filters.query) query.set('q', filters.query)
  if (filters.status) query.set('status', filters.status)
  if (filters.category) query.set('category', filters.category)
  return `/api/admin/web/catalog/shops?${query}`
}

export function parseCatalogShopPage(response: unknown, page: number): CatalogShopPage {
  const result = parseAdminDirectoryPage<CatalogShop>(response, page, catalogShopPageSize)
  const { total } = response as { total?: number }
  if (!isCount(total) || total < result.items.length ||
      result.items.some(shop => typeof shop.name !== 'string' || typeof shop.status !== 'string' ||
        !isCount(shop.listingCount) || !Array.isArray(shop.categories) ||
        shop.categories.some(category => typeof category !== 'string' || !category))) {
    throw new Error('Invalid catalog shop page')
  }
  return { ...result, total }
}

const categoryTitles: Record<string, readonly [string, string]> = {
  food: ['Food', 'Alimentation'],
  grocery: ['Grocery', 'Épicerie'],
  fashion: ['Fashion', 'Mode et vêtements'],
  electronics: ['Electronics', 'Électronique'],
  pharmacy: ['Pharmacy', 'Pharmacie et santé'],
  home: ['Home and baby', 'Maison et bébé'],
}

export function catalogCategoryTitle(key: string, title?: string) {
  const labels = Object.hasOwn(categoryTitles, key) ? categoryTitles[key] : undefined
  return labels ? t(title || labels[0], labels[1]) : title || key
}
