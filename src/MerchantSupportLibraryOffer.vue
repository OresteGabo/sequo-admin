<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import GroceryDeliveryNotice from './GroceryDeliveryNotice.vue'
import type { AdminControlRequest } from './adminControls'
import type { AdminDirectoryPage } from './adminDirectory'
import { AdminRequestError, isTemporaryAdminFailure } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import {
  displayPackSummary, libraryError, libraryPack, libraryPage, packBrand, packDraft, packPath, packSearch, packTitle,
  type LibraryCategory, type LibraryPack,
} from './adminPackagedItems'
import {
  confirmedSupportOfferId, supportOfferError, supportOfferIntent, supportOfferPath, supportOfferPrice, supportPackCover,
  type OfferStock, type SupportOfferIntent,
} from './merchantSupportLibraryOffer'

const props = defineProps<{
  shop: { id: string; name: string; reference: string }
  request: AdminControlRequest
  apiBaseUrl: string
}>()
const emit = defineEmits<{ changed: []; openListings: [] }>()

const limit = 12
const search = ref('')
const category = ref('')
const categories = ref<LibraryCategory[]>([])
const filters = ref({ query: '', category: '', page: 0 })
const page = ref<AdminDirectoryPage<LibraryPack> | null>(null)
const listPending = ref(false)
const listError = ref('')
const listRetry = ref(0)
const openingPack = ref('')
const selection = ref<LibraryPack | null>(null)
const price = ref('')
const stock = ref<OfferStock>('')
const problem = ref('')
const reviewing = ref(false)
const writing = ref(false)
const pending = ref<SupportOfferIntent | null>(null)
const created = ref<{ id: string; pack: LibraryPack; priceCfa: number; outOfStock: boolean } | null>(null)
const priceField = ref<HTMLInputElement | null>(null)
const confirmationHeading = ref<HTMLElement | null>(null)
let shopGeneration = 0
let selectionGeneration = 0

const parsedPrice = computed(() => supportOfferPrice(price.value))
const coverOrigin = computed(() => props.apiBaseUrl || window.location.origin)
const cover = computed(() => {
  const pack = created.value?.pack ?? selection.value
  return pack ? supportPackCover(pack, coverOrigin.value) : null
})
const lockFields = computed(() => reviewing.value || writing.value || pending.value !== null)
const working = computed(() => writing.value || (reviewing.value && !pending.value))
defineExpose({ working })

function formatPrice(value: number) {
  return `${new Intl.NumberFormat(adminLanguage.value).format(value)} CFA`
}

function formatStock(outOfStock: boolean) {
  return outOfStock ? t('Out of stock', 'En rupture de stock') : t('In stock', 'En stock')
}

function packSize(item: LibraryPack) {
  return displayPackSummary(packDraft(item)) || item.packSummary
}

function updateFilters() {
  filters.value = { query: search.value.trim(), category: category.value, page: 0 }
}

function clearSelection() {
  selectionGeneration++
  openingPack.value = ''
  selection.value = null
  price.value = ''
  stock.value = ''
  reviewing.value = false
  problem.value = ''
}

watch(() => props.shop.id, () => {
  shopGeneration++
  clearSelection()
  pending.value = null
  created.value = null
  writing.value = false
  search.value = ''
  category.value = ''
  updateFilters()
}, { flush: 'sync' })

watch([filters, listRetry], async (_, __, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  const requested = filters.value
  listPending.value = true
  listError.value = ''
  page.value = null
  try {
    const response = await props.request<unknown>(packSearch({ ...requested, status: 'PUBLISHED', brandId: '', missingCover: false }, limit))
    const result = libraryPage<LibraryPack>(response, requested.page, limit)
    if (!current) return
    page.value = { ...result, items: result.items.map(item => libraryPack(item)).filter(item => item.status === 'PUBLISHED') }
  } catch (error) {
    if (current) listError.value = libraryError(error, t('Published items could not be loaded.', 'Impossible de charger les articles publiés.'))
  } finally {
    if (current) listPending.value = false
  }
}, { immediate: true })

