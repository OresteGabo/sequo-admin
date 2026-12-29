import { parseCatalogOverview } from './adminCatalog.ts'
import type { AdminControlRequest } from './adminControls.ts'
import { AdminRequestError } from './adminErrors.ts'
import type { AdminLanguage } from './adminLocale.ts'

type CatalogExportListing = {
  reference: string
  name: string
  category: string | null
  subcategory: string | null
  shopName: string | null
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'
}

const labels = {
  en: {
    title: 'Sequo catalog listings', scope: 'Active, inactive and archived listings across all shops',
    product: 'Reference', shop: 'Shop', category: 'Category', subcategory: 'Subcategory', status: 'Status',
  },
  fr: {
    title: 'Produits du catalogue Sequo', scope: 'Offres actives, inactives et archivées de toutes les boutiques',
    product: 'Référence', shop: 'Boutique', category: 'Catégorie', subcategory: 'Sous-catégorie', status: 'État',
  },
}

export function readCatalogExport(value: unknown): CatalogExportListing[] {
  if (!Array.isArray(value) || value.some(entry => {
    if (!entry || typeof entry !== 'object') return true
    return typeof entry.reference !== 'string' || entry.reference.trim() === '' || typeof entry.name !== 'string' ||
      !['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(entry.status) ||
      [entry.category, entry.subcategory, entry.shopName].some(field => field != null && typeof field !== 'string')
  })) throw new Error('Invalid catalog export')
  return value
}

export async function fetchCatalogExport(request: AdminControlRequest): Promise<CatalogExportListing[]> {
  try {
    return readCatalogExport(await request<unknown>('/api/admin/web/catalog/export'))
  } catch (error) {
    if (!(error instanceof AdminRequestError) || error.status !== 404) throw error
  }

  // Older APIs can return a public-only catalog to callers without admin access, even with includeArchived.
  const overview = parseCatalogOverview(await request<unknown>('/api/admin/web/catalog/overview'))
  const products = await request<unknown>('/api/catalog/products?includeArchived=true')
  if (!Array.isArray(products) || (products.length === 0 && overview.listingCount > 0)) {
    throw new Error('Invalid catalog export')
  }
  return readCatalogExport(products.map((value: unknown) => {
    if (!value || typeof value !== 'object') throw new Error('Invalid catalog export')
    const product = value as Record<string, unknown>
    // Only the public catalog mapper includes an ordering capability for each product.
    if (typeof product.canAcceptOrders === 'boolean') throw new Error('Invalid catalog export')
    return {
      reference: typeof product.publicReference === 'string' && product.publicReference.trim()
        ? product.publicReference : product.id,
      name: product.name,
      category: product.category ?? null,
      subcategory: product.subcategory ?? null,
      status: product.status,
      shopName: product.merchantReference ?? null,
    }
  }))
}

// XML 1.0 disallows control characters and isolated UTF-16 surrogates.
const invalidXml = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu
const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
const escapeXml = (value: string) => value.replace(invalidXml, '�').replace(/[&<>"']/g, char => entities[char]!)
const xmlAttribute = (value: string) => escapeXml(value).replace(/[\t\r\n]/g, char => `&#${char.charCodeAt(0)};`)

function wrap(text: string): string[] {
  const characters = Array.from(text.replace(/\s+/gu, ' ').trim())
  const lines: string[] = []
  const width = 95
  for (let start = 0; start < characters.length;) {
    let end = Math.min(start + width, characters.length)
    if (end < characters.length) {
      const space = characters.lastIndexOf(' ', end)
      if (space > start) end = space
    }
    lines.push(characters.slice(start, end).join(''))
    start = end + Number(characters[end] === ' ')
  }
  return lines.length ? lines : ['—']
}

export function catalogSvg(listings: readonly CatalogExportListing[], language: AdminLanguage): string {
  const copy = labels[language]
  const width = 1300
  let top = 84
  const rows = listings.map((item, index) => {
    const nameLines = wrap(item.name)
    const classification = wrap(`${copy.category} · ${item.category?.trim() || '—'}    |    ${copy.subcategory} · ${item.subcategory?.trim() || '—'}`)
    const identity = wrap(`${copy.product} · ${item.reference}    |    ${copy.status} · ${item.status}    |    ${copy.shop} · ${item.shopName?.trim() || '—'}`)
    const lines = [...nameLines, ...classification, ...identity]
    const height = 16 + 20 * lines.length
    const fill = index % 2 === 0 ? '#ffffff' : '#f1f5f2'
    const fields = [
      ['reference', item.reference], ['name', item.name], ['category', item.category],
      ['subcategory', item.subcategory], ['status', item.status], ['shop-name', item.shopName],
    ] as const
    const metadata = fields.flatMap(([key, value]) =>
      value == null ? [] : [`data-${key}="${xmlAttribute(value)}"`]).join(' ')
    const row = [
      `<g ${metadata} transform="translate(0 ${top})">`,
      `<rect x="16" width="${width - 32}" height="${height}" rx="6" fill="${fill}"/>`,
      ...lines.map((line, position) => `<text x="30" y="${25 + 20 * position}"${position < nameLines.length ? ' font-weight="bold"' : ''}>${escapeXml(line)}</text>`),
      '</g>',
    ].join('\n')
    top += height + 5
    return row
  })
  const height = top + 12
  const count = `${listings.length} ${language === 'fr' ? 'offres' : 'listings'}`
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xml:lang="${language}" role="img" aria-labelledby="catalog-title catalog-scope">`,
    `<title id="catalog-title">${escapeXml(copy.title)}</title>`,
    `<desc id="catalog-scope">${escapeXml(copy.scope)}</desc>`,
    '<rect width="100%" height="100%" fill="#e6ece8"/>',
    '<g font-family="monospace" font-size="13" fill="#17261d">',
    `<text x="30" y="34" font-size="22" font-weight="bold">${escapeXml(copy.title)}</text>`,
    `<text x="30" y="59">${escapeXml(copy.scope)} · ${count}</text>`,
    ...rows,
    '</g>',
    '</svg>',
  ].join('\n')
}
