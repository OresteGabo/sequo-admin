import { AdminDisplayError, AdminRequestError, displayAdminError } from './adminErrors.ts'
import { parseAdminDirectoryPage } from './adminDirectory.ts'
import { adminLanguage, t } from './adminLocale.ts'

export const packagedItemsPath = '/api/admin/web/catalog/packaged-items'
export const packagedBrandsPath = '/api/admin/web/catalog/packaged-brands'
export const packagedRequestsPath = '/api/admin/web/catalog/packaged-item-requests'
export const packagedItemsPageSize = 25
export const packStates = ['DRAFT', 'PUBLISHED', 'RETIRED'] as const
export const packForms = ['BOTTLE', 'CAN', 'BAG', 'BOX', 'JAR', 'POUCH', 'CARTON', 'TUB', 'SACHET', 'PACK', 'TIN', 'TUBE', 'OTHER'] as const
export const packUnits = ['ML', 'L', 'G', 'KG', 'UNIT'] as const
export type PackState = typeof packStates[number]
export type PackForm = typeof packForms[number]
export type PackUnit = typeof packUnits[number]

export interface PackImage {
  id: string
  status: 'PENDING' | 'APPROVED'
  imageUrl: string | null
  cover: boolean
  source?: string
  createdAt: string
}

export interface LibraryPack {
  id: string
  familyId: string | null
  category: string | null
  subcategory: string | null
  name: string | null
  nameFr: string | null
  brandId: string | null
  brand: string | null
  unbranded: boolean
  variant: string | null
  packType: PackForm | null
  netQuantity: number | null
  netUnit: PackUnit | null
  packCount: number | null
  barcode: string | null
  description: string | null
  descriptionFr: string | null
  aliases: string[]
  grossWeightGrams: number | null
  imageUrl: string | null
  imageUrls: string[]
  status: PackState
  revision: number
  packSummary: string | null
  linkedOfferCount: number
  requirements: string[]
  images: PackImage[]
  replacementItemId?: string | null
}

export interface LibraryBrand { id: string; name: string; aliases: string[]; revision: number }
export interface LibraryCategory { key: string; title: string }
export interface LibraryFamily { id: string; name: string; category: string }
export type PackFormDraft = {
  familyId: string; category: string; subcategory: string; name: string; nameFr: string
  brandId: string; unbranded: boolean; variant: string; packType: PackForm | ''
  netQuantity: string; netUnit: PackUnit | ''; packCount: string; barcode: string
  description: string; descriptionFr: string; aliases: string; grossWeightGrams: string
}
export interface PackFilters { query: string; category: string; status: string; brandId: string; missingCover: boolean; page: number }

export function packPath(itemId: string, suffix = '') {
  return `${packagedItemsPath}/${encodeURIComponent(itemId)}${suffix}`
}

export function packSearch(filters: PackFilters, limit = packagedItemsPageSize) {
  const query = new URLSearchParams({ page: String(filters.page), limit: String(limit) })
  if (filters.query.trim()) query.set('q', filters.query.trim())
  if (filters.status) query.set('status', filters.status)
  if (filters.category) query.set('category', filters.category)
  if (filters.brandId) query.set('brandId', filters.brandId)
  if (filters.missingCover) query.set('missingCover', 'true')
  return `${packagedItemsPath}?${query}`
}

export function libraryPage<T>(response: unknown, page: number, limit = packagedItemsPageSize) {
  const result = response as { hasMore?: boolean; hasNext?: boolean } | null
  return parseAdminDirectoryPage<T>(result && { ...result, hasNext: result.hasMore ?? result.hasNext }, page, limit)
}

