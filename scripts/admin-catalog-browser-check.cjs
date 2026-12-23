/* Exercises Admin catalog navigation against a same-origin API fixture. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const puppeteer = require('puppeteer-core')

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), 'dist'))
const { encodeReference } = require(path.resolve(process.cwd(), 'src/humanReference.ts'))
const assetTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }
const shopPath = '/api/admin/web/merchants/search'
const catalogShopPath = '/api/admin/web/catalog/shops'
const listingPath = '/api/admin/web/catalog/listings'
const productPath = '/api/catalog/products'
const libraryPath = '/api/admin/web/catalog/packaged-items'
const token = 'fixture-catalog-operations'
const requests = []
const errors = []
const createdOffers = []
const assistedOffers = []
const shops = [
  { id: 'fixture-shop-north', name: 'Marché du Nord', status: 'ACTIVE', commissionRateBps: 1500, publicReference: encodeReference('MERCHANT', '000041') },
  { id: 'fixture-shop-south', name: 'Cuisine du Sud', status: 'ACTIVE', commissionRateBps: 1500, publicReference: encodeReference('MERCHANT', '000042') },
  { id: 'fixture-shop-closed', name: 'Boutique en pause', status: 'INACTIVE', commissionRateBps: 1500, publicReference: encodeReference('MERCHANT', '000049') },
]
const [north, south, closed] = shops
const products = [
  fixtureProduct('fixture-rice-north', 'Riz au poulet', north, 1800, '000043'),
  { ...fixtureProduct('fixture-rice-south', 'Riz au poulet', south, 2300, '000044'), category: 'grocery', outOfStock: true },
  fixtureProduct('fixture-archived-south', 'Ancienne recette', south, 2100, '000045', 'ARCHIVED'),
  fixtureProduct('fixture-sequo-product', 'Boîte Sequo', null, 1300, '000046'),
  fixtureProduct('fixture-unassigned-inactive', 'Produit à rattacher', null, 800, '000050', 'INACTIVE'),
]
const singlePack = fixturePack('fixture-single-water', 'Eau de source démo 500 mL', 'BOTTLE', 1)
const cartonPack = fixturePack('fixture-carton-water', 'Carton démo 12 × 500 mL', 'CARTON', 12)
const draftPack = { ...fixturePack('fixture-draft-water', 'Article de test non publié', 'BOTTLE', 1), status: 'DRAFT' }

function fixturePack(id, name, packType, packCount) {
  const imageId = 'fixture-approved-cover'
  return {
    id, name, nameFr: name, brand: 'Source Démo', variant: 'Plate · PET', status: 'PUBLISHED',
    category: 'grocery', packType, packCount, netQuantity: 500, netUnit: 'ML',
    imageUrl: `/api/catalog/packaged-items/${id}/images/${imageId}`,
    revision: 1, requirements: [], images: [{ id: imageId, status: 'APPROVED', cover: true }],
  }
}

function fixtureProduct(id, name, shop, priceCfa, sequence, status = 'ACTIVE') {
  return {
    id, name, status, priceCfa, publicReference: encodeReference('PRODUCT', sequence),
    merchantId: shop?.id ?? null, merchantName: shop?.name ?? null, merchantReference: shop?.publicReference ?? null,
    kind: 'SellerSpecific', category: 'food', bargainingEnabled: false, outOfStock: false, photoRequired: false,
    cameraVerified: false, imageUrl: null, capturedAtLabel: null, updatedAt: '2026-03-05T13:00:00Z',
  }
}

function directoryPage(items, query) {
  const page = Number(query.page ?? 0)
  const limit = Number(query.limit ?? 50)
  return { items: items.slice(page * limit, (page + 1) * limit), page, limit, hasNext: (page + 1) * limit < items.length }
}

function matches(query, ...values) {
  const term = query?.toLowerCase().trim() ?? ''
  return values.some(value => value?.toLowerCase().includes(term))
}

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
  if (!pathname.startsWith('/api/')) {
    const file = path.resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`)
    if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end()
    res.setHeader('content-type', assetTypes[path.extname(file)] || 'text/html')
    return res.end(fs.readFileSync(file))
  }

  const query = Object.fromEntries(searchParams)
  const method = req.method
  requests.push({ pathname, method, query })
  const json = (body, status = 200) => res.writeHead(status, {
    'content-type': 'application/json', 'cache-control': 'no-store',
  }).end(JSON.stringify(body))
  const packCover = [singlePack, cartonPack].find(pack => pathname === pack.imageUrl)
  if (packCover) {
    const coverFile = packCover === singlePack ? process.env.MERCHANT_FIXTURE_BOTTLE_IMAGE : process.env.MERCHANT_FIXTURE_CARTON_IMAGE
    if (coverFile) return res.writeHead(200, { 'content-type': 'image/jpeg' }).end(fs.readFileSync(coverFile))
    return res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgAB48oaiwAAAABJRU5ErkJggg==', 'base64'))
  }
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (req.headers.authorization !== `Bearer ${token}`) return json({ message: 'Fixture session missing' }, 401)
  if (pathname === '/api/auth/me') {
    return json({ id: token, displayName: 'Catalog fixture operator', active: true, roles: ['ADMIN'] })
  }
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
  if (pathname === '/api/admin/web/overview') return json({ totals: { orders: 0, merchants: shops.length } })
  if (pathname === '/api/admin/monitoring/operations') return json({})
  if (pathname === '/api/admin/web/orders') return json([])
  if (pathname === '/api/admin/web/catalog/overview') {
    const active = products.filter(product => product.status === 'ACTIVE')
    return json({
      shopCount: shops.length,
      activeShopCount: shops.filter(shop => shop.status === 'ACTIVE').length,
      listingCount: products.filter(product => product.status !== 'ARCHIVED').length,
      unassignedListingCount: products.filter(product => product.status !== 'ARCHIVED' && !product.merchantId).length,
      activeListingCount: active.length,
      availableListingCount: active.filter(product => !product.outOfStock).length,
    })
  }
  if (pathname === catalogShopPath) {
    const rows = shops.map(shop => {
      const listings = products.filter(product => product.merchantId === shop.id && product.status !== 'ARCHIVED')
      return { ...shop, listingCount: listings.length, categories: [...new Set(listings.map(product => product.category))] }
    }).filter(shop => matches(query.q, shop.name, shop.publicReference) &&
      (!query.status || (shop.status === 'ACTIVE' ? 'ACTIVE' : 'NOT_ACTIVE') === query.status) &&
      (!query.category || shop.categories.includes(query.category)))
    return json({ ...directoryPage(rows, query), total: rows.length })
  }
  if (pathname === shopPath) {
    return json(directoryPage(shops.filter(shop => matches(query.q, shop.name, shop.publicReference)), query))
  }
  const storeShop = shops.find(shop => pathname === `/api/admin/web/merchants/${shop.id}/store`)
  if (storeShop) {
    return json({
      merchantId: storeShop.id, configured: true, timezone: 'Africa/Lome', open: true, acceptingOrders: true,
      openingHours: [], temporaryExceptions: [], temporaryClosure: null, closureReason: null, openStatus: 'OPEN',
      updatedAt: '2026-03-05T13:00:00Z', canAcceptOrders: true, history: [],
    })
  }
  if (pathname === '/api/catalog/categories') return json([{ key: 'grocery', title: 'Grocery' }, { key: 'food', title: 'Food' }])
  if (pathname === '/api/admin/web/catalog/packaged-brands') return json(directoryPage([], query))
  if (pathname === libraryPath) {
    const packs = [singlePack, cartonPack, draftPack].filter(pack =>
      (!query.status || pack.status === query.status) && matches(query.q, pack.name, pack.brand))
    return json(directoryPage(packs, query))
  }
  const exactPack = [singlePack, cartonPack].find(pack => pathname === `${libraryPath}/${pack.id}`)
  if (exactPack) return json(exactPack)
  const assistedShop = shops.find(shop => pathname === `/api/admin/web/merchants/${shop.id}/catalog/offers`)
  if (assistedShop && method === 'POST') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (!body.idempotencyKey || body.merchantId || body.productLibraryItemId !== cartonPack.id) return json({ message: 'Unexpected shop or pack' }, 400)
    const offer = {
      ...fixtureProduct('fixture-assisted-carton', cartonPack.name, assistedShop, body.basePriceCfa, '000048', 'INACTIVE'),
      productLibraryItemId: cartonPack.id, outOfStock: body.outOfStock,
    }
    assistedOffers.push({ shopId: assistedShop.id, body })
    products.push(offer)
    return json(offer)
  }
  if (pathname === listingPath) {
    if (!query.q && !query.merchantId && query.unassigned !== 'true') {
      errors.push('Catalog requested a global listing without a shop or search term')
      return json({ message: 'Fixture requires a shop or product search' }, 400)
    }
    const scoped = products.filter(product =>
      (query.includeArchived === 'true' || product.status === 'ACTIVE' || (query.includeInactive === 'true' && product.status === 'INACTIVE')) &&
      (!query.merchantId || product.merchantId === query.merchantId) &&
      (query.unassigned !== 'true' || product.merchantId === null) &&
      matches(query.q, product.name, product.publicReference))
    return json(directoryPage(scoped, query))
  }
  if (pathname === productPath && method === 'GET') {
    if (!query.productId) errors.push('The selected-product editor requested the entire catalog')
    return json(products.filter(product => product.id === query.productId && (!query.merchantId || product.merchantId === query.merchantId)))
  }
  if (pathname === productPath && method === 'POST') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    const shop = shops.find(item => item.id === body.merchantId)
    if (!shop) return json({ message: 'A shop is required' }, 400)
    const offer = fixtureProduct('fixture-supported-offer', body.name, shop, body.basePriceCfa, '000047', body.status)
    products.push(offer)
    createdOffers.push(body)
    return json(offer)
  }
  const media = pathname.match(/^\/api\/admin\/web\/catalog\/products\/([^/]+)\/media$/)
  if (media) {
    const product = products.find(item => item.id === media[1])
    return product ? json({ product, history: [], approvedGenericImageUrl: null, previewDataUrl: null }) : json({}, 404)
  }
  if (/^\/api\/catalog\/products\/[^/]+\/customizations$/.test(pathname) && method === 'GET') return json([])
  if (pathname === '/api/references/resolve' && method === 'POST') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const lookup = JSON.parse(raw)
    const record = [...shops, ...products].find(item => (lookup.legacyId ? item.id : item.publicReference) === lookup.reference)
    return record ? json({ kind: lookup.kind, id: record.id, publicReference: record.publicReference }) : json({}, 404)
  }
  if (pathname === '/api/admin/web/merchants') return json(shops)
  return json({ message: 'Fixture route unavailable' }, 404)
})

const button = (page, label) => page.locator(`::-p-aria(${label}[role="button"])`)
const field = (page, label) => page.locator(`::-p-aria(${label}[role="searchbox"])`)
const waitForText = (page, text) => page.waitForFunction(value => document.body.innerText.includes(value), {}, text)
const expectNoCatalogCreate = async page => {
  for (const label of ['Create product', 'Create an offer']) {
    assert.equal(await page.$(`::-p-aria(${label}[role="button"])`), null, `Catalog must hide "${label}"`)
  }
}
const waitForApi = (page, endpoint, predicate) => page.waitForResponse(response => {
  const url = new URL(response.url())
  return response.ok() && response.request().method() === 'GET' && url.pathname === endpoint && predicate(url.searchParams)
})

async function visibleRow(page, text) {
  const row = await page.waitForFunction(value => [...document.querySelectorAll('tbody tr')]
    .find(item => item.getClientRects().length && item.textContent.includes(value)), {}, text)
  return row.asElement()
}

async function clickRow(page, text, label) {
  const row = await visibleRow(page, text)
  const control = await row.waitForSelector(`::-p-aria(${label}[role="button"])`, { visible: true })
  await control.click()
}

async function matchingRows(page, text) {
  return page.$$eval('tbody tr', (rows, value) => rows.filter(row => row.getClientRects().length && row.innerText.includes(value))
    .map(row => row.innerText), text)
}

async function verify() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    })
    const page = await browser.newPage()
    page.setDefaultTimeout(7000)
    page.on('pageerror', failure => errors.push(failure.message))
    await page.setViewport({ width: 1440, height: 900 })
    await page.setRequestInterception(true)
    page.on('request', request => void (new URL(request.url()).origin === origin ? request.continue() : request.abort()))
    await page.evaluateOnNewDocument(value => {
      localStorage.setItem('sequo_admin_language', 'en')
      sessionStorage.setItem('sequo_admin_access_token', value)
    }, token)

    await page.goto(`${origin}/#catalog`)
    await waitForText(page, 'Browse by shop')
    await visibleRow(page, north.name)
    await waitForText(page, '66.7%')
    assert.deepEqual(await page.$$eval('.catalog-metric-value', counts => counts.map(value => value.textContent)), ['3', '4', '2', '66.7%'])
    await expectNoCatalogCreate(page)
    assert.equal(requests.some(item => item.pathname === listingPath || item.pathname === productPath), false, 'Opening Catalog loads shop choices only')

    await Promise.all([
      waitForApi(page, catalogShopPath, query => query.get('status') === 'NOT_ACTIVE'),
      page.select('select[aria-label="Shop status"]', 'NOT_ACTIVE'),
    ])
    await visibleRow(page, closed.name)
    assert.deepEqual(await matchingRows(page, north.name), [])
    await Promise.all([
      waitForApi(page, catalogShopPath, query => query.get('category') === 'grocery'),
      page.select('select[aria-label="Product category"]', 'grocery'),
    ])
    await waitForText(page, 'No shops found.')
    await button(page, 'Clear filters').click()
    await visibleRow(page, north.name)

    await field(page, 'Shop name or reference').fill(south.publicReference)
    await Promise.all([
      waitForApi(page, catalogShopPath, query => query.get('q') === south.publicReference),
      button(page, 'Search').click(),
    ])
    await visibleRow(page, south.name)
    await page.waitForFunction(name => ![...document.querySelectorAll('tbody tr')]
      .some(row => row.getClientRects().length && row.innerText.includes(name)), {}, north.name)

    await Promise.all([
      waitForApi(page, listingPath, query => query.get('merchantId') === south.id),
      clickRow(page, south.name, 'View products'),
    ])
    await visibleRow(page, 'Riz au poulet')
    assert.deepEqual(await matchingRows(page, north.name), [])
    assert.deepEqual(await matchingRows(page, 'Ancienne recette'), [])

    const archiveToggle = page.locator('::-p-aria(Include inactive and archived[role="checkbox"])')
    await Promise.all([
      waitForApi(page, listingPath, query => query.get('merchantId') === south.id && query.get('includeArchived') === 'true'),
      archiveToggle.click(),
    ])
    await visibleRow(page, 'Ancienne recette')
    await expectNoCatalogCreate(page)

    await button(page, 'Find a product').click()
    await field(page, 'Product name or reference').fill('Riz au poulet')
    await Promise.all([
      waitForApi(page, listingPath, query => query.get('q') === 'Riz au poulet' && !query.has('merchantId')),
      button(page, 'Search').click(),
    ])
    await visibleRow(page, north.name)
    await visibleRow(page, south.name)
    await expectNoCatalogCreate(page)
    const rows = await matchingRows(page, 'Riz au poulet')
    assert.equal(rows.length, 2, 'Same-name products remain separate listings')
    assert.ok(rows.some(row => row.includes(north.name) && /1[\s,]?800\s*CFA/.test(row) && row.includes('Active')))
    assert.ok(rows.some(row => row.includes(south.name) && /2[\s,]?300\s*CFA/.test(row) && row.includes('Active')))
    if (process.env.CATALOG_FIXTURE_SCREENSHOT) await page.screenshot({ path: process.env.CATALOG_FIXTURE_SCREENSHOT })

    for (const product of products.slice(0, 2)) {
      await Promise.all([
        waitForApi(page, productPath, query => query.get('productId') === product.id && query.get('includeArchived') === 'true'),
        clickRow(page, product.merchantName, 'Manage'),
      ])
      await page.waitForSelector('.workspace-layer', { visible: true })
      const actionSelector = '[aria-label="Choose service action"]'
      await page.waitForSelector(actionSelector, { visible: true })
      assert.deepEqual(await page.$eval(actionSelector, element => [...element.options].map(option => option.value).filter(Boolean)), ['edit', 'archive'])
      await Promise.all([
        waitForApi(page, `/api/admin/web/catalog/products/${product.id}/media`, () => true),
        page.locator('::-p-aria(Photos and publication[role="tab"])').click(),
      ])
      await Promise.all([
        waitForApi(page, `${productPath}/${product.id}/customizations`, query => query.get('includeInactive') === 'true'),
        page.locator('::-p-aria(Product options[role="tab"])').click(),
      ])
      await page.keyboard.press('Escape')
      await page.waitForSelector('.workspace-layer', { hidden: true })
      await visibleRow(page, product.merchantName)
    }

    await field(page, 'Product name or reference').fill(products[0].publicReference)
    await Promise.all([
      waitForApi(page, listingPath, query => query.get('q') === products[0].publicReference),
      button(page, 'Search').click(),
    ])
    await page.waitForFunction(value => [...document.querySelectorAll('tbody tr')]
      .filter(row => row.getClientRects().length && row.innerText.includes(value)).length === 1, {}, 'Riz au poulet')
    await visibleRow(page, north.name)
    await button(page, 'Shops').click()
    await Promise.all([
      waitForApi(page, listingPath, query => query.get('unassigned') === 'true' && query.get('includeInactive') === 'true' && !query.has('merchantId')),
      button(page, 'Listings without a shop').click(),
    ])
    await visibleRow(page, 'Boîte Sequo')
    await visibleRow(page, 'Produit à rattacher')
    assert.deepEqual(await matchingRows(page, 'Riz au poulet'), [])
    await expectNoCatalogCreate(page)

    await button(page, 'Product Library').click()
    await waitForText(page, 'New packaged item')
    await visibleRow(page, singlePack.name)
    await page.locator('.library-filters input[type="search"]').fill('No such pack')
    await page.locator('.library-filters button[type="submit"]').click()
    await waitForText(page, 'No packaged items match these filters')
    await button(page, 'Reset filters').click()
    await visibleRow(page, singlePack.name)
    await expectNoCatalogCreate(page)

    await button(page, 'Français').click()
    await waitForText(page, 'Catalogue')
    await waitForText(page, 'Trouver un produit')
    assert.equal(await page.$eval('html', element => element.lang), 'fr')
    assert.deepEqual(requests.filter(item => item.method !== 'GET' && item.pathname !== '/api/references/resolve'), [], 'Browsing Catalog never writes data')

    await page.locator('a[href="/merchants"]').click()
    const shopRow = await page.waitForFunction(name => [...document.querySelectorAll('.merchant-row.selectable-row')]
      .find(row => row.getClientRects().length && row.textContent.includes(name)), {}, south.name)
    await shopRow.asElement().click()
    await page.waitForFunction(name => document.querySelector('.merchant-shop-detail h3')?.textContent === name, {}, south.name)
    await waitForText(page, 'Assistance boutique')
    await waitForText(page, 'Accepte les commandes')
    if (process.env.MERCHANT_SUPPORT_FIXTURE_SCREENSHOT) {
      await page.mouse.move(8, 8)
      await page.screenshot({ path: process.env.MERCHANT_SUPPORT_FIXTURE_SCREENSHOT })
    }
    await button(page, 'Créer une offre manuellement').click()
    await page.waitForSelector('.action-form', { visible: true })
    await page.waitForFunction(name => document.querySelector('.workspace-layer')?.innerText.includes(name), {}, south.name)
    assert.equal(await page.$('.action-form .reference-input'), null, 'The support form locks the selected shop')
    if (process.env.MERCHANT_OFFER_FORM_FIXTURE_SCREENSHOT) await page.screenshot({ path: process.env.MERCHANT_OFFER_FORM_FIXTURE_SCREENSHOT })
    await page.keyboard.press('Escape')
    await page.waitForSelector('.action-form', { hidden: true })
    assert.deepEqual(createdOffers, [], 'Opening and closing the support form does not create an offer')

    await button(page, 'Créer une offre manuellement').click()
    await page.locator('.action-form input[type="text"][required]').fill('Offre de test')
    await page.locator('.action-form input[type="number"]').fill('1400')
    await button(page, 'Examiner l’action').click()
    await page.waitForSelector('[role="dialog"]', { visible: true })
    assert.deepEqual(createdOffers, [], 'Reviewing the support form does not create an offer')
    await Promise.all([
      waitForApi(page, productPath, query => query.get('merchantId') === south.id && query.get('productId') === 'fixture-supported-offer'),
      button(page, 'Confirmer l’action').click(),
    ])
    await waitForText(page, 'Offre créée')
    assert.deepEqual(createdOffers, [{
      merchantId: south.id, name: 'Offre de test', kind: 'SellerSpecific', status: 'INACTIVE', basePriceCfa: 1400,
    }])
    await page.keyboard.press('Escape')
    await page.waitForSelector('.workspace-layer', { hidden: true })
    await Promise.all([
      waitForApi(page, libraryPath, query => query.get('status') === 'PUBLISHED'),
      button(page, 'Ajouter depuis le catalogue Sequo').click(),
    ])
    await waitForText(page, cartonPack.name)
    assert.equal((await page.$eval('.workspace-layer', element => element.innerText)).includes(draftPack.name), false)
    if (process.env.MERCHANT_LIBRARY_FIXTURE_SCREENSHOT) await page.screenshot({ path: process.env.MERCHANT_LIBRARY_FIXTURE_SCREENSHOT })
    const cartonChoice = await page.waitForFunction(name => [...document.querySelectorAll('.support-pack-choice')]
      .find(choice => choice.textContent.includes(name)), {}, cartonPack.name)
    await cartonChoice.asElement().click()
    await page.locator('.support-offer-form input').fill('2400')
    await page.select('.support-offer-form select', 'out-of-stock')
    await button(page, 'Vérifier l’offre').click()
    await waitForText(page, 'Confirmer l’offre inactive')
    assert.deepEqual(assistedOffers, [], 'Reviewing the exact pack does not create an offer')
    if (process.env.MERCHANT_REVIEW_FIXTURE_SCREENSHOT) await page.screenshot({ path: process.env.MERCHANT_REVIEW_FIXTURE_SCREENSHOT })
    await button(page, 'Créer l’offre inactive').click()
    await waitForText(page, 'Offre inactive créée')
    assert.equal(assistedOffers.length, 1)
    const [{ shopId, body: { idempotencyKey, ...offerFields } }] = assistedOffers
    assert.ok(idempotencyKey)
    assert.equal(shopId, south.id)
    assert.deepEqual(offerFields, { productLibraryItemId: cartonPack.id, basePriceCfa: 2400, outOfStock: true })
    await Promise.all([
      waitForApi(page, listingPath, query => query.get('merchantId') === south.id && query.get('includeArchived') === 'true'),
      button(page, 'Voir les offres de la boutique').click(),
    ])
    await visibleRow(page, cartonPack.name)
    assert.deepEqual(errors, [])
    console.log('PASS catalog browse and product library, merchant details, shop-scoped manual and exact-pack support creation, English and French')
  } finally {
    await browser?.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

verify().catch(failure => { console.error(failure); process.exitCode = 1 })
