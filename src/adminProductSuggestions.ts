import { AdminRequestError } from './adminErrors.ts'
import {
  packDraft, packagedBrandsPath, packagedItemsPath, packForms, packUnits, validLibraryBarcode,
  type LibraryCategory, type LibraryFamily, type PackForm, type PackFormDraft, type PackState, type PackUnit,
} from './adminPackagedItems.ts'

export interface SuggestionBrand {
  researchId: string
  name: string
  aliases: string[]
}

export interface SuggestionBrandCandidate {
  id: string
  name: string
  aliases: string[]
  reason: 'CANONICAL' | 'ALIAS' | 'SIMILAR'
}

export interface SuggestionBrandMatches {
  items: SuggestionBrandCandidate[]
  hasMore: boolean
}

export function suggestionBrandMatchesPath(name: string, aliases: readonly string[]) {
  const params = new URLSearchParams({ q: name, limit: '12' })
  aliases.forEach((alias, index) => params.set(`alias${index + 1}`, alias))
  return `${packagedBrandsPath}/matches?${params}`
}

export function isSuggestionBrandConflict(error: unknown) {
  return error instanceof AdminRequestError && error.status === 409 &&
    (error.code === 'product_library_brand_duplicate' || error.code === 'product_library_write_conflict')
}

export type SuggestionCompleteness = 'COMPLETE' | 'INCOMPLETE' | 'NEEDS_REVIEW'

export interface ProductLibrarySuggestion {
  id: string
  name: string
  nameFr?: string | null
  nameEn?: string | null
  brand?: SuggestionBrand | null
  unbranded?: boolean | null
  category?: string | null
  subcategory?: string | null
  familyId?: string | null
  variant?: string | null
  packagingMaterial?: string | null
  packType?: PackForm | null
  netQuantity?: number | null
  netUnit?: PackUnit | null
  packCount?: number | null
  barcode?: { value: string; level: 'SINGLE_ITEM' | 'OUTER_PACK' } | null
  aliases: string[]
  grossWeightGrams?: number | null
  completeness: SuggestionCompleteness
  evidence: {
    identityStatus: 'LEAD' | 'EVIDENCE_BACKED' | 'NEEDS_REVIEW'
    marketStatus: 'NOT_CHECKED' | 'EVIDENCED' | 'INCONCLUSIVE'
    confirmedFields: string[]
    marketSourceCount: number
    sourceCount: number
  }
  missingFields: string[]
  conflictingFields: string[]
}

export interface SuggestionItemMatch {
  id: string
  name: string
  status: PackState
  revision: number
  reason: 'VERIFIED_BARCODE' | 'EXACT_PACK' | 'BARCODE_CONFLICT' | 'SIMILAR_PACK'
}

export interface SuggestionResult {
  suggestion: ProductLibrarySuggestion
  matches: { brand?: { id: string; name: string } | null; exact?: SuggestionItemMatch | null; near: SuggestionItemMatch[] }
}

export interface SuggestionPage {
  datasetRevision: string | null
  items: SuggestionResult[]
  page: number
  limit: number
  hasMore: boolean
}

export interface SuggestionSelection {
  datasetRevision: string
  item: SuggestionResult
}

const suggestionsPath = `${packagedItemsPath}/suggestions`

export function suggestionSearch(query: string, page = 0) {
  return `${suggestionsPath}?${new URLSearchParams({ q: query.trim(), page: String(page), limit: '12' })}`
}

export function suggestionDetailPath(id: string, datasetRevision: string) {
  return `${suggestionsPath}/${encodeURIComponent(id)}?${new URLSearchParams({ datasetRevision })}`
}

export function isStaleSuggestion(error: unknown) {
  return error instanceof AdminRequestError && [
    'product_library_suggestion_stale', 'product_library_suggestion_withdrawn', 'product_library_suggestion_not_found',
  ].some(code => code === error.code)
}

const brandFields = ['brand', 'brandStatus', 'brandId', 'unbranded']

function canPrefill(row: ProductLibrarySuggestion, ...fields: string[]) {
  return !row.conflictingFields.includes('identity') &&
    !fields.some(field => row.conflictingFields.includes(field) || row.missingFields.includes(field))
}

