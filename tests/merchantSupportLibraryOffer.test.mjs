import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { AdminRequestError } from '../src/adminErrors.ts'
import { setAdminLanguage } from '../src/adminLocale.ts'
import {
  confirmedSupportOfferId, supportOfferError, supportOfferIntent, supportOfferPath, supportOfferPrice, supportPackCover,
} from '../src/merchantSupportLibraryOffer.ts'

const pack = { id: 'pack-water-500', status: 'PUBLISHED', imageUrl: '/api/catalog/packaged-items/pack-water-500/images/cover' }
const shop = 'fixture-shop'
const retryKey = 'test-retry-key'

function intent(stock = 'in-stock') {
  return supportOfferIntent(shop, pack, ' 475 ', stock, retryKey)
}

test('scopes the write to one shop and carries only confirmed commercial fields and the exact pack identity', () => {
  const creation = intent('out-of-stock')
  assert.equal(supportOfferPath(creation), '/api/admin/web/merchants/fixture-shop/catalog/offers')
  assert.deepEqual(creation.body, { productLibraryItemId: pack.id, basePriceCfa: 475, outOfStock: true, idempotencyKey: retryKey })
  assert.deepEqual(intent('out-of-stock'), creation)
})

test('requires a published selection, whole positive price, and explicit stock before constructing a write', () => {
  for (const value of ['', '0', '-1', '+1', '1e2', '1.2', '1,2', '2147483648']) assert.equal(supportOfferPrice(value), null)
  assert.equal(supportOfferPrice('2147483647'), 2147483647)
  assert.throws(() => intent(''))
  assert.throws(() => supportOfferIntent(shop, { ...pack, status: 'RETIRED' }, '475', 'in-stock', retryKey))
  assert.throws(() => supportOfferIntent('../wrong-shop', pack, '475', 'in-stock', retryKey))
})

test('only confirms a persisted inactive offer matching the selected shop, pack, price, and stock', () => {
  const accepted = { id: 'offer-1', merchantId: shop, productLibraryItemId: pack.id, status: 'INACTIVE', priceCfa: 475, outOfStock: false }
  assert.equal(confirmedSupportOfferId(accepted, intent()), 'offer-1')
  for (const mismatch of [{ merchantId: 'other-shop' }, { productLibraryItemId: 'other-pack' }, { status: 'ACTIVE' }, { priceCfa: 0 }, { outOfStock: true }, { outOfStock: null }]) {
    assert.equal(confirmedSupportOfferId({ ...accepted, ...mismatch }, intent()), null)
  }
  delete accepted.outOfStock
  assert.equal(confirmedSupportOfferId(accepted, intent()), 'offer-1')
  assert.equal(confirmedSupportOfferId(accepted, intent('out-of-stock')), null)
  assert.equal(confirmedSupportOfferId({ id: 'offer-1' }, intent()), null)
})

test('renders only the published pack’s exact cover on the configured API origin', () => {
  const origin = 'https://api.sequoservice.com'
  assert.equal(supportPackCover(pack, origin), origin + pack.imageUrl)
  assert.equal(supportPackCover(pack, 'http://127.0.0.1:18800'), 'http://127.0.0.1:18800' + pack.imageUrl)
  for (const bad of [34, 'https://unexpected.example/image', '/api/catalog/packaged-items/another-pack/images/cover', `${pack.imageUrl}?token=extra`]) {
    assert.equal(supportPackCover({ ...pack, imageUrl: bad }, origin), null)
  }
  assert.equal(supportPackCover({ ...pack, status: 'DRAFT' }, origin), null)
  assert.equal(supportPackCover(pack, 'http://api.sequoservice.com'), null)
})

test('duplicate and withdrawn errors are actionable in both languages', () => {
  try {
    assert.match(supportOfferError(new AdminRequestError(409, 'catalog_library_offer_already_linked')), /already has an offer/)
    setAdminLanguage('fr')
    assert.match(supportOfferError(new AdminRequestError(409, 'catalog_library_item_unavailable')), /Choisissez un autre article publié/)
  } finally {
    setAdminLanguage('en')
  }
})
