/*
 * Runs the Product Library UI against an actual disposable PostgreSQL/API workspace.
 * Requires the synthetic acceptance snapshot, seeded exact item and brand,
 * Vite dev UI, playwright-core, and a local Chrome/Chromium executable.
 */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright-core')

const library = '/api/admin/web/catalog/packaged-items'
const suggestions = library + '/suggestions'
const brands = '/api/admin/web/catalog/packaged-brands'
const fixtureRevision = 'acceptance-synthetic-v1-10007'
const fixturePrefix = 'tgo-pack-acceptance-'
const fixtureKeys = ['bottle-500', 'bottle-1l', 'glass-500', 'carton-12', 'missing-brand', 'barcode-conflict', 'existing-item']
const screenshotDirectory = process.env.SEQUO_ACCEPTANCE_SCREENSHOT_DIR

const words = {
  en: {
    entry: 'Enter development workspace', library: 'Product Library', newPack: 'New packaged item',
    open: 'Use a suggestion', input: 'Name, brand or barcode', search: 'Search', review: 'Review ',
    select: 'Use this suggestion', existing: 'View item', name: 'Product title',
    brand: 'Brand', brandReview: 'Review the suggested brand', useBrand: 'Use existing brand ',
    barcode: 'Barcode (optional)', back: 'Back to Product Library', libraryViews: 'Product Library views',
  },
  fr: {
    entry: 'Ouvrir l’espace de développement', library: 'Bibliothèque de produits', newPack: 'Nouvel article emballé',
    open: 'Utiliser une suggestion', input: 'Nom, marque ou code-barres', search: 'Rechercher', review: 'Vérifier ',
    select: 'Utiliser cette suggestion', existing: 'Voir la fiche', name: 'Nom du produit',
    brand: 'Marque', brandReview: 'Vérifier la marque suggérée', useBrand: 'Utiliser cette marque · ',
    barcode: 'Code-barres (facultatif)', back: 'Retour à la bibliothèque de produits', libraryViews: 'Vues de la bibliothèque de produits',
  },
}

function loopbackOrigin(value, variable) {
  assert(value, 'Set ' + variable + ' to this disposable workspace origin')
  const url = new URL(value)
  assert(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && url.pathname === '/' &&
    !url.username && !url.password && !url.search && !url.hash, variable + ' must be a loopback HTTP origin with an explicit port')
  return url.origin
}

function responseFor(page, pathname, method = 'GET') {
  return page.waitForResponse(response => new URL(response.url()).pathname === pathname && response.request().method() === method)
}

async function capture(page, name) {
  if (!screenshotDirectory) return
  await fs.mkdir(screenshotDirectory, { recursive: true })
  await page.screenshot({ path: path.join(screenshotDirectory, name + '.png') })
}

async function apiJson(context, origin, route, token, body) {
  const requestUrl = new URL(route, origin)
  assert.equal(requestUrl.origin, origin)
  assert(requestUrl.pathname.startsWith('/api/'))
  let response
  try {
    response = await context.request.fetch(requestUrl.href, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      data: body,
      maxRedirects: 0,
    })
  } catch {
    throw new Error('Loopback API request did not complete for ' + requestUrl.pathname)
  }
  assert(response.ok(), requestUrl.pathname + ' returned HTTP ' + response.status())
  return response.json()
}