export function libraryPack(response: unknown, id?: string): LibraryPack {
  const item = response as Partial<LibraryPack> | null
  if (!item || typeof item.id !== 'string' || (id && item.id !== id) || !item.id ||
    !packStates.some(state => state === item.status) || !Number.isSafeInteger(item.revision) ||
    !Array.isArray(item.requirements) || !Array.isArray(item.images)) {
    throw new AdminDisplayError('This packaged item could not be read. Refresh before editing.', 'Cet article emballé est illisible. Actualisez avant de le modifier.')
  }
  return item as LibraryPack
}

export function packDraft(item?: LibraryPack): PackFormDraft {
  return {
    familyId: item?.familyId ?? '', category: item?.category ?? '', subcategory: item?.subcategory ?? '',
    name: item?.name ?? '', nameFr: item?.nameFr ?? '', brandId: item?.brandId ?? '',
    unbranded: item?.unbranded ?? false, variant: item?.variant ?? '', packType: item?.packType ?? '',
    netQuantity: item?.netQuantity == null ? '' : String(item.netQuantity), netUnit: item?.netUnit ?? '',
    packCount: item?.packCount == null ? '' : String(item.packCount), barcode: item?.barcode ?? '',
    description: item?.description ?? '', descriptionFr: item?.descriptionFr ?? '',
    aliases: item?.aliases?.join('\n') ?? '', grossWeightGrams: item?.grossWeightGrams == null ? '' : String(item.grossWeightGrams),
  }
}

function quantity(value: string, whole: boolean) {
  const normalized = value.trim().replace(',', '.')
  if (!normalized) return null
  const valid = whole ? /^\d+$/.test(normalized) : /^\d+(?:\.\d+)?$/.test(normalized)
  const number = Number(normalized)
  if (!valid || !Number.isFinite(number) || number <= 0 || (whole && !Number.isSafeInteger(number))) {
    throw whole
      ? new AdminDisplayError('Enter a positive whole number of units.', 'Saisissez un nombre entier positif d’unités.')
      : new AdminDisplayError('Enter a positive amount per unit.', 'Saisissez une quantité positive par unité.')
  }
  return number
}

export function packWrite(draft: PackFormDraft, key: string, edit?: { reason: string; revision: number }) {
  const nullable = (v: string) => v.trim() || null
  const name = nullable(draft.name) ?? nullable(draft.nameFr)
  if (!name) throw new AdminDisplayError('Enter a product title.', 'Saisissez un nom de produit.')
  const netQuantity = quantity(draft.netQuantity, draft.netUnit === 'UNIT')
  const packCount = quantity(draft.packCount, true)
  const grossWeightGrams = quantity(draft.grossWeightGrams, true)
  if (netQuantity != null && (netQuantity > 1_000_000 || /[.,]\d{7,}/.test(draft.netQuantity.replace(/0+$/, '')))) {
    throw new AdminDisplayError('Enter a net amount up to 1,000,000 with at most six decimal places.', 'Saisissez une quantité nette de 1 000 000 au plus, avec six décimales maximum.')
  }
  if (packCount != null && packCount > 1_000) throw new AdminDisplayError('Enter at most 1,000 items per pack.', 'Saisissez au plus 1 000 articles par lot.')
  if (grossWeightGrams != null && grossWeightGrams > 1_000_000) throw new AdminDisplayError('Enter a gross weight up to 1,000,000 g.', 'Saisissez un poids brut de 1 000 000 g au maximum.')
  const barcode = nullable(draft.barcode)
  if (barcode && !validLibraryBarcode(barcode)) throw new AdminDisplayError('Enter a valid 8-, 12-, 13- or 14-digit GTIN.', 'Saisissez un GTIN valide de 8, 12, 13 ou 14 chiffres.')
  return {
    familyId: nullable(draft.familyId), category: nullable(draft.category), subcategory: nullable(draft.subcategory),
    name, nameFr: nullable(draft.nameFr), brandId: draft.unbranded ? null : nullable(draft.brandId),
    unbranded: draft.unbranded, variant: nullable(draft.variant), packType: draft.packType || null,
    netQuantity, netUnit: draft.netUnit || null, packCount, barcode,
    description: nullable(draft.description), descriptionFr: nullable(draft.descriptionFr),
    aliases: libraryAliases(draft.aliases), grossWeightGrams,
    idempotencyKey: key, ...(edit ? { reason: edit.reason.trim(), expectedRevision: edit.revision } : {}),
  }
}

