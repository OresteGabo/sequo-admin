import { AdminDisplayError, AdminRequestError, displayAdminError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
import {
  libraryPage, packForms, packUnits, validLibraryBarcode,
  type LibraryPack, type PackForm, type PackUnit,
} from './adminPackagedItems.ts'

export const packagedOfferLinksPath = '/api/admin/web/catalog/packaged-offer-links'
export const offerReviewPageSize = 25

export interface ReviewOffer {
  productId: string
  merchantId: string
  merchantName: string
  productPublicReference?: string | null
  merchantPublicReference?: string | null
  revision: number
  name: string
  category?: string | null
  subcategory?: string | null
  familyId?: string | null
  priceCfa?: number | null
  outOfStock: boolean
  status: string
  productLibraryItemId?: string | null
  currentLinkId?: string | null
  packageVolumeMl?: number | null
  cameraVerified: boolean
}

export type ReviewCandidate = {
  item: LibraryPack
  decision: 'EXACT' | 'NEAR_MATCH' | 'CONFLICT'
  codes: string[]
  evidence: string[]
  retainedEvidence: string[]
  missingFacts: string[]
}

export interface ReviewPreview {
  offer: ReviewOffer
  candidates: ReviewCandidate[]
  currentLinkId?: string | null
  conflicts: string[]
  missingFacts: string[]
  hasMoreCandidates: boolean
  reviewToken?: string | null
}

type EvidenceDraft = {
  brand: string
  packType: PackForm | ''
  netQuantity: string
  netUnit: PackUnit | ''
  packCount: string
  variant: string
  barcode: string
  barcodeSource: string
  identitySource: string
}

export const unbrandedEvidence = 'unbranded'

export function emptyReviewEvidence(): EvidenceDraft {
  return { brand: '', packType: '', netQuantity: '', netUnit: '', packCount: '', variant: '', barcode: '', barcodeSource: '', identitySource: '' }
}

export function reviewEvidence(draft: EvidenceDraft) {
  const netQuantityText = draft.netQuantity.trim().replace(',', '.')
  const netQuantity = netQuantityText ? Number(netQuantityText) : undefined
  const packCount = draft.packCount.trim() ? Number(draft.packCount) : undefined
  const barcode = draft.barcode.trim() || undefined
  const barcodeSource = draft.barcodeSource.trim() || undefined
  const identitySource = draft.identitySource.trim() || undefined
  if (netQuantity !== undefined && (!/^\d+(?:\.\d{1,6})?$/.test(netQuantityText) || netQuantity <= 0 || netQuantity > 1_000_000)) {
    throw new AdminDisplayError('Enter a positive quantity with up to six decimal places.', 'Saisissez une quantité positive avec six décimales au maximum.')
  }
  if ((netQuantity === undefined) !== !draft.netUnit) {
    throw new AdminDisplayError('Enter both the net quantity and its unit.', 'Saisissez la quantité nette et son unité.')
  }
  if (packCount !== undefined && (!/^\d+$/.test(draft.packCount.trim()) || !Number.isSafeInteger(packCount) || packCount < 1 || packCount > 1000)) {
    throw new AdminDisplayError('Enter a pack count from 1 to 1,000.', 'Saisissez un nombre d’unités de 1 à 1 000.')
  }
  if (barcode && !validLibraryBarcode(barcode)) {
    throw new AdminDisplayError('Enter a valid 8-, 12-, 13- or 14-digit GTIN.', 'Saisissez un GTIN valide de 8, 12, 13 ou 14 chiffres.')
  }
  return {
    brandId: draft.brand && draft.brand !== unbrandedEvidence ? draft.brand : undefined,
    unbranded: draft.brand === unbrandedEvidence ? true : undefined,
    packType: packForms.find(form => form === draft.packType),
    netQuantity,
    netUnit: packUnits.find(unit => unit === draft.netUnit),
    packCount,
    variant: draft.variant.trim() || undefined,
    barcode,
    barcodeSource: barcode ? barcodeSource : undefined,
    identitySource,
  }
}
export type ReviewEvidence = ReturnType<typeof reviewEvidence>

export function offerReviewSearch(merchantId: string, search: string, page: number) {
  const query = new URLSearchParams({ merchantId, page: String(page), limit: String(offerReviewPageSize) })
  if (search.trim()) query.set('q', search.trim())
  return `${packagedOfferLinksPath}?${query}`
}

function unreadableReview() {
  return new AdminDisplayError('This review could not be verified. Reload the offer.', 'Impossible de vérifier ce dossier. Rechargez l’offre.')
}
function codes(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}
function revision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
function reviewOffer(value: unknown, merchantId: string, productId?: string): ReviewOffer {
  const offer = value as Partial<ReviewOffer> | null
  if (!offer || offer.merchantId !== merchantId || typeof offer.productId !== 'string' || !offer.productId ||
      (productId && offer.productId !== productId) || !revision(offer.revision) ||
      typeof offer.name !== 'string' || typeof offer.merchantName !== 'string' || typeof offer.status !== 'string' ||
      typeof offer.outOfStock !== 'boolean' || typeof offer.cameraVerified !== 'boolean') throw unreadableReview()
  return offer as ReviewOffer
}
export function reviewOfferPage(input: unknown, merchantId: string, page: number) {
  const value = input as { items?: unknown[] } | null
  if (!Array.isArray(value?.items)) throw unreadableReview()
  const items = value.items.map(item => reviewOffer(item, merchantId))
  const result = libraryPage({ ...value, items: items.map(item => ({ ...item, id: item.productId })) }, page, offerReviewPageSize)
  return { ...result, items }
}

export function readReviewPreview(input: unknown, merchantId: string, productId: string): ReviewPreview {
  const value = input as Partial<ReviewPreview> | null
  if (!value || !Array.isArray(value.candidates) || !codes(value.conflicts) || !codes(value.missingFacts) ||
      typeof value.hasMoreCandidates !== 'boolean') throw unreadableReview()
  const offer = reviewOffer(value.offer, merchantId, productId)
  if ((value.currentLinkId ?? null) !== (offer.currentLinkId ?? null)) throw unreadableReview()
  const retainedCodes = new Set(['CAMERA_EVIDENCE_PRESERVED', 'LEGACY_MEDIA_PRESERVED', 'OPTIONAL_PREPARATION_PRESERVED'])
  const candidates = value.candidates.map(candidate => {
    if (!candidate?.item || typeof candidate.item.id !== 'string' || !candidate.item.id ||
        !revision(candidate.item.revision) || !['EXACT', 'NEAR_MATCH', 'CONFLICT'].includes(candidate.decision) ||
        !codes(candidate.codes) || !codes(candidate.evidence) || !codes(candidate.missingFacts)) throw unreadableReview()
    return { ...candidate, evidence: candidate.evidence.filter(code => !retainedCodes.has(code)),
      retainedEvidence: candidate.evidence.filter(code => retainedCodes.has(code)) }
  })
  return { ...value as ReviewPreview, offer, candidates }
}

export type ReviewWrite =
  | { kind: 'approve'; body: { merchantId: string; productId: string; itemId: string; expectedOfferRevision: number; expectedItemRevision: number;
    reviewToken: string; evidence: ReviewEvidence; reason: string; idempotencyKey: string } }
  | { kind: 'reverse'; body: { merchantId: string; productId: string; linkId: string; expectedOfferRevision: number; reason: string; idempotencyKey: string } }

export function verifyReviewWrite(input: unknown, operation: ReviewWrite) {
  const result = input as { productId?: string; merchantId?: string; productLibraryItemId?: string | null;
    currentLinkId?: string | null; revision?: number; auditId?: string; action?: string } | null
  const { body, kind } = operation
  if (!result || result.productId !== body.productId || result.merchantId !== body.merchantId ||
      !result.auditId || !revision(result.revision) || result.revision <= body.expectedOfferRevision ||
      (kind === 'approve' && (result.action !== 'LINK' || result.productLibraryItemId !== body.itemId || !result.currentLinkId)) ||
      (kind === 'reverse' && (result.action !== 'REVERSE' || result.productLibraryItemId != null || result.currentLinkId != null))) {
    throw new AdminDisplayError('The response did not confirm this change. Retry to verify the original request.',
      'La réponse ne confirme pas cette modification. Réessayez pour vérifier la demande initiale.')
  }
  return result
}

export function reviewNeedsReload(cause: unknown) {
  return cause instanceof AdminRequestError && (cause.status === 404 || cause.status === 409 || cause.status === 410)
}

export function reviewWriteError(cause: unknown) {
  if (cause instanceof AdminRequestError && cause.code === 'packaged_offer_link_duplicate') {
    return t('This shop already has an offer for this pack. Refresh the review.',
      'Cette boutique propose déjà cet article emballé. Actualisez le dossier.')
  }
  if (reviewNeedsReload(cause)) return t('This offer, packaged item or preview has changed. Run a fresh preview and review it again.',
    'L’offre, l’article emballé ou l’aperçu a changé. Relancez l’aperçu et vérifiez-le à nouveau.')
  return displayAdminError(cause, t('This change could not be confirmed. Retry the original request to check its outcome.',
    'Cette modification n’a pas pu être confirmée. Réessayez la demande d’origine pour vérifier le résultat.'))
}

const reviewCopy: Record<string, [string, string]> = {
  FAMILY: ['Product family', 'Famille de produit'],
  CATEGORY: ['Category', 'Catégorie'],
  BRAND: ['Brand or confirmed unbranded status', 'Marque ou confirmation de l’absence de marque'],
  PACK_TYPE: ['Packaging type', 'Type d’emballage'],
  NET_CONTENT: ['Net quantity per unit', 'Quantité nette par unité'],
  PACK_COUNT: ['Units in the selling pack', 'Nombre d’unités dans le lot vendu'],
  VARIANT: ['Variant or formulation', 'Variante ou formulation'],
  IDENTITY_SOURCE: ['Source of verified pack details', 'Source des caractéristiques vérifiées'],
  BARCODE_SOURCE: ['Source of verified barcode', 'Source du code-barres vérifié'],
  FAMILY_MATCH: ['Same product family', 'Même famille de produit'],
  CATEGORY_MATCH: ['Same category', 'Même catégorie'],
  BARCODE_VERIFIED_MATCH: ['Verified barcode matches', 'Le code-barres vérifié correspond'],
  BRAND_MATCH: ['Same brand identity', 'Même identité de marque'],
  PACK_TYPE_MATCH: ['Same packaging type', 'Même type d’emballage'],
  NET_CONTENT_MATCH: ['Same net quantity per unit', 'Même quantité nette par unité'],
  PACK_COUNT_MATCH: ['Same number of units', 'Même nombre d’unités'],
  VARIANT_MATCH: ['Same variant or formulation', 'Même variante ou formulation'],
  NAME_MATCH: ['Similar product name', 'Nom de produit similaire'],
  REVIEWED_IDENTITY_DETAILS: ['Pack details supported by reviewed evidence', 'Caractéristiques appuyées par les justificatifs examinés'],
  CAMERA_EVIDENCE_PRESERVED: ['Seller’s camera evidence is retained', 'La photo prise par le vendeur est conservée'],
  LEGACY_MEDIA_PRESERVED: ['Existing seller photos are retained', 'Les photos existantes du vendeur sont conservées'],
  OPTIONAL_PREPARATION_PRESERVED: ['Optional preparation instructions are retained', 'Les consignes de préparation facultatives sont conservées'],
  FAMILY_MISMATCH: ['Different product family', 'Famille de produit différente'],
  CATEGORY_MISMATCH: ['Different category', 'Catégorie différente'],
  BRAND_MISMATCH: ['Different brand', 'Marque différente'],
  PACK_TYPE_MISMATCH: ['Different packaging type', 'Type d’emballage différent'],
  NET_CONTENT_MISMATCH: ['Different net quantity', 'Quantité nette différente'],
  PACK_COUNT_MISMATCH: ['Different number of units', 'Nombre d’unités différent'],
  VARIANT_MISMATCH: ['Different variant or formulation', 'Variante ou formulation différente'],
  BARCODE_MISMATCH: ['Different barcode', 'Code-barres différent'],
  AMBIGUOUS_EXACT_MATCH: ['Several packs match these details. Verify the exact selling pack and its barcode before approving.', 'Plusieurs articles correspondent à ces informations. Vérifiez le conditionnement réellement vendu et son code-barres avant toute approbation.'],
  AMBIGUOUS_BRAND: ['Brand evidence is inconsistent', 'Les éléments sur la marque sont contradictoires'],
  AMBIGUOUS_NET_CONTENT: ['Net quantity evidence is inconsistent', 'Les éléments sur la quantité nette sont contradictoires'],
  AMBIGUOUS_PACK_COUNT: ['Selling pack count is ambiguous', 'Le nombre d’unités du lot est ambigu'],
  AMBIGUOUS_PACK_TYPE: ['Packaging type is ambiguous', 'Le type d’emballage est ambigu'],
  AMBIGUOUS_VARIANT: ['Variant is ambiguous', 'La variante est ambiguë'],
  PACK_OPTIONS_CONFLICT: ['This offer has options that change the pack size or identity', 'Des options de cette offre changent le format ou l’identité de l’article'],
  REQUIRED_OPTIONS: ['This offer has required purchase options that need manual review', 'Cette offre a des options d’achat obligatoires à vérifier manuellement'],
  ITEM_UNAVAILABLE: ['The packaged item needs a published approved cover', 'L’article emballé doit être publié avec une couverture approuvée'],
  OFFER_ARCHIVED: ['This offer is archived', 'Cette offre est archivée'],
  ALREADY_LINKED: ['This offer already has a packaged item', 'Cette offre est déjà liée à un article emballé'],
  SHOP_ALREADY_OFFERS_PACK: ['This shop already has an offer for this pack', 'Cette boutique propose déjà cet article emballé'],
}
export function reviewCode(code: string) {
  const entry = reviewCopy[code]
  return entry ? t(...entry) : t('A review detail needs confirmation.', 'Un élément du dossier doit être confirmé.')
}
