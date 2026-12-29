import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogSvg, readCatalogExport } from '../src/catalogSvgExport.ts'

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