async function openForm(browser, web, api, language, viewport) {
  const context = await browser.newContext({ viewport, locale: language === 'fr' ? 'fr-FR' : 'en-US' })
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      return [web, api].includes(url.origin) || ['blob:', 'data:'].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await context.addInitScript(locale => localStorage.setItem('sequo_admin_language', locale), language)
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    const t = words[language]
    const buttons = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
    const label = name => page.getByLabel(name, { exact: true })
    const writes = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      const { pathname } = new URL(request.url())
      if (request.method() !== 'GET' && request.method() !== 'OPTIONS' &&
          (pathname.startsWith(library) || pathname.startsWith(brands))) {
        writes.push({ method: request.method(), pathname })
      }
    })
    await page.goto(web + '/catalog')
    const session = responseFor(page, '/api/admin-auth/development-session', 'POST')
    await buttons(t.entry).click()
    const result = await session
    assert(result.ok(), 'Local development sign-in returned HTTP ' + result.status())
    const { user, accessToken } = await result.json()
    assert(user?.active && user.email?.endsWith('.invalid') && user.roles?.includes('SUPER_ADMIN'),
      'This run requires an active synthetic super admin')
    assert(typeof accessToken === 'string' && accessToken.length > 16, 'Local development sign-in did not issue an access token')
    const request = (route, body) => apiJson(context, api, route, accessToken, body)
    const newPack = async () => {
      const back = buttons(t.back)
      if (await back.isVisible()) await back.click()
      else await buttons(t.library).click()
      const workspace = page.locator('.product-library-workspace')
      await workspace.getByRole('navigation', { name: t.libraryViews }).waitFor()
      assert.equal(await workspace.getByRole('button', { name: /import.*csv/i }).count(), 0)
      assert.equal(await workspace.getByRole('link', { name: /import.*csv/i }).count(), 0)
      await buttons(t.newPack).first().click()
    }
    const picker = page.getByRole('dialog', { name: t.open })
    await newPack()
    return { context, page, buttons, label, request, newPack, picker, writes, errors, t, language }
  } catch (error) {
    await context.close()
    throw error
  }
}

async function loadFixtures(form) {
  const snapshot = await form.request(suggestions + '?limit=1')
  assert.equal(snapshot.datasetRevision, fixtureRevision, 'Only the reviewed synthetic acceptance snapshot may be used')
  const rows = await Promise.all(fixtureKeys.map(async key => {
    const id = fixturePrefix + key
    const response = await form.request(suggestions + '/' + id + '?datasetRevision=' + snapshot.datasetRevision)
    assert.equal(response.item.suggestion.id, id)
    return [key, response.item]
  }))
  return Object.fromEntries(rows)
}

function fixtureTitle(form, fixture) {
  return fixture[form.language === 'fr' ? 'nameFr' : 'nameEn'] ?? fixture.name
}

async function search(form, query) {
  const { buttons, picker, t } = form
  await picker.getByRole('searchbox', { name: t.input, exact: true }).fill(query)
  await buttons(t.search, picker).click()
}

function reviewButton(form, fixture) {
  return form.buttons(form.t.review + fixtureTitle(form, fixture), form.picker)
}

async function applyReviewed(form, fixture) {
  await reviewButton(form, fixture).click()
  await form.buttons(form.t.select, form.picker).click()
  await form.picker.waitFor({ state: 'hidden' })
}

async function currentItems(form, title) {
  const params = new URLSearchParams({ q: title, limit: '25' })
  const { items } = await form.request(library + '?' + params)
  return items.filter(item => item.name === title || item.nameFr === title)
}

async function checkEnglish(form, fixtures) {
  const { page, picker, buttons, t, writes } = form
  const primary = fixtures['bottle-500'].suggestion
  const existing = fixtures['existing-item']
  assert.match(primary.barcode?.value, /^0\d{11}$/)
  assert(existing.matches.exact?.id, 'Expected one seeded exact item for the 750 mL pack')
  await buttons(t.open).click()
  await search(form, primary.barcode.value)
  await reviewButton(form, primary).waitFor()
  await search(form, primary.aliases[0])
  await reviewButton(form, primary).waitFor()
  await search(form, fixtureTitle(form, existing.suggestion))
  await reviewButton(form, existing.suggestion).click()
  const details = responseFor(page, library + '/' + existing.matches.exact.id)
  await picker.getByRole('link', { name: t.existing, exact: true }).first().click()
  assert((await details).ok(), 'Could not inspect the existing exact item')
  await picker.getByRole('heading', { name: /Clairive.*750 mL/ }).last().waitFor()

  const conflict = fixtures['barcode-conflict'].suggestion
  await search(form, fixtureTitle(form, conflict))
  await applyReviewed(form, conflict)
  assert.equal(await form.label(t.barcode).inputValue(), '')
  await page.getByRole('complementary', { name: 'Suggestion evidence' }).getByText(/Conflicting evidence/).waitFor()
  assert.equal(writes.length, 0)
  assert.equal((await currentItems(form, primary.nameEn)).length, 0)
}