watch(() => props.request, async (request, _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  try {
    const result = await request<LibraryCategory[]>('/api/catalog/categories')
    if (current && Array.isArray(result)) categories.value = result.filter(value => typeof value?.key === 'string' && typeof value.title === 'string')
  } catch {
    // Product search remains available if the optional category filter cannot be loaded.
  }
}, { immediate: true })

onBeforeUnmount(() => { shopGeneration++; selectionGeneration++ })

async function selectPack(pack: LibraryPack) {
  if (openingPack.value || selection.value || pending.value || created.value) return
  const generation = ++selectionGeneration
  openingPack.value = pack.id
  problem.value = ''
  try {
    const item = libraryPack(await props.request<unknown>(packPath(pack.id)), pack.id)
    if (generation !== selectionGeneration) return
    if (item.status !== 'PUBLISHED' || !item.imageUrl) {
      problem.value = t('This pack is no longer available for new offers. Refresh and choose a published pack.', 'Ce conditionnement ne peut plus être ajouté à une offre. Actualisez et sélectionnez un article publié.')
      listRetry.value++
      return
    }
    selection.value = item
    await nextTick()
    priceField.value?.focus()
  } catch (error) {
    if (generation === selectionGeneration) problem.value = libraryError(error, t('This exact pack could not be opened.', 'Impossible d’ouvrir ce conditionnement.'))
  } finally {
    if (generation === selectionGeneration) openingPack.value = ''
  }
}

async function review() {
  if (!selection.value || !stock.value || parsedPrice.value === null || lockFields.value) return
  problem.value = ''
  reviewing.value = true
  await nextTick()
  confirmationHeading.value?.focus()
}

function confirm() {
  if (!reviewing.value || !selection.value || writing.value || pending.value) return
  try {
    void createOffer(supportOfferIntent(props.shop.id, selection.value, price.value, stock.value, crypto.randomUUID()))
  } catch (error) {
    problem.value = supportOfferError(error)
    reviewing.value = false
  }
}

async function createOffer(intent: SupportOfferIntent) {
  const pack = selection.value
  if (!pack || intent.merchantId !== props.shop.id || writing.value) return
  const generation = shopGeneration
  const retrying = pending.value !== null
  pending.value = intent
  writing.value = true
  problem.value = ''
  try {
    const response = await props.request<unknown>(supportOfferPath(intent), true, 'POST', intent.body)
    if (generation !== shopGeneration) return
    const id = confirmedSupportOfferId(response, intent)
    if (!id) throw new AdminRequestError(200)
    pending.value = null
    reviewing.value = false
    created.value = { id, pack, priceCfa: intent.body.basePriceCfa, outOfStock: intent.body.outOfStock }
    emit('changed')
  } catch (error) {
    if (generation !== shopGeneration) return
    problem.value = supportOfferError(error)
    const status = error instanceof AdminRequestError ? error.status : undefined
    const ambiguous = isTemporaryAdminFailure(error) || status === undefined || (status >= 200 && status < 300) ||
      (retrying && (status === 401 || status === 403))
    if (!ambiguous) {
      pending.value = null
      reviewing.value = false
      if (error instanceof AdminRequestError && error.code === 'catalog_library_item_unavailable') {
        const reason = problem.value
        clearSelection()
        problem.value = reason
        listRetry.value++
      }
    }
  } finally {
    if (generation === shopGeneration) writing.value = false
  }
}

function startAnother() {
  created.value = null
  clearSelection()
  listRetry.value++
}
</script>

