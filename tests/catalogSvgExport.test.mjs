import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AdminRequestError } from '../src/adminErrors.ts'
import { catalogSvg, fetchCatalogExport, readCatalogExport } from '../src/catalogSvgExport.ts'

const listing = {
  reference: 'BZ3-EXA-MPL', name: 'Étoffe & tissu', category: 'fashion', subcategory: null,
  status: 'ACTIVE', shopName: 'Marché Sequo',
}

test('exports selectable catalog text and preserves every status, reference and uncategorized listing', () => {
  const listings = readCatalogExport([
    listing,
    { ...listing, reference: 'legacy-offer', name: 'Draft 🍍', category: null, status: 'INACTIVE', shopName: null },
    { ...listing, reference: 'archived-offer', subcategory: 'Fabrics', status: 'ARCHIVED' },
  ])
  const svg = catalogSvg(listings, 'fr')
  assert.match(svg, /xml:lang="fr"/)
  assert.match(svg, /<text[^>]+>Étoffe &amp; tissu<\/text>/)
  assert.match(svg, /<text[^>]+>Draft 🍍<\/text>/)
  assert.match(svg, /Catégorie · — \| Sous-catégorie · —/)
  assert.match(svg, /Référence · legacy-offer \| État · INACTIVE \| Boutique · —/)
  assert.match(svg, /Sous-catégorie · Fabrics/)
  assert.match(svg, /data-category="fashion" data-subcategory="Fabrics" data-status="ARCHIVED"/)
  assert.match(svg, /État · ARCHIVED/)
  assert.equal(svg.match(/data-reference=/g)?.length, 3)
})

test('escapes listing markup and replaces invalid XML controls and lone surrogates', () => {
  const svg = catalogSvg([{
    ...listing, name: 'Café <script>text</script>\u0000\uD800', category: 'legacy\tvalue', reference: '"<&\'',
  }], 'en')
  assert.match(svg, /Café &lt;script&gt;text&lt;\/script&gt;��/)
  assert.match(svg, /data-reference="&quot;&lt;&amp;&apos;"/)
  assert.match(svg, /data-category="legacy&#9;value"/)
  assert.doesNotMatch(svg, /<script|\u0000|\uD800/u)
  assert.throws(() => readCatalogExport({ items: [listing] }), /Invalid catalog export/)
  assert.throws(() => readCatalogExport([{ ...listing, category: {} }]), /Invalid catalog export/)
})

const exportPath = '/api/admin/web/catalog/export'
const overviewPath = '/api/admin/web/catalog/overview'
const legacyCatalogPath = '/api/catalog/products?includeArchived=true'

test('export falls back after a missing route and verifies admin access before reading the legacy catalog', async () => {
  const requests = []
  const { reference, shopName, ...fields } = listing
  const archived = { ...fields, status: 'ARCHIVED', id: 'legacy-id', name: 'Archived textile' }
  const exported = await fetchCatalogExport(async path => {
    requests.push(path)
    if (path === exportPath) throw new AdminRequestError(404)
    if (path === overviewPath) return {
      shopCount: 1, activeShopCount: 1, listingCount: 1, unassignedListingCount: 0,
      activeListingCount: 1, availableListingCount: 1,
    }
    assert.equal(path, legacyCatalogPath)
    return [
      { ...fields, id: 'fixture-product', publicReference: reference, merchantReference: 'SHOP-REFERENCE', detail: 'unused' },
      archived,
    ]
  })
  assert.deepEqual(requests, [exportPath, overviewPath, legacyCatalogPath])
  assert.deepEqual(exported, [
    { ...fields, reference, shopName: 'SHOP-REFERENCE' },
    { ...fields, status: 'ARCHIVED', name: archived.name, reference: archived.id, shopName: null },
  ])
})

test('export leaves primary authorization and server failures intact and stops if admin access cannot be verified', async () => {
  for (const status of [401, 403, 429, 500, 503]) {
    const problem = new AdminRequestError(status)
    const requests = []
    await assert.rejects(fetchCatalogExport(async path => {
      requests.push(path)
      throw problem
    }), error => error === problem)
    assert.deepEqual(requests, [exportPath])
  }
  const requests = []
  const forbidden = new AdminRequestError(403)
  await assert.rejects(fetchCatalogExport(async path => {
    requests.push(path)
    throw path === exportPath ? new AdminRequestError(404) : forbidden
  }), error => error === forbidden)
  assert.deepEqual(requests, [exportPath, overviewPath])
})


test('export refuses public-only and unexpectedly empty responses from the legacy catalog', async () => {
  const overview = {
    shopCount: 1, activeShopCount: 1, listingCount: 1, unassignedListingCount: 0,
    activeListingCount: 1, availableListingCount: 1,
  }
  for (const products of [
    [{ ...listing, id: 'public-item', canAcceptOrders: false }],
    [],
  ]) {
    await assert.rejects(fetchCatalogExport(async path => {
      if (path === exportPath) throw new AdminRequestError(404)
      if (path === overviewPath) return overview
      assert.equal(path, legacyCatalogPath)
      return products
    }), /Invalid catalog export/)
  }
})