async function completeStepsAndSave(form, suggestion, expectedBrandId) {
  const { page, buttons, label, writes, request } = form
  const countBefore = writes.length
  const name = suggestion.nameEn
  const frenchName = suggestion.nameFr
  const edited = 'Étiquette vérifiée pendant l’acceptation locale.'
  const description = label('Description (facultative)')
  const next = () => buttons(/^Suivant\s*·/).click()
  await description.fill(edited)
  await next()

  assert.equal(await label('Catégorie').inputValue(), 'grocery')
  assert.equal(await label('Famille de produits').inputValue(), 'ref-water')
  assert.equal(await label('Type d’emballage').inputValue(), 'BOTTLE')
  assert.equal(await label('Quantité nette par article').inputValue(), String(suggestion.netQuantity))
  assert.equal(await label('Unité de mesure').inputValue(), 'ML')
  assert.equal(await label('Nombre d’articles dans le lot vendu').inputValue(), '1')
  const weight = label('Poids brut pour la livraison (g, facultatif)')
  assert.equal(await weight.inputValue(), '')
  if (suggestion.id === fixturePrefix + 'bottle-500') {
    await page.getByRole('complementary', { name: 'Justificatifs de la suggestion' })
      .getByText(/Pesez le lot entier en grammes/).waitFor()
    await weight.evaluate(input => input.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
    await capture(page, '03-validation-manuelle-fr')
  }

  await buttons(/^Précédent/).click()
  assert.equal(await label('Nom du produit').inputValue(), name)
  assert.equal(await label('Nom en français (facultatif)').inputValue(), frenchName)
  assert.equal(await label('Marque').inputValue(), expectedBrandId)
  assert.equal(await description.inputValue(), edited)
  await next()
  await next()
  assert.equal(writes.length, countBefore)
  await next()
  await page.getByText('Approuvez une photo de couverture pour cet emballage précis.', { exact: true }).waitFor()
  assert.equal(writes.length, countBefore)
  assert.equal((await currentItems(form, name)).length, 0)

  const save = responseFor(page, library, 'POST')
  await buttons('Enregistrer le brouillon').click()
  const response = await save
  assert(response.ok(), 'Draft creation returned HTTP ' + response.status())
  const created = await response.json()
  const sent = response.request().postDataJSON()
  assert.equal(writes.length, countBefore + 1)
  assert.deepEqual(sent.suggestion, { id: suggestion.id, datasetRevision: fixtureRevision })
  assert.equal(sent.reason, undefined)
  assert.equal(sent.grossWeightGrams, null)
  assert.equal(sent.description, edited)
  assert.equal(created.status, 'DRAFT')
  assert.equal(created.brandId, expectedBrandId)
  assert.equal(created.barcode, suggestion.barcode.value)
  const confirmation = page.getByText('Brouillon enregistré. Ajoutez et approuvez une couverture avant de publier.', { exact: true })
  await confirmation.waitFor()
  if (suggestion.id === fixturePrefix + 'bottle-500') {
    await confirmation.scrollIntoViewIfNeeded()
    await capture(page, '05-brouillon-confirme-fr')
  }

  const replay = await request(library, sent)
  assert.equal(replay.id, created.id)
  assert.equal(replay.revision, created.revision)
  const listed = await currentItems(form, name)
  assert.deepEqual(listed.map(item => item.id), [created.id])
  return created
}

async function checkFrenchExistingBrand(form, fixtures) {
  const { page, picker, buttons, label, t, writes } = form
  const primary = fixtures['bottle-500'].suggestion
  await buttons(t.open).click()
  await search(form, 'Clairive')
  for (const key of ['bottle-500', 'bottle-1l', 'glass-500', 'carton-12', 'existing-item']) {
    await reviewButton(form, fixtures[key].suggestion).waitFor()
  }
  await reviewButton(form, primary).click()
  await buttons(t.select, picker).waitFor()
  await capture(page, '01-recherche-fr')
  await buttons(t.select, picker).click()
  await picker.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 0)
  assert.equal(await label(t.brand).inputValue(), '')
  const brandReview = page.getByRole('region', { name: t.brandReview })
  await brandReview.getByText(/Orthographes relevées·?\s*·?\s*Clairive Essai/).waitFor()
  await buttons(t.useBrand + primary.brand.name, brandReview).click()
  const brandId = await label(t.brand).inputValue()
  assert(brandId, 'The existing brand must be explicitly selected')
  assert.equal(await label(t.barcode).inputValue(), primary.barcode.value)
  const evidence = page.getByRole('complementary', { name: 'Justificatifs de la suggestion' })
  await evidence.getByRole('listitem').filter({ hasText: /Code-barres.*Prérempli/ }).waitFor()
  await page.getByRole('heading', { name: t.newPack, exact: true }).scrollIntoViewIfNeeded()
  await capture(page, '02-valeurs-documentees-fr')
  assert.equal(writes.length, 0)
  return completeStepsAndSave(form, primary, brandId)
}

