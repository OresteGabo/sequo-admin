/* Run against a Vite LOCAL_FIXTURE build with VITE_SEQUO_API_BASE_URL explicitly empty. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { chromium } = require('playwright-core')

const library = '/api/admin/web/catalog/packaged-items'
const suggestions = library + '/suggestions'
const token = 'fixture-product-suggestions'
const revision = 'synthetic-water-01'
const brand = { id: 'fixture-aqualume', name: 'Aqualume Démo', aliases: ['Aqualume'], revision: 1 }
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
const items = [
  { suggestion: bottle, matches: { brand, exact: null, near: [{ ...glassMatch, reason: 'SIMILAR_PACK' }] } },
  { suggestion: carton, matches: { brand, exact: null, near: [] } },
  { suggestion: glass, matches: { brand, exact: { ...glassMatch, reason: 'EXACT_PACK' }, near: [] } },
  { suggestion: missingBrand, matches: { brand: null, exact: null, near: [] } },
]

const state = {
  failNextDetail: false, failNextSave: false, loseNextReply: false,
  requests: [], writes: [], drafts: new Map(), errors: [],
}
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
}
const dist = path.resolve(process.env.ADMIN_FIXTURE_DIST || path.join(__dirname, '../dist'))
const screenshotDirectory = process.env.SEQUO_SUGGESTION_SCREENSHOT_DIR
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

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
  state.requests.push({ method: req.method, pathname, query: Object.fromEntries(searchParams) })
  if (pathname === '/api/admin-auth/development-access') return json({ enabled: false })
  if (req.headers.authorization !== 'Bearer ' + token) return json({ message: 'Fixture session missing' }, 401)
  if (req.method !== 'GET') {
    state.writes.push({ method: req.method, pathname })
    if (pathname !== library || req.method !== 'POST') {
      return json({ message: 'Unexpected fixture write' }, 409)
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    state.writes.at(-1).body = body
    if (state.failNextSave) {
      state.failNextSave = false
      return json({ code: 'product_library_suggestion_stale', message: 'Fixture snapshot has changed.' }, 409)
    }
    const previous = state.drafts.get(body.idempotencyKey)
    if (previous) return json(previous, 201)
    const created = {
      ...body, id: 'fixture-new-water-' + (state.drafts.size + 1), brand: body.brandId === brand.id ? brand.name : null,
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
  if (pathname === '/api/admin/web/catalog/packaged-brands') return json(directoryPage([brand], searchParams))
  const packs = [existing, ...state.drafts.values()]
  if (pathname === library) return json(directoryPage(packs, searchParams))
  const pack = packs.find(pack => pathname === library + '/' + pack.id)
  if (pack) return json(pack)
  if (pathname === suggestions) {
    const query = normalize(searchParams.get('q') ?? '')
    const filtered = items.filter(({ suggestion }) => {
      if (/^\d+$/.test(query)) return suggestion.barcode?.value === query
      return [suggestion.name, suggestion.nameEn, suggestion.brand.name, ...suggestion.aliases]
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
    form.page.once('dialog', async confirmation => {
      assert.match(confirmation.message(), /Replace your current entries/)
      await confirmation.dismiss()
    })
    await form.button('Use this suggestion', picker).click()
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
  const { context, page, button, label } = await openForm(browser, origin, 'fr', { width: 1280, height: 900 })
  const writesBefore = state.writes.length
  const draftsBefore = state.drafts.size
  try {
    await button('Utiliser une suggestion').click()
    const picker = page.getByRole('dialog', { name: 'Utiliser une suggestion' })
    await search(picker, { button }, 'Nom, marque ou code-barres', 'Rechercher', 'Calune')
    await button('Vérifier ' + missingBrand.nameFr, picker).click()
    await button('Utiliser cette suggestion', picker).click()
    await picker.waitFor({ state: 'hidden' })
    assert.equal(await label('Marque').inputValue(), '')
    assert.equal(await label('Article sans marque').isChecked(), false)
    const note = 'Vérifier la marque sur le carton fermé.'
    await label('Description (facultative)').fill(note)
    await button('Créer une marque').click()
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
    assert.deepEqual(state.errors, [])
    console.log('Passed: bilingual search, existing match, stale suggestion, 390 px dialog, four-step prefill, help and brand dialog state, Back/Next with zero writes, one explicit draft save, stale draft recovery, and retry with the same key.')
  } finally {
    await browser?.close()
    server.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