<template>
  <div class="support-offer">
    <header class="support-shop">
      <span class="subtle">{{ t('Shop', 'Boutique') }}</span>
      <strong>{{ shop.name }}</strong>
      <span v-if="shop.reference" class="subtle">{{ shop.reference }}</span>
    </header>

    <section v-if="created" class="support-complete" role="status">
      <h3>{{ t('Inactive offer created', 'Offre inactive créée') }}</h3>
      <p><strong>{{ packTitle(created.pack) }}</strong> · {{ packBrand(created.pack) }} · {{ packSize(created.pack) }}</p>
      <p>{{ formatPrice(created.priceCfa) }} · {{ formatStock(created.outOfStock) }}</p>
      <p class="subtle">{{ t('The shop can review and activate this offer in SequoVendor.', 'La boutique peut vérifier et activer cette offre dans SequoVendor.') }}</p>
      <div class="support-actions">
        <button type="button" class="primary" @click="emit('openListings')">{{ t('View shop listings', 'Voir les offres de la boutique') }}</button>
        <button type="button" class="secondary" @click="startAnother">{{ t('Create another offer', 'Créer une autre offre') }}</button>
      </div>
    </section>

    <template v-else>
      <p v-if="problem" class="error-text" role="alert">{{ problem }}</p>
      <div v-if="pending && !writing" class="support-retry">
        <p>{{ t('Creation is unconfirmed. Retry the same request or check this shop’s catalog.', 'La création reste à confirmer. Relancez la même demande ou vérifiez le catalogue de la boutique.') }}</p>
        <button type="button" class="secondary" @click="createOffer(pending)">{{ t('Retry same request', 'Relancer la même demande') }}</button>
      </div>

      <section v-if="!selection" class="support-library">
        <h3>{{ t('Choose a published pack', 'Choisir un conditionnement publié') }}</h3>
        <form class="support-search" @submit.prevent="updateFilters">
          <label>{{ t('Search the Product Library', 'Rechercher dans la bibliothèque de produits') }}
            <input v-model="search" type="search" maxlength="160" :placeholder="t('Name, brand or barcode', 'Nom, marque ou code-barres')" :disabled="Boolean(openingPack)" />
          </label>
          <label v-if="categories.length">{{ t('Category', 'Catégorie') }}
            <select v-model="category" :disabled="Boolean(openingPack)" @change="updateFilters">
              <option value="">{{ t('All categories', 'Toutes les catégories') }}</option>
              <option v-for="entry in categories" :key="entry.key" :value="entry.key">{{ entry.title }}</option>
            </select>
          </label>
          <button type="submit" class="secondary" :disabled="Boolean(openingPack)">{{ t('Search', 'Rechercher') }}</button>
        </form>
        <p v-if="listPending" class="subtle" role="status">{{ t('Loading published items…', 'Chargement des articles publiés…') }}</p>
        <div v-else-if="listError" class="support-retry">
          <p class="error-text" role="alert">{{ listError }}</p>
          <button type="button" class="secondary" @click="listRetry++">{{ t('Retry', 'Réessayer') }}</button>
        </div>
        <p v-else-if="page && !page.items.length" class="subtle">{{ t('No published item matches this search.', 'Aucun article publié ne correspond à cette recherche.') }}</p>
        <ul v-else-if="page" class="support-packs">
          <li v-for="item in page.items" :key="item.id">
            <button type="button" class="secondary support-pack-choice" :disabled="Boolean(openingPack)" @click="selectPack(item)">
              <span class="support-pack-image">
                <img v-if="supportPackCover(item, coverOrigin)" :src="supportPackCover(item, coverOrigin)!" alt="" loading="lazy" />
              </span>
              <span class="support-identity">
                <strong>{{ packTitle(item) }}</strong>
                <span class="subtle">{{ packBrand(item) }}<template v-if="item.variant"> · {{ item.variant }}</template> · {{ packSize(item) }}</span>
              </span>
              <AdminIcon name="chevron_right" :size="16" />
            </button>
          </li>
        </ul>
        <nav v-if="page && (page.page || page.hasNext)" class="support-page" :aria-label="t('Product Library pages', 'Pages de la bibliothèque de produits')">
          <button type="button" class="secondary" :disabled="page.page === 0 || Boolean(openingPack)"
            @click="filters = { ...filters, page: filters.page - 1 }">{{ t('Previous', 'Précédent') }}</button>
          <span>{{ t('Page', 'Page') }} {{ page.page + 1 }}</span>
          <button type="button" class="secondary" :disabled="!page.hasNext || Boolean(openingPack)"
            @click="filters = { ...filters, page: filters.page + 1 }">{{ t('Next', 'Suivant') }}</button>
        </nav>
      </section>

      <template v-else>
        <div class="support-selection">
          <div class="support-pack-image">
            <img v-if="cover" :src="cover" :alt="t('Approved cover for the selected pack', 'Couverture approuvée du conditionnement choisi')" />
          </div>
          <div class="support-identity">
            <strong>{{ packTitle(selection) }}</strong>
            <span class="subtle">{{ packBrand(selection) }}<template v-if="selection.variant"> · {{ selection.variant }}</template></span>
            <span>{{ packSize(selection) }}</span>
            <span v-if="selection.barcode" class="subtle">{{ t('Barcode', 'Code-barres') }} · {{ selection.barcode }}</span>
            <button v-if="!lockFields" type="button" class="text-button" @click="clearSelection">{{ t('Choose a different pack', 'Choisir un autre conditionnement') }}</button>
          </div>
        </div>

        <GroceryDeliveryNotice :category="selection.category" />

        <form v-if="!reviewing" class="support-offer-form" @submit.prevent="review">
          <label>{{ t('Selling price (CFA)', 'Prix de vente (CFA)') }}
            <input ref="priceField" v-model="price" inputmode="numeric" autocomplete="off" maxlength="10" required />
          </label>
          <label>{{ t('Stock status', 'État du stock') }}
            <select v-model="stock" required>
              <option value="" disabled>{{ t('Choose stock status', 'Choisir l’état du stock') }}</option>
              <option value="in-stock">{{ formatStock(false) }}</option>
              <option value="out-of-stock">{{ formatStock(true) }}</option>
            </select>
          </label>
          <p v-if="price.trim() && parsedPrice === null" class="error-text support-wide" role="status">{{ t('Enter a positive whole CFA amount.', 'Saisissez un montant entier positif en CFA.') }}</p>
          <div class="support-actions support-wide">
            <button type="submit" class="primary" :disabled="parsedPrice === null || !stock">{{ t('Review offer', 'Vérifier l’offre') }}</button>
          </div>
        </form>

        <section v-else class="support-review" aria-labelledby="support-offer-review">
          <h3 id="support-offer-review" ref="confirmationHeading" tabindex="-1">{{ t('Confirm the inactive offer', 'Confirmer l’offre inactive') }}</h3>
          <p>{{ shop.name }} · {{ parsedPrice === null ? '' : formatPrice(parsedPrice) }} · {{ formatStock(stock === 'out-of-stock') }}</p>
          <p class="subtle">{{ t('The offer stays hidden from customers until the shop activates it.', 'L’offre reste masquée aux clients jusqu’à son activation par la boutique.') }}</p>
          <div v-if="!pending || writing" class="support-actions">
            <button type="button" class="primary" :disabled="writing" @click="confirm">{{ writing ? t('Creating…', 'Création…') : t('Create inactive offer', 'Créer l’offre inactive') }}</button>
            <button type="button" class="text-button" :disabled="writing" @click="reviewing = false">{{ t('Edit price or stock', 'Modifier le prix ou le stock') }}</button>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.support-offer, .support-library, .support-complete { display: grid; gap: .85rem; }