async function checkFrenchNewBrand(form, fixture) {
  const { page, picker, buttons, label, t, writes, request } = form
  const primary = fixture.suggestion
  await form.newPack()
  const brandsBefore = await request(brands + '?q=' + encodeURIComponent(primary.brand.name))
  assert.equal(brandsBefore.items.length, 0, 'Missing brand fixture must be new before the browser run')
  await buttons(t.open).click()
  await search(form, primary.brand.name)
  await applyReviewed(form, primary)
  const region = page.getByRole('region', { name: t.brandReview })
  await region.getByText(/Orthographe documentée de la marque/).waitFor()
  await buttons('Créer une marque', region).click()
  const brandName = label('Nom de la marque')
  const aliases = label('Alias de la marque (facultatifs, un par ligne)')
  assert.equal(await brandName.inputValue(), primary.brand.name)
  assert.equal(await aliases.inputValue(), primary.brand.aliases.join('\n'))
  await page.getByRole('heading', { name: t.newPack, exact: true }).scrollIntoViewIfNeeded()
  await capture(page, '04-verification-marque-fr')

  const before = writes.length
  const saveBrand = responseFor(page, brands, 'POST')
  await buttons('Créer et sélectionner').click()
  const response = await saveBrand
  assert(response.ok(), 'Brand creation returned HTTP ' + response.status())
  const created = await response.json()
  const sent = response.request().postDataJSON()
  assert.equal(writes.length, before + 1)
  assert.equal(sent.reason, undefined)
  assert.deepEqual(sent.aliases, primary.brand.aliases)
  await brandName.waitFor({ state: 'hidden' })
  assert.equal(await label(t.brand).inputValue(), created.id)
  assert.equal(await label(t.name).inputValue(), primary.nameEn)
  assert.equal(await label(t.barcode).inputValue(), primary.barcode.value)
  const { items } = await request(brands + '?q=' + encodeURIComponent(primary.brand.name))
  assert.deepEqual(items.map(item => item.id), [created.id])
  return completeStepsAndSave(form, primary, created.id)
}

async function main() {
  const web = loopbackOrigin(process.env.SEQUO_ACCEPTANCE_WEB, 'SEQUO_ACCEPTANCE_WEB')
  const api = loopbackOrigin(process.env.SEQUO_ACCEPTANCE_API || web, 'SEQUO_ACCEPTANCE_API')
  const capability = await fetch(api + '/api/admin-auth/development-access', {
    headers: { Origin: web }, redirect: 'error', signal: AbortSignal.timeout(8000),
  })
  assert(capability.ok)
  assert.deepEqual(await capability.json(), { enabled: true, mode: 'LOCAL_DEVELOPMENT' })

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  try {
    const english = await openForm(browser, web, api, 'en', { width: 1120, height: 900 })
    const fixtures = await loadFixtures(english)
    await checkEnglish(english, fixtures)
    assert.deepEqual(english.errors, [])
    await english.context.close()

    const french = await openForm(browser, web, api, 'fr', { width: 1440, height: 1140 })
    const first = await checkFrenchExistingBrand(french, fixtures)
    const second = await checkFrenchNewBrand(french, fixtures['missing-brand'])
    assert.notEqual(first.id, second.id)
    assert.deepEqual(french.errors, [])
    await french.context.close()
    console.log('Passed with the real local API: bilingual search, exact existing-pack inspection, leading-zero barcode, explicit existing and new brand selection, documented values and blank manual weight, Back/Next with zero writes, two individual draft saves, and same-key replays returning the original drafts.')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
