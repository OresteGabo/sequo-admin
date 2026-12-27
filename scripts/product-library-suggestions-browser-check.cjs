/* Run against a Vite LOCAL_FIXTURE build with VITE_SEQUO_API_BASE_URL explicitly empty. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright-core')

const library = '/api/admin/web/catalog/packaged-items'
const suggestions = library + '/suggestions'
const brandsPath = '/api/admin/web/catalog/packaged-brands'
const brandMatches = brandsPath + '/matches'
const token = 'fixture-product-suggestions'
const revision = 'synthetic-water-01'
const brand = { id: 'fixture-aqualume', name: 'Aqualume Démo', aliases: ['Aqua Lume'], revision: 1 }
const similarAqualume = { id: 'fixture-aqualume-reserve', name: 'Aqua-Lume Réserve', aliases: [], revision: 1 }
const similarCalune = { id: 'fixture-calune-plus', name: 'Calune Démo Plus', aliases: ['Calune Sources Plus'], revision: 1 }
const ambiguousBrands = [
  { id: 'fixture-eclat-do', name: 'Éclat d’Ô Démo', aliases: ['Éclât d-Ô'], revision: 1 },
  { id: 'fixture-eclat-clair', name: 'Éclat Clair', aliases: ['Clair Démo'], revision: 1 },
]
const family = { id: 'ref-water', name: 'Eau', category: 'grocery' }
const existing = {
  id: 'fixture-aqualume-glass', name: 'Eau de source Aqualume Démo · bouteille en verre de 500 mL',
  brandId: brand.id, brand: brand.name, familyId: family.id, category: 'grocery', subcategory: 'Eaux',
  variant: 'Plate · Verre', packType: 'BOTTLE', netQuantity: 500, netUnit: 'ML', packCount: 1,
  status: 'PUBLISHED', revision: 2, requirements: [], images: [], linkedOfferCount: 0,
}
const barCode = '012345678905'
const glassMatch = { id: existing.id, name: existing.name, status: existing.status, revision: existing.revision }
const confirmedFields = [
  'name', 'nameFr', 'nameEn', 'brand', 'familyId', 'category', 'subcategory',
  'variant', 'packagingMaterial', 'packType', 'netQuantity', 'netUnit', 'packCount',
]
const common = {
  brand: { researchId: 'demo-brand-aqualume', name: brand.name, aliases: brand.aliases },
  unbranded: false, category: 'grocery', subcategory: 'Eaux', familyId: family.id,
  variant: 'Plate', packagingMaterial: 'PET', packType: 'BOTTLE',
  netQuantity: 500, netUnit: 'ML', packCount: 1, aliases: ['Aqualume', 'eau de source', 'spring water'],
  completeness: 'INCOMPLETE', missingFields: ['grossWeightGrams', 'photoEvidence'], conflictingFields: [],
  evidence: {
    identityStatus: 'EVIDENCE_BACKED', marketStatus: 'EVIDENCED', sourceCount: 2, marketSourceCount: 1,
    confirmedFields,
  },
}

const bottle = {
  ...common, id: 'demo-water-single-500ml', name: 'Eau de source Aqualume Démo · 500 mL',
  nameFr: 'Eau de source Aqualume Démo · 500 mL', nameEn: 'Aqualume Demo spring water · 500 mL',
  brand: { ...common.brand, name: 'Aqua-Lumé', aliases: ['Aqualume Eau'] },
  barcode: { value: barCode, level: 'SINGLE_ITEM' },
  evidence: { ...common.evidence, confirmedFields: [...confirmedFields, 'barcode', 'aliases'] },
}
const carton = {
  ...common, id: 'demo-water-carton-500ml', name: 'Eau de source Aqualume Démo · carton de 12',
  nameFr: 'Eau de source Aqualume Démo · carton de 12', nameEn: 'Aqualume Demo spring water · carton of 12',
  packType: 'CARTON', packCount: 12, packagingMaterial: 'Carton', missingFields: ['barcode', ...common.missingFields],
}
const glass = {
  ...common, id: 'demo-water-glass-500ml', name: existing.name, nameFr: existing.name,
  nameEn: 'Aqualume Demo spring water · 500 mL glass bottle',
  packagingMaterial: 'Verre', variant: 'Plate · Verre', missingFields: ['barcode', ...common.missingFields],
}
const missingBrand = {
  ...carton, id: 'demo-water-missing-brand', name: 'Eau de source Calune Démo · carton de 12',
  nameFr: 'Eau de source Calune Démo · carton de 12', nameEn: 'Calune Demo spring water · carton of 12',
  brand: { researchId: 'demo-brand-calune', name: 'Calune Démo', aliases: ['Calune Sources'] },
  aliases: ['Calune', 'eau de source', 'spring water'],
}
const ambiguous = {
  ...bottle, id: 'demo-water-brand-ambiguous', name: 'Eau plate Éclat d’Ô Démo',
  nameFr: 'Eau plate Éclat d’Ô Démo', nameEn: 'Éclat d’Ô Demo still water', aliases: ['Éclat Demo'],
  brand: { researchId: 'demo-brand-eclat', name: 'Éclat d’Ô Démo', aliases: ['Éclat Clair'] },
  barcode: null, evidence: common.evidence,
}
const race = {
  ...carton, id: 'demo-water-brand-race', name: 'Carton d’eau Soléa Démo',
  nameFr: 'Carton d’eau Soléa Démo', nameEn: 'Soléa Demo spring water carton', aliases: ['Solea Demo'],
  brand: { researchId: 'demo-brand-solea', name: 'Soléa Démo', aliases: ['Source Solea', 'Sol Ea'] },
}
const noBrandEvidence = { ...common.evidence, confirmedFields: confirmedFields.filter(key => key !== 'brand') }
const productUnknownBrand = {
  ...carton, id: 'demo-water-brand-unknown', name: 'Carton à marque inconnue',
  nameFr: 'Carton à marque inconnue', nameEn: 'Carton with unknown maker', aliases: [],
  brand: null, unbranded: null, evidence: noBrandEvidence, missingFields: ['brand'],
}
const productUnbranded = {
  ...productUnknownBrand, id: 'demo-water-no-brand', name: 'Carton sans marque confirmée',
  nameFr: 'Carton sans marque confirmée', nameEn: 'Confirmed unbranded carton',
  unbranded: true, evidence: { ...noBrandEvidence, confirmedFields: [...noBrandEvidence.confirmedFields, 'unbranded'] },
  missingFields: [],
}
const items = [
  { suggestion: bottle, matches: { brand, exact: null, near: [{ ...glassMatch, reason: 'SIMILAR_PACK' }] } },
  { suggestion: carton, matches: { brand, exact: null, near: [] } },
  { suggestion: glass, matches: { brand, exact: { ...glassMatch, reason: 'EXACT_PACK' }, near: [] } },
  { suggestion: missingBrand, matches: { brand: null, exact: null, near: [] } },
  ...[ambiguous, race, productUnknownBrand, productUnbranded].map(suggestion =>
    ({ suggestion, matches: { brand: null, exact: null, near: [] } })),
]

const state = {
  failNextDetail: false, failNextSave: false, loseNextReply: false,
  requests: [], writes: [], drafts: new Map(), errors: [],
  brandedCommands: new Map(), nextBrandFailure: null,
  brands: new Map([brand, similarAqualume, similarCalune, ...ambiguousBrands].map(entry => [entry.id, entry])),
}
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
}
const dist = path.resolve(process.env.ADMIN_FIXTURE_DIST || path.join(__dirname, '../dist'))
const screenshotDirectory = process.env.SEQUO_SUGGESTION_SCREENSHOT_DIR
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const brandKey = value => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function brandMatch(entry, terms) {
  const name = brandKey(entry.name)
  const aliases = entry.aliases.map(brandKey)
  const [query] = terms
  if (query === name) return 'CANONICAL'
  if ([name, ...aliases].some(candidate => terms.includes(candidate))) return 'ALIAS'
  if (query?.length >= 3 && [name, ...aliases].some(candidate =>
    candidate.includes(query) || (candidate.length >= 3 && query.startsWith(candidate)) ||
    candidate.replaceAll(' ', '') === query.replaceAll(' ', ''))) return 'SIMILAR'
}


function lookupAliases(searchParams) {
  return Array.from({ length: 15 }, (_, index) => searchParams.get('alias' + (index + 1))).filter(Boolean)
}

function directoryPage(items, searchParams, fallbackLimit = 25) {
  const page = Number(searchParams.get('page') ?? 0)
  const limit = Number(searchParams.get('limit') ?? fallbackLimit)
  return { items: items.slice(page * limit, (page + 1) * limit), page, limit, hasMore: (page + 1) * limit < items.length }
}

async function serve(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
  const json = (body, status = 200) =>
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  if (!pathname.startsWith('/api/')) {
    const asset = pathname === '/' || !path.extname(pathname) ? '/index.html' : pathname
    const file = path.resolve(dist, '.' + asset)
    if (!file.startsWith(dist + path.sep)) return res.writeHead(404).end()
    const content = await fs.readFile(file).catch(() => null)
    if (!content) return res.writeHead(404).end()
    return res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(content)
  }
  state.requests.push({
    method: req.method, pathname, query: Object.fromEntries(searchParams),
    aliases: pathname === brandMatches ? lookupAliases(searchParams) : undefined,
  })
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (req.headers.authorization !== 'Bearer ' + token) return json({ message: 'Fixture session missing' }, 401)
  if (req.method !== 'GET') {
    state.writes.push({ method: req.method, pathname })
    if (![library, brandsPath].includes(pathname) || req.method !== 'POST') {
      return json({ message: 'Unexpected fixture write' }, 409)
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    state.writes.at(-1).body = body
    if (pathname === brandsPath) {
      const existing = state.brandedCommands.get(body.idempotencyKey)
      if (existing) return json(existing)
      const failure = state.nextBrandFailure
      state.nextBrandFailure = null
      if (failure === 'forbidden') {
        return json({ code: 'forbidden', message: 'Fixture operator cannot create this brand.' }, 403)
      }
      if (failure === 'duplicate') {
        const winner = {
          id: 'fixture-brand-concurrent-winner', name: 'Les Sources Soléa',
          aliases: [body.name, ...body.aliases], revision: 1,
        }
        state.brands.set(winner.id, winner)
        return json({ code: 'product_library_brand_duplicate', message: 'A managed brand already uses this name or alias.' }, 409)
      }
      const newBrand = { id: 'fixture-brand-' + (state.brands.size + 1), name: body.name, aliases: body.aliases, revision: 1 }
      state.brands.set(newBrand.id, newBrand)
      state.brandedCommands.set(body.idempotencyKey, newBrand)
      if (failure === 'lost-reply') return json({ message: 'Fixture temporarily unavailable' }, 503)
      return json(newBrand)
    }
    if (state.failNextSave) {
      state.failNextSave = false
      return json({ code: 'product_library_suggestion_stale', message: 'Fixture snapshot has changed.' }, 409)
    }
    const previous = state.drafts.get(body.idempotencyKey)
    if (previous) return json(previous, 201)
    const created = {
      ...body, id: 'fixture-new-water-' + (state.drafts.size + 1), brand: state.brands.get(body.brandId)?.name ?? null,
      status: 'DRAFT', revision: 1, requirements: ['APPROVED_COVER'], images: [], linkedOfferCount: 0,
    }
    state.drafts.set(body.idempotencyKey, created)
    if (state.loseNextReply) {
      state.loseNextReply = false
      return json({ message: 'Fixture temporarily unavailable' }, 503)
    }
    return json(created, 201)
  }
  if (pathname === '/api/auth/me') {
    return json({ id: token, displayName: 'Opérateur Démo', email: 'catalog-operator@example.invalid', active: true, roles: ['ADMIN'] })
  }
  if (pathname === '/api/admin/web/partner-applications/pending-counts') return json({ HUB: 0, RIDER: 0, VENDOR: 0 })
  if (pathname === '/api/admin/web/overview') return json({ totals: { orders: 0, merchants: 0 } })
  if (pathname === '/api/admin/monitoring/operations') return json({})
  if (pathname === '/api/admin/web/orders') return json([])
  if (pathname === '/api/admin/web/catalog/overview') {
    return json({ shopCount: 0, activeShopCount: 0, listingCount: 0, unassignedListingCount: 0, activeListingCount: 0, availableListingCount: 0 })
  }
  if (pathname === '/api/admin/web/catalog/shops') return json({ ...directoryPage([], searchParams), total: 0 })
  if (pathname === '/api/catalog/categories') return json([{ key: 'grocery', title: 'Grocery' }, { key: 'food', title: 'Food' }])
  if (pathname === '/api/catalog/product-references/essentials') return json([family])
  if (pathname === brandsPath) return json(directoryPage([...state.brands.values()], searchParams))
  if (pathname === brandMatches) {
    const terms = [searchParams.get('q') ?? '', ...lookupAliases(searchParams)].map(brandKey).filter(Boolean)
    const limit = Number(searchParams.get('limit') ?? 12)
    const items = [...state.brands.values()].flatMap(entry => {
      const reason = brandMatch(entry, terms)
      return reason ? [{ id: entry.id, name: entry.name, aliases: entry.aliases, reason }] : []
    })
    return json({ items: items.slice(0, limit), hasMore: items.length > limit })
  }
  const packs = [existing, ...state.drafts.values()]
  if (pathname === library) return json(directoryPage(packs, searchParams))
  const pack = packs.find(pack => pathname === library + '/' + pack.id)
  if (pack) return json(pack)
  if (pathname === suggestions) {
    const query = normalize(searchParams.get('q') ?? '')
    const filtered = items.filter(({ suggestion }) => {
      if (/^\d+$/.test(query)) return suggestion.barcode?.value === query
      return [suggestion.name, suggestion.nameEn, suggestion.brand?.name ?? '', ...suggestion.aliases]
        .some(value => normalize(value).includes(query))
    })
    return json({ datasetRevision: revision, ...directoryPage(filtered, searchParams) })
  }
  if (pathname.startsWith(suggestions + '/')) {
    if (state.failNextDetail || searchParams.get('datasetRevision') !== revision) {
      state.failNextDetail = false
      return json({ code: 'product_library_suggestion_stale', message: 'Reload the suggestions and review the current snapshot before saving.' }, 409)
    }
    const item = items.find(row => pathname === suggestions + '/' + row.suggestion.id)
    return item ? json({ datasetRevision: revision, item }) : json({ message: 'Fixture suggestion missing' }, 404)
  }
  return json({ message: 'Unimplemented fixture route' }, 404)
}

const server = http.createServer((req, res) => {
  serve(req, res).catch(error => {
    state.errors.push(error)
    res.writeHead(500).end()
  })
})

async function capture(page, name) {
  if (!screenshotDirectory) return
  await fs.mkdir(screenshotDirectory, { recursive: true })
  await page.screenshot({ path: path.join(screenshotDirectory, name + '.png') })
}

async function openForm(browser, origin, language, size) {
  const context = await browser.newContext({ viewport: size, locale: language === 'fr' ? 'fr-FR' : 'en-US' })
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
  await context.addInitScript(({ language, token }) => {
    localStorage.setItem('sequo_admin_language', language)
    sessionStorage.setItem('sequo_admin_access_token', token)
  }, { language, token })
  const page = await context.newPage()
  page.on('pageerror', error => state.errors.push(error))
  page.setDefaultTimeout(7500)
  await page.goto(origin + '/catalog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const label = name => page.getByLabel(name, { exact: true })
  await button(language === 'fr' ? 'Bibliothèque de produits' : 'Product Library').click()
  await button(language === 'fr' ? 'Nouvel article emballé' : 'New packaged item').first().click()
  return { context, page, button, label }
}

async function search(picker, browserForm, inputName, buttonName, query) {
  const input = picker.getByRole('searchbox', { name: inputName }).or(picker.getByRole('textbox', { name: inputName }))
  await input.fill(query)
  await browserForm.button(buttonName, picker).click()
}

async function applyProductSuggestion(form, language, product, query) {
  const french = language === 'fr'
  const title = french ? 'Utiliser une suggestion' : 'Use a suggestion'
  const picker = form.page.getByRole('dialog', { name: title })
  await form.button(title).click()
  await search(picker, form, french ? 'Nom, marque ou code-barres' : 'Name, brand or barcode', french ? 'Rechercher' : 'Search', query)
  await form.button(french ? 'Vérifier ' + product.nameFr : 'Review ' + product.nameEn, picker).click()
  await form.button(french ? 'Utiliser cette suggestion' : 'Use this suggestion', picker).click()
  await picker.waitFor({ state: 'hidden' })
  return form.page.getByRole('region', { name: french ? 'Vérifier la marque suggérée' : 'Review the suggested brand' })
}

function brandCandidate(form, region, candidate, language) {
  return form.button(language === 'fr' ? 'Utiliser cette marque · ' + candidate.name : 'Use existing brand ' + candidate.name, region)
}

function nextPost(page, pathname) {
  return page.waitForResponse(response => new URL(response.url()).pathname === pathname && response.request().method() === 'POST')
}

async function verifyEnglish(browser, origin) {
  const form = await openForm(browser, origin, 'en', { width: 390, height: 900 })
  try {
    const title = form.label('Product title')
    assert.equal(await title.inputValue(), '')
    await title.fill('Manually entered draft title')
    await form.button('Use a suggestion').click()
    const picker = form.page.getByRole('dialog', { name: 'Use a suggestion' })
    await search(picker, form, 'Name, brand or barcode', 'Search', '999999999999')
    await picker.getByText('No suggestions found').waitFor()
    await search(picker, form, 'Name, brand or barcode', 'Search', barCode)
    await form.button('Review ' + bottle.nameEn, picker).click()
    await form.button('Use this suggestion', picker).waitFor()
    assert.equal(await picker.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1), true, 'Suggestion dialog should fit a 390 px viewport')
    await form.page.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })
    await form.button('Use a suggestion').waitFor()
    await form.button('Use a suggestion').click()
    await search(picker, form, 'Name, brand or barcode', 'Search', barCode)
    await form.button('Review ' + bottle.nameEn, picker).click()
    const confirmation = form.page.waitForEvent('dialog')
    const selection = form.button('Use this suggestion', picker).click()
    const prompt = await confirmation
    const promptText = prompt.message()
    await prompt.dismiss()
    await selection
    assert.match(promptText, /Replace your current entries/)
    assert.equal(await title.inputValue(), 'Manually entered draft title')
    assert.equal(state.writes.length, 0)
  } finally {
    await form.context.close()
  }
}

async function verifyFrench(browser, origin) {
  const form = await openForm(browser, origin, 'fr', { width: 1440, height: 1140 })
  const { page, button, label } = form
  try {
    await button('Utiliser une suggestion').click()
    const picker = page.getByRole('dialog', { name: 'Utiliser une suggestion' })
    const review = suggestion => button('Vérifier ' + suggestion.nameFr, picker)
    const findBrand = () => search(picker, form, 'Nom, marque ou code-barres', 'Rechercher', 'Aqualume demo')
    await findBrand()
    await review(bottle).waitFor()
    await review(carton).waitFor()
    await review(glass).waitFor()
    await review(glass).click()
    const match = picker.getByRole('link', { name: 'Voir la fiche', exact: true })
    await match.first().waitFor()
    await capture(page, 'sequo-admin-suggestions-recherche-fr')
    const inspection = page.waitForResponse(response => new URL(response.url()).pathname === library + '/' + existing.id)
    await match.first().click()
    assert.equal((await inspection).status(), 200)
    await picker.getByRole('heading', { name: existing.name, exact: true }).last().waitFor()
    assert.equal(state.writes.length, 0)
    await page.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })

    await button('Utiliser une suggestion').click()
    await findBrand()
    state.failNextDetail = true
    const stale = page.waitForResponse(response => new URL(response.url()).pathname === suggestions + '/' + bottle.id && response.status() === 409)
    await review(bottle).click()
    await stale
    await picker.getByRole('alert').getByText('Les suggestions ont changé', { exact: true }).waitFor()
    assert.equal(state.writes.length, 0)
    await page.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })

    await button('Utiliser une suggestion').click()
    await findBrand()
    await review(bottle).click()
    await button('Utiliser cette suggestion', picker).click()
    await picker.waitFor({ state: 'hidden' })
    assert.equal(await label('Nom du produit').inputValue(), bottle.nameEn)
    assert.equal(await label('Nom en français (facultatif)').inputValue(), bottle.nameFr)
    assert.equal(await label('Marque').inputValue(), '')
    const brandReview = page.getByRole('region', { name: 'Vérifier la marque suggérée' })
    await brandReview.getByText(/Correspondance par alias/).waitFor()
    await brandReview.getByText(/Orthographe proche/).waitFor()
    assert.equal(await button('Créer une marque', brandReview).count(), 0)
    await brandCandidate(form, brandReview, brand, 'fr').click()
    assert.equal(await label('Marque').inputValue(), brand.id)
    assert.equal(await label('Code-barres (facultatif)').inputValue(), barCode)
    const description = 'Bouteille de démonstration vérifiée par le personnel.'
    await label('Description (facultative)').fill(description)

    const next = () => button(/^Suivant\s*·/).click()
    await next()
    assert.equal(await label('Catégorie').inputValue(), 'grocery')
    assert.equal(await label('Famille de produits').inputValue(), family.id)
    assert.equal(await label('Type d’emballage').inputValue(), 'BOTTLE')
    assert.equal(await label('Quantité nette par article').inputValue(), '500')
    assert.equal(await label('Unité de mesure').inputValue(), 'ML')
    assert.equal(await label('Nombre d’articles dans le lot vendu').inputValue(), '1')
    assert.equal(await label('Poids brut pour la livraison (g, facultatif)').inputValue(), '')
    const helpTrigger = button('Aide à la saisie')
    await helpTrigger.click()
    const guide = page.getByRole('dialog', { name: 'Aide sur les articles emballés' })
    await guide.waitFor()
    await button('Fermer l’aide sur les articles emballés', guide).click()
    await guide.waitFor({ state: 'hidden' })
    assert.equal(await helpTrigger.evaluate(element => document.activeElement === element), true)
    assert.equal(await label('Quantité nette par article').inputValue(), '500')
    await capture(page, 'sequo-admin-suggestions-conditionnement-fr')

    await button(/^Précédent/).click()
    assert.equal(await label('Description (facultative)').inputValue(), description)
    await next()
    await next()
    assert.equal(state.writes.length, 0)
    await next()
    assert.equal(state.writes.length, 0)
    await capture(page, 'sequo-admin-suggestions-revue-fr')

    const saved = page.waitForResponse(response => new URL(response.url()).pathname === library && response.request().method() === 'POST')
    await button('Enregistrer le brouillon').click()
    assert.equal((await saved).status(), 201)
    const [write] = state.writes
    assert.equal(state.writes.length, 1)
    assert.equal(write.body.name, bottle.nameEn)
    assert.equal(write.body.nameFr, bottle.nameFr)
    assert.equal(write.body.description, description)
    assert.equal(write.body.brandId, brand.id)
    assert.equal(write.body.netQuantity, 500)
    assert.equal(write.body.barcode, barCode)
    assert.equal(write.body.grossWeightGrams, null)
    assert.equal(write.body.reason, undefined)
    assert.deepEqual(write.body.suggestion, { id: bottle.id, datasetRevision: revision })
    assert.equal(state.drafts.size, 1)
    assert.equal(state.drafts.get(write.body.idempotencyKey).status, 'DRAFT')
    await page.getByText('Brouillon enregistré. Ajoutez et approuvez une couverture avant de publier.', { exact: true }).waitFor()
    assert(state.requests.some(request => request.pathname === suggestions + '/' + bottle.id && request.query.datasetRevision === revision))
  } finally {
    await form.context.close()
  }
}

async function verifyRecovery(browser, origin) {
  const form = await openForm(browser, origin, 'fr', { width: 1280, height: 900 })
  const { context, page, button, label } = form
  const writesBefore = state.writes.length
  const draftsBefore = state.drafts.size
  try {
    const brandReview = await applyProductSuggestion(form, 'fr', missingBrand, 'Calune')
    assert.equal(await label('Marque').inputValue(), '')
    assert.equal(await label('Article sans marque').isChecked(), false)
    const note = 'Vérifier la marque sur le carton fermé.'
    await label('Description (facultative)').fill(note)
    await button('Créer une marque', brandReview).click()
    assert.equal(await label('Nom de la marque').inputValue(), missingBrand.brand.name)
    assert.equal(await label('Alias de la marque (facultatifs, un par ligne)').inputValue(), missingBrand.brand.aliases[0])
    await button('Annuler la création').click()
    await label('Nom de la marque').waitFor({ state: 'hidden' })
    assert.equal(await label('Description (facultative)').inputValue(), note)
    assert.equal(state.writes.length, writesBefore)

    const next = () => button(/^Suivant\s*·/).click()
    await next()
    await next()
    await next()
    const save = button('Enregistrer le brouillon')
    const saveResult = (expected, action) => Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === library && response.request().method() === 'POST' && response.status() === expected),
      action(),
    ])
    state.failNextSave = true
    await saveResult(409, () => save.click())
    await page.getByRole('alert').getByText(/Cette suggestion a changé/).waitFor()
    assert.equal(await save.isDisabled(), true)
    assert.equal(state.drafts.size, draftsBefore)
    await button('Continuer en saisie manuelle').click()
    await button('Identité').click()
    assert.equal(await label('Description (facultative)').inputValue(), note)
    assert.equal(await label('Nom en français (facultatif)').inputValue(), missingBrand.nameFr)
    await button('Publication').click()

    state.loseNextReply = true
    await saveResult(503, () => save.click())
    const retry = button('Relancer la même demande')
    await retry.waitFor()
    await saveResult(201, () => retry.click())
    assert.equal(state.drafts.size, draftsBefore + 1)
    const [rejected, uncertain, retried] = state.writes.slice(writesBefore)
    assert.equal(state.writes.length, writesBefore + 3)
    assert.deepEqual(rejected.body.suggestion, { id: missingBrand.id, datasetRevision: revision })
    assert.equal(uncertain.body.description, note)
    assert.equal(uncertain.body.suggestion, undefined)
    assert.notEqual(uncertain.body.idempotencyKey, rejected.body.idempotencyKey)
    assert.deepEqual(retried.body, uncertain.body)
    await page.getByText('Brouillon enregistré. Ajoutez et approuvez une couverture avant de publier.', { exact: true }).waitFor()
  } finally {
    await context.close()
  }
}

async function verifyManualEntry(browser, origin) {
  const { context, page, button, label } = await openForm(browser, origin, 'en', { width: 1280, height: 900 })
  const writesBefore = state.writes.length
  const requestsBefore = state.requests.length
  const draftsBefore = state.drafts.size
  try {
    await label('Product title').fill('Hand-entered synthetic packaged item')
    const response = page.waitForResponse(result => new URL(result.url()).pathname === library && result.request().method() === 'POST')
    await button('Save draft').click()
    assert.equal((await response).status(), 201)
    const [write] = state.writes.slice(writesBefore)
    assert.equal(state.writes.length, writesBefore + 1)
    assert.equal(state.drafts.size, draftsBefore + 1)
    assert.equal(write.body.name, 'Hand-entered synthetic packaged item')
    assert.equal(write.body.suggestion, undefined)
    assert(state.requests.slice(requestsBefore).every(request => !request.pathname.startsWith(suggestions)))
  } finally {
    await context.close()
  }
}

async function verifyBrandMatches(browser, origin) {
  const form = await openForm(browser, origin, 'en', { width: 1280, height: 960 })
  const { context, button, label } = form
  const writesBefore = state.writes.length
  try {
    let region = await applyProductSuggestion(form, 'en', productUnknownBrand, 'unknown maker')
    await region.getByText('Brand to verify', { exact: true }).waitFor()
    assert.equal(await label('Unbranded item').isChecked(), false)
    assert.equal(await label('Brand').inputValue(), '')

    region = await applyProductSuggestion(form, 'en', productUnbranded, 'confirmed unbranded')
    await region.getByText('Unbranded item', { exact: true }).waitFor()
    assert.equal(await label('Unbranded item').isChecked(), true)
    assert.equal(await label('Brand').isDisabled(), true)

    region = await applyProductSuggestion(form, 'en', ambiguous, 'Eclat Demo')
    await region.getByText(/Documented brand spelling/).waitFor()
    await region.getByText(/Alias match/).waitFor()
    await region.getByText(/Name match/).waitFor()
    assert.equal(await label('Brand').inputValue(), '')
    assert.equal(await label('Unbranded item').isChecked(), false)
    assert.equal(await button('Create a brand', region).count(), 0)
    for (const candidate of ambiguousBrands) {
      await brandCandidate(form, region, candidate, 'en').waitFor()
    }
    await brandCandidate(form, region, ambiguousBrands[1], 'en').click()
    assert.equal(await label('Brand').inputValue(), ambiguousBrands[1].id)
    assert.equal(await label('Product title').inputValue(), ambiguous.nameEn)
    assert.equal(state.writes.length, writesBefore)
  } finally {
    await context.close()
  }
}

async function verifyBrandCreation(browser, origin) {
  const form = await openForm(browser, origin, 'fr', { width: 1440, height: 1140 })
  const { context, page, button, label } = form
  const writesBefore = state.writes.length
  const brandsBefore = state.brands.size
  const draftsBefore = state.drafts.size
  try {
    const region = await applyProductSuggestion(form, 'fr', missingBrand, 'Calune')
    await brandCandidate(form, region, similarCalune, 'fr').waitFor()
    await region.getByText(/Orthographe documentée de la marque/).waitFor()
    await region.getByText(/Orthographe proche/).waitFor()
    assert.equal(await label('Marque').inputValue(), '')
    assert.equal(state.writes.length, writesBefore)
    const description = 'Vérifier la marque sur le carton fermé.'
    await label('Description (facultative)').fill(description)
    await button('Créer une marque', region).click()
    const name = label('Nom de la marque')
    const aliases = label('Alias de la marque (facultatifs, un par ligne)')
    assert.equal(await name.inputValue(), missingBrand.brand.name)
    assert.equal(await aliases.inputValue(), missingBrand.brand.aliases[0])
    await page.getByRole('heading', { name: 'Nouvel article emballé', exact: true }).scrollIntoViewIfNeeded()
    await capture(page, 'sequo-admin-suggestions-revue-marque-fr')

    await button('Annuler la création').click()
    assert.equal(await label('Description (facultative)').inputValue(), description)
    assert.equal(state.writes.length, writesBefore)
    await button('Créer une marque', region).click()

    state.nextBrandFailure = 'forbidden'
    const denied = nextPost(page, brandsPath)
    await button('Créer et sélectionner').click()
    assert.equal((await denied).status(), 403)
    await page.getByRole('alert').getByText(/Votre compte ne permet pas cette action/).waitFor()
    assert.equal(state.brands.size, brandsBefore)
    assert.equal(await label('Description (facultative)').inputValue(), description)
    assert.equal(await name.inputValue(), missingBrand.brand.name)
    assert.equal(await label('Marque').inputValue(), '')

    state.nextBrandFailure = 'lost-reply'
    const result = nextPost(page, brandsPath)
    await button('Créer et sélectionner').click()
    assert.equal((await result).status(), 503)
    assert.equal(state.brands.size, brandsBefore + 1)
    const retried = nextPost(page, brandsPath)
    await button('Relancer la création de la marque').click()
    const response = await retried
    assert.equal(response.status(), 200)
    const created = await response.json()
    await name.waitFor({ state: 'hidden' })
    assert.equal(await label('Marque').inputValue(), created.id)
    assert.equal(await label('Description (facultative)').inputValue(), description)
    const writes = state.writes.slice(writesBefore)
    assert.equal(writes.length, 3)
    assert(writes.every(write => write.pathname === brandsPath))
    assert.equal(state.brands.size, brandsBefore + 1)
    assert.equal(state.drafts.size, draftsBefore)
    assert.equal(writes[1].body.name, missingBrand.brand.name)
    assert.deepEqual(writes[1].body.aliases, missingBrand.brand.aliases)
    assert.equal(writes[1].body.reason, undefined)
    assert.match(writes[1].body.idempotencyKey, /^[0-9a-f-]{36}$/)
    assert.deepEqual(writes[2].body, writes[1].body)
  } finally {
    await context.close()
  }
}

async function verifyBrandRace(browser, origin) {
  const form = await openForm(browser, origin, 'en', { width: 1280, height: 960 })
  const { context, page, button, label } = form
  const writesBefore = state.writes.length
  const brandsBefore = state.brands.size
  try {
    const region = await applyProductSuggestion(form, 'en', race, 'Solea Demo')
    const title = label('Product title')
    const editedTitle = 'Staff checked Soléa carton identity'
    const attemptedName = 'Soléa Sources Démo'
    const attemptedAliases = ['Source Solea', 'Sol Ea', 'Cartons Soléa']
    await title.fill(editedTitle)
    await button('Create a brand', region).click()
    await label('Brand name').fill(attemptedName)
    await label('Brand aliases (optional, one per line)').fill(attemptedAliases.join('\n'))
    const requestsBefore = state.requests.length
    state.nextBrandFailure = 'duplicate'
    const conflict = nextPost(page, brandsPath)
    await button('Create and select').click()
    assert.equal((await conflict).status(), 409)
    await region.getByRole('status').getByText(/A brand already uses this name or an alias/).waitFor()

    const winner = state.brands.get('fixture-brand-concurrent-winner')
    const choice = brandCandidate(form, region, winner, 'en')
    await choice.waitFor()
    assert.equal(await label('Brand').inputValue(), '')
    assert.equal(await title.inputValue(), editedTitle)
    const lookup = state.requests.slice(requestsBefore).find(request => request.pathname === brandMatches && request.query.q === attemptedName)
    assert.deepEqual(lookup?.aliases, attemptedAliases)
    await choice.click()
    assert.equal(await label('Brand').inputValue(), winner.id)
    assert.equal(await title.inputValue(), editedTitle)
    assert.equal(state.writes.length, writesBefore + 1)
    assert.equal(state.brands.size, brandsBefore + 1)
  } finally {
    await context.close()
  }
}

async function main() {
  await fs.access(path.join(dist, 'index.html'))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    const origin = 'http://127.0.0.1:' + server.address().port
    await verifyEnglish(browser, origin)
    await verifyFrench(browser, origin)
    await verifyRecovery(browser, origin)
    await verifyManualEntry(browser, origin)
    await verifyBrandMatches(browser, origin)
    await verifyBrandCreation(browser, origin)
    await verifyBrandRace(browser, origin)
    assert.deepEqual(state.errors, [])
    console.log('Passed: bilingual search, existing match, stale suggestion, 390 px dialog, four-step prefill, help and brand dialog state, Back/Next with zero writes, one explicit draft save, stale draft recovery, same-key retry, manual draft entry, bilingual brand matching, explicit brand selection and creation, permission denial, and concurrent duplicate recovery.')
  } finally {
    await browser?.close()
    server.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