function confirmed(row: ProductLibrarySuggestion, ...fields: string[]) {
  return canPrefill(row, ...fields) && fields.some(field => row.evidence.confirmedFields.includes(field))
}

export function suggestionBrand(row: ProductLibrarySuggestion) {
  return row.unbranded !== true && confirmed(row, ...brandFields) ? row.brand ?? null : null
}

export function draftFromSuggestion(
  selection: SuggestionSelection,
  categories: readonly LibraryCategory[],
  families: readonly LibraryFamily[],
): PackFormDraft {
  const { suggestion: row } = selection.item
  const draft = packDraft()
  if (confirmed(row, 'nameEn') && row.nameEn) draft.name = row.nameEn
  else if (confirmed(row, 'name')) draft.name = row.name
  if (confirmed(row, 'nameFr')) draft.nameFr = row.nameFr ?? ''
  if (row.unbranded === true && confirmed(row, ...brandFields)) draft.unbranded = true
  if (confirmed(row, 'variant') && row.variant && row.variant.length <= 100) draft.variant = row.variant
  // The write API represents material distinctions in the variant.
  const material = row.packagingMaterial?.trim()
  if (material && confirmed(row, 'packagingMaterial') && canPrefill(row, 'variant') &&
      !draft.variant.toLocaleLowerCase().includes(material.toLocaleLowerCase())) {
    const variant = [draft.variant, material].filter(Boolean).join(' · ')
    if (variant.length <= 100) draft.variant = variant
  }
  if (row.category && canPrefill(row, 'category') && categories.some(category => category.key === row.category)) {
    draft.category = row.category
    if (row.subcategory && row.subcategory.length <= 100 && canPrefill(row, 'subcategory')) {
      draft.subcategory = row.subcategory
    }
    if (canPrefill(row, 'familyId') && families.some(family => family.id === row.familyId && family.category === draft.category)) {
      draft.familyId = row.familyId ?? ''
    }
  }
  if (row.packType && confirmed(row, 'packType') && packForms.includes(row.packType)) draft.packType = row.packType
  if (row.netUnit && confirmed(row, 'netUnit') && packUnits.includes(row.netUnit)) draft.netUnit = row.netUnit
  if (row.netQuantity != null && confirmed(row, 'netQuantity') && row.netQuantity > 0) draft.netQuantity = String(row.netQuantity)
  if (row.packCount != null && confirmed(row, 'packCount') && Number.isSafeInteger(row.packCount) && row.packCount > 0) {
    draft.packCount = String(row.packCount)
  }
  const barcode = row.barcode
  const packCount = Number(draft.packCount)
  if (barcode && confirmed(row, 'barcode') && canPrefill(row, 'barcode.level') && validLibraryBarcode(barcode.value) &&
      ((barcode.level === 'SINGLE_ITEM' && packCount === 1) || (barcode.level === 'OUTER_PACK' && packCount > 1))) {
    draft.barcode = barcode.value
  }
  if (confirmed(row, 'aliases')) draft.aliases = row.aliases.join('\n')
  if (row.grossWeightGrams != null && confirmed(row, 'grossWeightGrams') &&
      Number.isSafeInteger(row.grossWeightGrams) && row.grossWeightGrams > 0) {
    draft.grossWeightGrams = String(row.grossWeightGrams)
  }
  return draft
}

export function draftPublicationRequirements(draft: PackFormDraft): string[] {
  return [
    ...(!draft.name.trim() && !draft.nameFr.trim() ? ['name'] : []),
    ...(!draft.category ? ['category'] : []),
    ...(!draft.subcategory.trim() ? ['subcategory'] : []),
    ...(!draft.familyId ? ['family'] : []),
    ...(!draft.brandId && !draft.unbranded ? ['brand_identity'] : []),
    ...(!draft.packType ? ['pack_type'] : []),
    ...(!draft.netUnit || !(Number(draft.netQuantity.replace(',', '.')) > 0) ? ['net_content'] : []),
    ...(!(Number(draft.packCount) > 0) ? ['pack_count'] : []),
    'cover',
  ]
}
