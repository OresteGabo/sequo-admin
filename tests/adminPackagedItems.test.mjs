import assert from 'node:assert/strict'
import test from 'node:test'
import { setAdminLanguage } from '../src/adminLocale.ts'
import { catalogCategoryOptionLabel } from '../src/adminCatalog.ts'
import {
  displayPackSummary, libraryBrandWrite, libraryError, libraryPage, packDraft, packSearch, packWrite, publishRequirement,
} from '../src/adminPackagedItems.ts'
import { AdminRequestError } from '../src/adminErrors.ts'
import { categoryGuideMatches, productLibraryCategoryGuide } from '../src/productLibraryCategoryGuide.ts'

test('brand creation omits the audit reason while edits send the reason and revision', () => {
  const name = ' Inyange '
  const aliases = ' Inyange Water\nInyange Water '
  assert.deepEqual(libraryBrandWrite(name, aliases, 'create-brand'), {
    name: 'Inyange', aliases: ['Inyange Water'], idempotencyKey: 'create-brand',
  })
  assert.deepEqual(libraryBrandWrite(name, aliases, 'edit-brand', { reason: ' Correct a spelling ', revision: 3 }), {
    name: 'Inyange', aliases: ['Inyange Water'], idempotencyKey: 'edit-brand',
    reason: 'Correct a spelling', expectedRevision: 3,
  })
})

test('pack writes preserve a leading-zero barcode and omit shop commercial fields', () => {
  const draft = { ...packDraft(), nameFr: 'Eau plate', packCount: '12', packType: 'BOTTLE',
    netUnit: 'L', netQuantity: '0,5', barcode: '012345678905', unbranded: true,
    grossWeightGrams: '6300', aliases: 'Eau\nEau\nWater' }
  const payload = packWrite(draft, 'fixture-write', { reason: ' Verified pack ', revision: 3 })
  assert.equal(payload.name, 'Eau plate')
  assert.equal(payload.barcode, '012345678905')
  assert.equal(payload.netQuantity, 0.5)
  assert.equal(payload.grossWeightGrams, 6300)
  assert.equal(payload.packCount, 12)
  assert.equal(payload.expectedRevision, 3)
  assert.equal(payload.reason, 'Verified pack')
  assert.deepEqual(payload.aliases, ['Eau', 'Water'])
  for (const key of ['priceCfa', 'stock', 'merchantId']) assert.equal(Object.hasOwn(payload, key), false)
})

test('incomplete drafts are accepted locally while malformed barcode and quantity are rejected', () => {
  const draft = { ...packDraft(), name: 'Soda' }
  const create = packWrite(draft, 'fixture-write')
  assert.equal(create.netQuantity, null)
  assert.equal(Object.hasOwn(create, 'reason'), false)
  assert.throws(() => packWrite({ ...draft, barcode: '012345678901' }, 'fixture-write'), /valid.*GTIN/)
  assert.throws(() => packWrite({ ...draft, netQuantity: '1.0000001' }, 'fixture-write'), /six decimal places/)
})

test('pack search uses independent filters and decodes the API page envelope', () => {
  const url = new URL(packSearch({ query: ' Eau ', brandId: 'brand-fixture', category: 'grocery',
    status: 'DRAFT', missingCover: true, page: 2 }), 'https://fixture.invalid')
  assert.deepEqual(Object.fromEntries(url.searchParams), { page: '2', limit: '25', q: 'Eau', status: 'DRAFT', category: 'grocery', brandId: 'brand-fixture', missingCover: 'true' })
  assert.equal(libraryPage({ items: [{ id: 'item-fixture' }], page: 2, limit: 25, hasMore: true }, 2).hasNext, true)
  assert.throws(() => libraryPage({ items: [], page: 1, limit: 25, hasMore: false }, 2), /invalid directory page/)
})

test('French summary and errors distinguish pack size, stale edits and cover readiness', () => {
  setAdminLanguage('fr')
  try {
    assert.equal(displayPackSummary({ packCount: '12', netQuantity: '0,5', netUnit: 'L', packType: 'BOTTLE' }), '12 × 0,5 L bouteilles')
    assert.match(libraryError(new AdminRequestError(409, 'product_library_stale'), 'fallback'), /Vos modifications sont toujours présentes/)
    assert.match(libraryError(new AdminRequestError(409, 'product_library_identity_duplicate'), 'fallback'), /même conditionnement/)
    assert.match(publishRequirement('APPROVED_COVER'), /photo de couverture/)
  } finally { setAdminLanguage('en') }
})

test('outer packaging describes the single selling pack in both languages', () => {
  const pack = { packCount: '12', netQuantity: '500', netUnit: 'ML' }
  setAdminLanguage('fr')
  try {
    assert.equal(displayPackSummary({ ...pack, packType: 'CARTON' }), '12 × 500 mL · Carton')
    assert.equal(displayPackSummary({ ...pack, packType: 'BOX' }), '12 × 500 mL · Boîte')
    setAdminLanguage('en')
    assert.equal(displayPackSummary({ ...pack, packType: 'BOX' }), '12 × 500 mL · Box')
    assert.equal(displayPackSummary({ ...pack, packType: 'PACK' }), '12 × 500 mL · Pack')
  } finally { setAdminLanguage('en') }
})

test('packaged-item category choices localize examples and preserve unrecognized category titles', () => {
  const present = ['food', 'grocery', 'fashion', 'footwear', 'accessories', 'electronics', 'pharmacy', 'home', 'beauty', 'bakery']
  try {
    setAdminLanguage('en')
    assert.equal(catalogCategoryOptionLabel('grocery', 'Grocery'), 'Grocery (water, rice, canned food)')
    assert.equal(catalogCategoryOptionLabel('accessories', 'Accessoires'), 'Accessories (bags, jewelry)')
    for (const key of present) assert.match(catalogCategoryOptionLabel(key), /\([^()]+, [^()]+\)$/)

    setAdminLanguage('fr')
    assert.equal(catalogCategoryOptionLabel('grocery', 'Grocery'), 'Épicerie (eau, riz, conserves)')
    assert.equal(catalogCategoryOptionLabel('footwear', 'Shoes'), 'Chaussures (baskets, sandales)')
    for (const key of present) assert.match(catalogCategoryOptionLabel(key), /\([^()]+, [^()]+\)$/)
    assert.equal(catalogCategoryOptionLabel('later', 'New category'), 'New category')
  } finally { setAdminLanguage('en') }
})

test('the category guide starts with Grocery and Food and searches shared examples without accents', () => {
  const active = [{ key: 'food', title: 'Food' }, { key: 'electronics', title: 'Electronics' },
    { key: 'grocery', title: 'Grocery' }, { key: 'new-category', title: 'New category' }]
  try {
    setAdminLanguage('fr')
    const guide = productLibraryCategoryGuide(active)
    assert.deepEqual(guide.map(entry => entry.key), ['grocery', 'food', 'electronics', 'new-category'])
    assert.equal(guide[0].examples, 'eau, riz, conserves')
    assert.equal(catalogCategoryOptionLabel('grocery', 'Grocery'), `Épicerie (${guide[0].examples})`)
    assert.equal(guide.at(-1).examples, '')
    assert.equal(guide.at(-1).title, 'New category')
    assert.equal(categoryGuideMatches('  epicerie   conserve ', guide[0].title, guide[0].examples), true)
    assert.equal(categoryGuideMatches('telephone cables', guide[2].examples), true)
    assert.equal(categoryGuideMatches('jeans', guide[2].title, guide[2].examples), false)
  } finally { setAdminLanguage('en') }
})