export function libraryBrandWrite(name: string, aliases: string, key: string, edit?: { reason: string; revision: number }) {
  return {
    name: name.trim(), aliases: libraryAliases(aliases), idempotencyKey: key,
    ...(edit ? { reason: edit.reason.trim(), expectedRevision: edit.revision } : {}),
  }
}

export function validLibraryBarcode(code: string) {
  if (![8, 12, 13, 14].includes(code.length) || !/^\d+$/.test(code) || /^0+$/.test(code)) return false
  const total = [...code.slice(0, -1)].reverse().reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - total % 10) % 10 === Number(code.at(-1))
}

export function libraryAliases(value: string) {
  const aliases = [...new Set(value.split(/\r?\n/).map(entry => entry.trim()).filter(Boolean))]
  if (aliases.length > 15 || aliases.some(alias => alias.length > 120 || !/[\p{L}\p{N}]/u.test(alias))) {
    throw new AdminDisplayError('Use up to 15 aliases of 120 characters, each containing a letter or number.', 'Saisissez jusqu’à 15 alias de 120 caractères, chacun contenant une lettre ou un chiffre.')
  }
  return aliases
}

export function packTitle(item: Pick<LibraryPack, 'name' | 'nameFr'>) {
  return t(item.name || item.nameFr || '', item.nameFr || item.name || '') || t('Unnamed draft', 'Brouillon sans nom')
}

export function packStateLabel(status: PackState) {
  return status === 'PUBLISHED' ? t('Published', 'Publié') : status === 'RETIRED' ? t('Retired', 'Retiré') : t('Draft', 'Brouillon')
}

export function packBrand(item: LibraryPack) {
  return item.unbranded ? t('Unbranded', 'Sans marque') : item.brand || t('Brand not set', 'Marque non renseignée')
}

export const unitLabel: Record<PackUnit, string> = { ML: 'mL', L: 'L', G: 'g', KG: 'kg', UNIT: 'u' }
const forms: Record<PackForm, readonly [string, string, string, string]> = {
  BOTTLE: ['Bottle', 'Bouteille', 'bottles', 'bouteilles'], CAN: ['Can', 'Canette', 'cans', 'canettes'],
  BAG: ['Bag', 'Sac', 'bags', 'sacs'], BOX: ['Box', 'Boîte', 'boxes', 'boîtes'], JAR: ['Jar', 'Bocal', 'jars', 'bocaux'],
  POUCH: ['Pouch', 'Pochette', 'pouches', 'pochettes'], CARTON: ['Carton', 'Carton', 'cartons', 'cartons'],
  TUB: ['Tub', 'Pot', 'tubs', 'pots'], SACHET: ['Sachet', 'Sachet', 'sachets', 'sachets'],
  PACK: ['Pack', 'Lot', 'packs', 'lots'], TIN: ['Tin', 'Boîte métallique', 'tins', 'boîtes métalliques'],
  TUBE: ['Tube', 'Tube', 'tubes', 'tubes'], OTHER: ['Other', 'Autre', 'units', 'unités'],
}
export function packFormLabel(type: PackForm) { return t(forms[type][0], forms[type][1]) }

