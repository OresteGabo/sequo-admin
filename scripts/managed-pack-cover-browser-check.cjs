/* Opt-in acceptance check for a disposable dev:local PostgreSQL workspace.
 * Requires playwright-core on NODE_PATH and a local Chrome/Chromium executable.
 */
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { chromium } = require('playwright-core')

function loopbackOrigin(value) {
  const url = new URL(value)
  assert.equal(url.protocol, 'http:')
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.pathname, '/')
  assert(!url.username && !url.password && !url.search && !url.hash)
  return url.origin
}

const web = loopbackOrigin(process.env.SEQUO_ADMIN_LOCAL_WEB || 'http://127.0.0.1:5173')
const api = loopbackOrigin(process.env.SEQUO_ADMIN_LOCAL_API || 'http://127.0.0.1:55840')
const packs = '/api/admin/web/catalog/packaged-items'
const reason = 'Vérification locale de la couverture JPEG'
const labelSuffix = randomUUID().slice(0, 8)

async function run() {
  const capability = await fetch(api + '/api/admin-auth/development-access', {
    headers: { Origin: web },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  assert(capability.ok)
  assert.deepEqual(await capability.json(), { enabled: true, mode: 'LOCAL_DEVELOPMENT' })

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(15_000)
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      return url.origin === web || url.origin === api || ['blob:', 'data:'].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await page.addInitScript(() => localStorage.setItem('sequo_admin_language', 'fr'))
    const button = name => page.getByRole('button', { name, exact: true })
    const label = name => page.getByLabel(name, { exact: true })
    const responseFor = (path, method) => page.waitForResponse(response =>
      new URL(response.url()).pathname === path && response.request().method() === method)
    const post = async (path, action) => {
      const pending = responseFor(path, 'POST')
      await action()
      const response = await pending
      assert(response.ok(), `POST ${path} returned ${response.status()}`)
      return response.json()
    }

    await page.goto(web + '/catalog')
    const entry = responseFor('/api/admin-auth/development-session', 'POST')
    await button('Ouvrir l’espace de développement').click()
    const session = await entry
    assert(session.ok())
    const { user } = await session.json()
    assert(user.active && user.email.endsWith('.invalid') && user.roles.includes('SUPER_ADMIN'))
    await button('Bibliothèque de produits').click()
    await page.getByRole('button', { name: /Nouvel article emballé/ }).click()
    const title = 'Fixture 500 mL bottle ' + labelSuffix
    await label('Nom du produit').fill(title)
    await label('Nom en français (facultatif)').fill('Bouteille de contrôle ' + labelSuffix)

    const brandPicker = label('Marque')
    assert.equal((await brandPicker.locator('option').first().textContent()).trim(), 'Créer une marque')
    await brandPicker.selectOption({ label: 'Créer une marque' })
    const brand = 'Fixture source ' + labelSuffix
    await label('Nom de la marque').fill(brand)
    assert.equal(await label('Motif de la création').count(), 0)
    const createdBrand = await post('/api/admin/web/catalog/packaged-brands', () => button('Créer et sélectionner').click())
    await brandPicker.locator('option:checked').filter({ hasText: brand }).waitFor({ state: 'attached' })
    assert.equal(await brandPicker.inputValue(), createdBrand.id)
    assert.equal(await label('Nom du produit').inputValue(), title)

    const next = () => page.getByRole('button', { name: /^Suivant/ }).click()
    assert.equal(await label('Motif de la correction').count(), 0)
    await next()
    await label('Catégorie').selectOption('grocery')
    await label('Famille de produits').selectOption('ref-water')
    await label('Sous-catégorie').fill('Boissons')
    await label('Type d’emballage').selectOption('BOTTLE')
    await label('Quantité nette par article').fill('500')
    await label('Unité de mesure').selectOption('ML')
    await label('Nombre d’articles dans le lot vendu').fill('1')
    await label('Poids brut pour la livraison (g, facultatif)').fill('545')
    const pack = await post(packs, () => button('Enregistrer le brouillon').click())
    assert.equal(pack.status, 'DRAFT')
    assert.equal(pack.brandId, createdBrand.id)
    assert.equal(pack.netQuantity, 500)
    assert.equal(pack.grossWeightGrams, 545)

    await next()
    const jpeg = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 256
      const context = canvas.getContext('2d')
      context.fillStyle = '#edece5'
      context.fillRect(0, 0, 256, 256)
      context.fillStyle = '#35624f'
      context.fillRect(88, 52, 80, 146)
      context.fillRect(109, 34, 38, 22)
      context.fillStyle = '#ffffff'
      context.font = '16px sans-serif'
      context.fillText('500 mL', 101, 135)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })
    await label('Source de l’image ou motif de validation').fill(reason)
    await label('Photo principale (couverture)').setInputFiles({
      name: 'fixture-cover.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(jpeg, 'base64'),
    })
    const uploaded = await post(`${packs}/${pack.id}/images`, () => button('Importer pour validation').click())
    const [image] = uploaded.images
    assert.equal(image.status, 'PENDING')

    const previewPath = `${packs}/${pack.id}/images/${image.id}`
    const anonymous = await page.request.get(api + previewPath, { maxRedirects: 0, headers: { Accept: 'image/jpeg' } })
    assert([401, 403].includes(anonymous.status()))
    const previewResponse = responseFor(previewPath, 'GET')
    await button('Aperçu').click()
    const preview = await previewResponse
    assert.equal(preview.request().headers().accept, 'image/jpeg')
    assert.equal(preview.status(), 200)
    assert.equal(preview.headers()['content-type'], 'image/jpeg')
    await page.waitForFunction(() => {
      const image = document.querySelector('.pack-photo-preview img')
      return image?.complete && image.naturalWidth > 0
    })
    await page.getByLabel(/J’ai vérifié que la photo sélectionnée/).check()
    const approved = await post(previewPath + '/approve', () => button('Utiliser comme couverture').click())
    assert.equal(approved.images[0].cover, true)
    assert.equal(approved.images[0].status, 'APPROVED')

    await next()
    await button('Publier dans la bibliothèque').click()
    assert.equal(await button('Confirmer la publication').isEnabled(), false)
    await label('Motif de publication').fill(reason)
    const published = await post(`${packs}/${pack.id}/publish`, () => button('Confirmer la publication').click())
    assert.equal(published.status, 'PUBLISHED')
    assert(published.imageUrl.startsWith(`/api/catalog/packaged-items/${pack.id}/images/`))
    const publicImage = await page.request.get(api + published.imageUrl, { maxRedirects: 0 })
    assert.equal(publicImage.status(), 200)
    console.log('Passed: guarded Admin browser created and selected a brand, saved a packaged item, and approved and published a synthetic JPEG cover.')
  } finally {
    await browser.close()
  }
}

run().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
