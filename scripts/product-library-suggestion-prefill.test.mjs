import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packDraft, packWrite } from '../src/adminPackagedItems.ts'
import {
  draftFromSuggestion, draftPublicationRequirements, isSuggestionBrandConflict, suggestionBrandMatchesPath,
} from '../src/adminProductSuggestions.ts'
import { AdminRequestError } from '../src/adminErrors.ts'

const category = { key: 'grocery', title: 'Grocery' }
const family = { id: 'water-family', name: 'Water', category: category.key }
const row = {
  id: 'synthetic-water-500',
  name: 'Sample spring water',
  nameFr: 'Eau de source démo',
  brand: { name: 'Sample brand', researchId: 'research-brand', aliases: [] },
  category: category.key,
  subcategory: 'Eaux',
  familyId: family.id,
  packType: 'BOTTLE',
  packCount: 1,
  netQuantity: 500,
  netUnit: 'ML',
  variant: 'Plate',
  packagingMaterial: 'Verre',
  barcode: { value: '012345678905', level: 'SINGLE_ITEM' },
  grossWeightGrams: 520,
  aliases: [],
  completeness: 'INCOMPLETE',
  missingFields: [],
  conflictingFields: [],
  evidence: {
    identityStatus: 'EVIDENCE_BACKED',
    marketStatus: 'NOT_CHECKED',
    confirmedFields: ['name', 'nameFr', 'brand', 'packType', 'packCount', 'netQuantity', 'netUnit', 'variant', 'packagingMaterial', 'barcode'],
    marketSourceCount: 0,
    sourceCount: 1,
  },
}

function prefill(changes = {}, brand = null, families = [family]) {
  const suggestion = { ...row, ...changes }
  return draftFromSuggestion({
    datasetRevision: 'synthetic-v1',
    item: { suggestion, matches: { brand, near: [] } },
  }, [category], families)
}

test('prefills supported values without automatically selecting a live brand match', () => {
  const draft = prefill({}, { id: 'live-brand', name: 'Sample brand' })
  assert.equal(draft.brandId, '')
  assert.deepEqual(draftPublicationRequirements(draft), ['brand_identity', 'cover'])
  draft.brandId = 'live-brand'
  const body = packWrite(draft, 'synthetic-save-key')
  assert.equal(body.brandId, 'live-brand')
  assert.equal(body.nameFr, row.nameFr)
  assert.equal(body.category, category.key)
  assert.equal(body.familyId, family.id)
  assert.equal(body.subcategory, row.subcategory)
  assert.equal(body.barcode, '012345678905')
  assert.equal(body.variant, 'Plate · Verre')
  assert.equal(body.grossWeightGrams, null)
  assert.deepEqual(draftPublicationRequirements(draft), ['cover'])
})

test('leaves conflicting identity blank and keeps unconfirmed values out of the draft', () => {
  assert.deepEqual(prefill({ conflictingFields: ['identity'] }), packDraft())
  const draft = prefill({
    conflictingFields: ['netQuantity', 'barcode', 'packagingMaterial'],
    category: 'unsupported-category',
  })
  assert.equal(draft.brandId, '')
  assert.equal(draft.packType, 'BOTTLE')
  assert.equal(draft.netQuantity, '')
  assert.equal(draft.barcode, '')
  assert.equal(draft.category, '')
  assert.equal(draft.familyId, '')
  assert.equal(draft.subcategory, '')
  assert.equal(draft.variant, 'Plate')
})

test('preserves the single versus outer pack barcode distinction and validates the family category', () => {
  const draft = prefill({ packCount: 12 }, null, [{ ...family, category: 'food' }])
  assert.equal(draft.packCount, '12')
  assert.equal(draft.barcode, '')
  assert.equal(draft.familyId, '')
  assert.equal(prefill({ packCount: 12, barcode: { value: '00012345678905', level: 'OUTER_PACK' } }).barcode, '00012345678905')
})

test('distinguishes confirmed unbranded packs from unresolved brands and allows an incomplete draft', () => {
  assert.equal(prefill({ brand: null, unbranded: true }).unbranded, true)
  const draft = prefill({ brand: null, unbranded: null, missingFields: ['brand', 'packType'] })
  assert.equal(draft.unbranded, false)
  assert.equal(draft.packType, '')
  assert.equal(packWrite(draft, 'synthetic-incomplete-key').packType, null)
  assert.deepEqual(draftPublicationRequirements(draft), ['brand_identity', 'pack_type', 'cover'])
})

test('preserves the spelling and separately encodes observed aliases in live brand lookups', () => {
  const url = new URL(suggestionBrandMatchesPath("Éclat d’Ô", ['Éclat-d’O', 'Marque & Fils']), 'http://fixture.test')
  assert.equal(url.pathname, '/api/admin/web/catalog/packaged-brands/matches')
  assert.equal(url.searchParams.get('q'), "Éclat d’Ô")
  assert.equal(url.searchParams.get('alias1'), 'Éclat-d’O')
  assert.equal(url.searchParams.get('alias2'), 'Marque & Fils')
  assert(isSuggestionBrandConflict(new AdminRequestError(409, 'product_library_brand_duplicate')))
  assert(isSuggestionBrandConflict(new AdminRequestError(409, 'product_library_write_conflict')))
  assert.equal(isSuggestionBrandConflict(new AdminRequestError(403, 'product_library_brand_duplicate')), false)
})