export function displayPackSummary(form: Pick<PackFormDraft, 'packCount' | 'netQuantity' | 'netUnit' | 'packType'>) {
  const count = Number(form.packCount)
  const net = Number(form.netQuantity.replace(',', '.'))
  const localized = (n: number) => new Intl.NumberFormat(adminLanguage.value, { maximumFractionDigits: 6 }).format(n)
  const packForm = form.packType ? forms[form.packType] : null
  const amount = net > 0 && form.netUnit ? `${localized(net)} ${unitLabel[form.netUnit]}` : ''
  if (count > 1 && amount && (form.packType === 'CARTON' || form.packType === 'BOX' || form.packType === 'PACK')) {
    return `${localized(count)} × ${amount} · ${packFormLabel(form.packType)}`
  }
  const formLabel = packForm ? count === 1 ? t(packForm[0], packForm[1]) : t(packForm[2], packForm[3]) : ''
  return [count > 0 && amount ? `${localized(count)} × ${amount}` : amount || (count > 0 ? localized(count) : ''), formLabel].filter(Boolean).join(' ')
}

export function publishRequirement(code: string) {
  const requirements: Record<string, readonly [string, string]> = {
    name: ['Add a product title.', 'Ajoutez un nom de produit.'],
    title: ['Add a product title.', 'Ajoutez un nom de produit.'],
    family: ['Select the product family.', 'Sélectionnez la famille de produits.'],
    category: ['Select the category.', 'Sélectionnez la catégorie.'],
    subcategory: ['Enter the subcategory.', 'Saisissez la sous-catégorie.'],
    brand: ['Select a brand or mark the item unbranded.', 'Sélectionnez une marque ou indiquez que l’article est sans marque.'],
    pack: ['Complete the package form, quantity, unit and count.', 'Renseignez le type d’emballage, la quantité, l’unité et le nombre.'],
    brand_identity: ['Select a brand or mark the item unbranded.', 'Sélectionnez une marque ou indiquez que l’article est sans marque.'],
    pack_type: ['Select the type of packaging.', 'Sélectionnez le type d’emballage.'],
    net_content: ['Enter the net amount and unit for one item.', 'Saisissez la quantité nette et l’unité d’un article.'],
    pack_count: ['Enter the number of items in the selling pack.', 'Saisissez le nombre d’articles dans le lot vendu.'],
    cover: ['Approve a cover image for this exact pack.', 'Approuvez une photo de couverture pour cet emballage précis.'],
  }
  const key = code.toLowerCase().replace(/^missing_/, '').replace(/_required$/, '').replace(/^approved_/, '')
  const entry = requirements[key]
  return entry ? t(...entry) : t('Review the required product details and approved cover.', 'Vérifiez les données obligatoires et la photo de couverture approuvée.')
}

export function libraryError(cause: unknown, fallback: string) {
  if (cause instanceof AdminRequestError) {
    if (cause.code === 'product_library_brand_duplicate') {
      return t('An existing brand already uses this name or alias. Select that brand from the list.',
        'Une marque utilise déjà ce nom ou cet alias. Sélectionnez-la dans la liste.')
    }
    if (cause.code?.includes('duplicate') || cause.code?.includes('barcode_conflict')) {
      return t('An existing item has the same pack or barcode. Compare it before continuing.', 'Un article existant a le même conditionnement ou code-barres. Comparez les fiches avant de continuer.')
    }
    if (cause.code === 'product_library_identity_locked') {
      return t('Create a separate item for a different exact pack.', 'Créez un article distinct pour un conditionnement différent.')
    }
    if (cause.code === 'product_library_incomplete') {
      return t('Complete the required fields and approve the cover before publishing.', 'Renseignez les champs obligatoires et approuvez la couverture avant de publier.')
    }
    if (cause.code?.includes('stale') || cause.status === 412) {
      return t('This item changed on the server. Review the saved version before retrying. Your changes are still here.', 'Cet article a changé sur le serveur. Vérifiez la version enregistrée avant de réessayer. Vos modifications sont toujours présentes.')
    }
    if (cause.code?.includes('image') && cause.status === 400) {
      return t('Check the image and its approval details, then try again.', 'Vérifiez l’image et ses informations d’approbation, puis réessayez.')
    }
  }
  return displayAdminError(cause, fallback)
}