.support-offer h3, .support-offer p, .support-offer ul { margin: 0; }
.support-shop, .support-selection, .support-review, .support-complete, .support-retry {
  padding: .8rem 1rem; border: 1px solid var(--line); border-radius: .55rem;
}
.support-shop, .support-page, .support-actions, .support-retry {
  display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .75rem;
}
.support-shop { background: var(--surface-dim); overflow-wrap: anywhere; }
.support-search, .support-offer-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .6rem; align-items: end; }
.support-search button, .support-complete button { justify-self: start; }
.support-search label, .support-offer-form label, .support-identity, .support-review { display: grid; gap: .4rem; min-width: 0; }
.support-wide { grid-column: 1 / -1; }
.support-packs { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: .5rem; padding: 0; list-style: none; }
.support-pack-choice { display: flex; width: 100%; height: 100%; align-items: center; gap: .65rem; padding: .55rem; text-align: start; }
.support-pack-choice .support-identity { flex: 1; }
.support-identity { overflow-wrap: anywhere; }
.support-identity button { justify-self: start; text-align: start; }
.support-selection { display: flex; align-items: center; gap: .85rem; }
.support-pack-image { display: grid; flex: 0 0 auto; place-items: center; width: 3rem; height: 3rem; border-radius: .4rem; overflow: hidden; background: var(--surface-dim); }
.support-selection .support-pack-image { width: 5.5rem; height: 5.5rem; }
.support-pack-image img { display: block; width: 100%; height: 100%; object-fit: contain; }
</style>
