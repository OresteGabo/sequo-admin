import { AdminDisplayError, AdminRequestError, appendRequestId, displayAdminError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
import type { LibraryPack } from './adminPackagedItems.ts'

export type OfferStock = '' | 'in-stock' | 'out-of-stock'

export type SupportOfferIntent = Readonly<{
  merchantId: string
  body: Readonly<{
    productLibraryItemId: string
    basePriceCfa: number
    outOfStock: boolean
    idempotencyKey: string
  }>
}>

const pathId = /^[a-z0-9][a-z0-9._:-]{0,127}$/i

export function supportOfferPrice(input: string): number | null {
  const amount = input.trim()
  const price = Number(amount)
  return /^\d+$/.test(amount) && Number.isInteger(price) && price > 0 && price <= 2_147_483_647 ? price : null
}

export function supportOfferIntent(merchantId: string, pack: LibraryPack, price: string, stock: OfferStock, key: string): SupportOfferIntent {
  const basePriceCfa = supportOfferPrice(price)
  if (!pathId.test(merchantId) || !pathId.test(pack.id) || pack.status !== 'PUBLISHED' || basePriceCfa === null ||
    (stock !== 'in-stock' && stock !== 'out-of-stock')) {
    throw new AdminDisplayError('Choose a published pack, a valid price and its stock status.', 'Choisissez un article publié, un prix valide et son état de stock.')
  }
  return { merchantId, body: { productLibraryItemId: pack.id, basePriceCfa, outOfStock: stock === 'out-of-stock', idempotencyKey: key } }
}

export function supportOfferPath(intent: SupportOfferIntent) {
  return `/api/admin/web/merchants/${encodeURIComponent(intent.merchantId)}/catalog/offers`
}

export function confirmedSupportOfferId(response: unknown, intent: SupportOfferIntent): string | null {
  if (!response || typeof response !== 'object') return null
  const offer = response as Record<string, unknown>
  const outOfStock = offer.outOfStock === undefined ? false : offer.outOfStock
  return typeof offer.id === 'string' && pathId.test(offer.id) && offer.merchantId === intent.merchantId &&
    offer.productLibraryItemId === intent.body.productLibraryItemId && offer.status === 'INACTIVE' &&
    offer.priceCfa === intent.body.basePriceCfa && outOfStock === intent.body.outOfStock ? offer.id : null
}

export function supportPackCover(pack: LibraryPack, apiBaseUrl: string): string | null {
  if (pack.status !== 'PUBLISHED' || !pathId.test(pack.id)) return null
  const prefix = `/api/catalog/packaged-items/${encodeURIComponent(pack.id)}/images/`
  if (typeof pack.imageUrl !== 'string' || !pack.imageUrl.startsWith(prefix) || !pathId.test(pack.imageUrl.slice(prefix.length))) return null
  try {
    const origin = new URL(apiBaseUrl)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    if (origin.username || origin.password || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && loopback))) return null
    return new URL(`${prefix}${pack.imageUrl.slice(prefix.length)}`, origin.origin).href
  } catch {
    return null
  }
}

export function supportOfferError(error: unknown): string {
  const messages: Record<string, readonly [string, string]> = {
    catalog_library_offer_already_linked: ['This shop already has an offer for this exact pack. Review its catalog.', 'Cette boutique a déjà une offre pour ce conditionnement exact. Consultez son catalogue.'],
    catalog_library_item_unavailable: ['This pack is no longer available for new offers. Choose another published item.', 'Ce conditionnement ne peut plus être ajouté à une offre. Choisissez un autre article publié.'],
    catalog_create_conflict: ['This request differs from the original. Check the shop’s catalog before creating another offer.', 'Cette demande diffère de la demande d’origine. Vérifiez le catalogue de la boutique avant de créer une autre offre.'],
    catalog_support_merchant_unavailable: ['This shop cannot receive an offer right now. Review the shop’s status.', 'Cette boutique ne peut pas recevoir d’offre pour le moment. Vérifiez son statut.'],
    catalog_support_merchant_not_found: ['This shop could not be found. Reopen its dossier before trying again.', 'Cette boutique est introuvable. Rouvrez son dossier avant de réessayer.'],
  }
  const copy = error instanceof AdminRequestError && error.code && Object.hasOwn(messages, error.code) ? messages[error.code] : undefined
  return copy ? appendRequestId(t(...copy), error) : displayAdminError(error,
    t('The offer could not be confirmed.', 'La création de l’offre n’a pas pu être confirmée.'))
}
