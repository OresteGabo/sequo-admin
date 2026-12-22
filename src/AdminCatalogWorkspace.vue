<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { parseAdminDirectoryPage, readAdminDirectory, type AdminDirectoryPage } from './adminDirectory'
import { displayAdminError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { formatPaymentCfa } from './paymentDisplay'

const ProductLibraryWorkspace = defineAsyncComponent(() => import('./ProductLibraryWorkspace.vue'))

type Shop = { id: string; name: string; status: string }
type Listing = Record<string, unknown> & {
  id: string
  name: string
  merchantId: string | null
  merchantName?: string | null
  status: string
  priceCfa: number | null
  outOfStock?: boolean
  bargainingEnabled?: boolean
}
type View = { kind: 'shops' | 'search' | 'unassigned' | 'library' } | { kind: 'shop'; shop: Shop }

const props = defineProps<{ request: AdminControlRequest; refreshKey: number; active: boolean; requestLibraryPhoto: (path: string) => Promise<Blob>; requestLibraryTemplate: () => Promise<Blob>; roles: readonly string[] }>()
const emit = defineEmits<{ openProduct: [listing: Listing]; createProduct: [shop?: Shop] }>()
const view = ref<View>({ kind: 'shops' })
const formInput = ref<HTMLInputElement>()
const draft = ref('')
const filters = ref({ query: '', page: 0 })
let shopFilters = filters.value
const includeArchived = ref(false)
const shops = ref<AdminDirectoryPage<Shop>>()
const listings = ref<AdminDirectoryPage<Listing>>()
const loading = ref(false)
const failure = ref<(() => string)>()
const retry = ref(0)
const shop = computed(() => view.value.kind === 'shop' ? view.value.shop : undefined)
const browsing = computed(() => view.value.kind === 'shops')
const library = computed(() => view.value.kind === 'library')
const libraryVisited = ref(false)
const needsSearch = computed(() => view.value.kind === 'search' && !filters.value.query)
const result = computed(() => browsing.value ? shops.value : listings.value)
const heading = computed(() => library.value ? t('Product Library', 'Bibliothèque de produits') : shop.value?.name ?? (browsing.value
  ? t('Browse by shop', 'Parcourir par boutique')
  : view.value.kind === 'unassigned' ? t('Listings without a shop', 'Produits sans boutique') : t('Find a product', 'Trouver un produit')))
const searchLabel = computed(() => browsing.value
  ? t('Shop name or reference', 'Nom ou référence de la boutique')
  : t('Product name or reference', 'Nom ou référence du produit'))

function openView(next: View) {
  if (browsing.value) shopFilters = filters.value
  view.value = next
  if (next.kind === 'library') libraryVisited.value = true
  filters.value = next.kind === 'shops' ? shopFilters : { query: '', page: 0 }
  draft.value = filters.value.query
  if (next.kind !== 'shops') includeArchived.value = false
  void nextTick(() => formInput.value?.focus())
}

function submitSearch() {
  const query = draft.value.trim()
  if (view.value.kind === 'search' && !query) return
  filters.value = { query, page: 0 }
}
function toggleArchived(event: Event) {
  includeArchived.value = (event.target as HTMLInputElement).checked
  if (filters.value.page !== 0) filters.value = { ...filters.value, page: 0 }
}
function movePage(delta: number) {
  filters.value = { ...filters.value, page: filters.value.page + delta }
}
function clearResults() {
  shops.value = undefined
  listings.value = undefined
  failure.value = undefined
}

watch([view, filters, includeArchived], clearResults, { flush: 'sync' })
watch([view, filters, includeArchived, retry, () => props.refreshKey, () => props.active], async (_, __, onCleanup) => {
  const requestedView = view.value
  const requestedFilters = filters.value
  const requestedArchive = includeArchived.value
  let activeRequest = true
  const current = () => activeRequest && props.active &&
    view.value === requestedView && filters.value === requestedFilters && includeArchived.value === requestedArchive
  onCleanup(() => { activeRequest = false })
  loading.value = props.active && !needsSearch.value && !library.value
  if (!loading.value) return

  const { query, page } = filters.value
  try {
    if (browsing.value) {
      const result = await readAdminDirectory<Shop>('merchants', { query, page }, props.request)
      if (current()) {
        shops.value = result
        failure.value = undefined
      }
      return
    }

    const shopId = shop.value?.id
    const unassigned = view.value.kind === 'unassigned'
    const limit = 50
    const params = new URLSearchParams({ page: String(page), limit: String(limit), includeArchived: String(includeArchived.value) })
    if (shopId) params.set('merchantId', shopId)
    if (unassigned) params.set('unassigned', 'true')
    if (query) params.set('q', query)
    const response = await props.request<unknown>(`/api/admin/web/catalog/listings?${params}`)
    if (!current()) return
    const received = parseAdminDirectoryPage<Listing>(response, page, limit)
    if (received.items.some(item => (shopId && item.merchantId !== shopId) || (unassigned && item.merchantId != null))) {
      throw new Error('Invalid catalog scope')
    }
    listings.value = received
    failure.value = undefined
  } catch (error) {
    if (current()) failure.value = () => displayAdminError(error,
      t('Could not load these results. Try again.', 'Impossible de charger ces résultats. Réessayez.'))
  } finally {
    if (current()) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <section class="panel catalog-workspace" aria-labelledby="catalog-view-heading">
    <div class="section-caption catalog-heading">
      <div>
        <h2 id="catalog-view-heading">{{ heading }}</h2>
        <p v-if="browsing">{{ t('Choose a shop to manage its listings.', 'Choisissez une boutique pour gérer ses produits.') }}</p>
        <p v-else-if="shop">
          <CopyableReference :reference="referenceText(shop, 'id', '')" :label="t('Copy merchant reference', 'Copier la référence du commerçant')" plain />
        </p>
      </div>
      <button v-if="!library" type="button" class="primary" @click="emit('createProduct', shop)">
        <span aria-hidden="true">+</span> {{ t('Create product', 'Créer un produit') }}
      </button>
    </div>

    <nav class="catalog-views" :aria-label="t('Catalog views', 'Vues du catalogue')">
      <button type="button" class="secondary" :aria-current="browsing ? 'page' : undefined"
        @click="openView({ kind: 'shops' })">{{ t('Shops', 'Boutiques') }}</button>
      <button type="button" class="secondary" :aria-current="view.kind === 'search' ? 'page' : undefined"
        @click="openView({ kind: 'search' })">{{ t('Find a product', 'Trouver un produit') }}</button>
      <button type="button" class="text-button" :aria-current="view.kind === 'unassigned' ? 'page' : undefined"
        @click="openView({ kind: 'unassigned' })">{{ t('Listings without a shop', 'Produits sans boutique') }}</button>
      <button type="button" class="secondary" :aria-current="library ? 'page' : undefined"
        @click="openView({ kind: 'library' })">{{ t('Product Library', 'Bibliothèque de produits') }}</button>
    </nav>

    <ProductLibraryWorkspace v-if="libraryVisited" v-show="library" :request="request" :request-photo="requestLibraryPhoto" :request-template="requestLibraryTemplate"
      :roles="roles" :active="active && library" :refresh-key="refreshKey" />
    <template v-if="!library">
    <form class="catalog-search" @submit.prevent="submitSearch">
      <label class="search-field">
        <AdminIcon name="search" :size="17" />
        <input ref="formInput" v-model="draft" type="search" maxlength="160"
          :aria-label="searchLabel" :placeholder="searchLabel" :required="view.kind === 'search'" />
      </label>
      <button type="submit" class="secondary">{{ t('Search', 'Rechercher') }}</button>
      <label v-if="!browsing" class="catalog-archived">
        <input type="checkbox" :checked="includeArchived" @change="toggleArchived" />
        {{ t('Include inactive and archived', 'Inclure les produits inactifs et archivés') }}
      </label>
    </form>

    <p v-if="failure && !result" class="error-text" role="alert">
      {{ failure() }} <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button>
    </p>
    <p v-if="needsSearch" class="subtle">
      {{ t('Search across shops by product name or reference.', 'Recherchez dans toutes les boutiques par nom ou référence de produit.') }}
    </p>
    <p v-else-if="loading && !result" class="subtle" role="status">{{ t('Loading results…', 'Chargement des résultats…') }}</p>
    <p v-else-if="result && !result.items.length" class="subtle" role="status">
      {{ browsing ? t('No shops found.', 'Aucune boutique trouvée.') : t('No matching listings.', 'Aucun produit correspondant.') }}
    </p>

    <div v-if="result?.items.length" class="resource-table-wrap">
      <table v-if="browsing && shops" class="resource-table catalog-shops">
        <thead><tr>
          <th scope="col">{{ t('Shop', 'Boutique') }}</th>
          <th scope="col">{{ t('Status', 'État') }}</th>
          <th scope="col"><span class="sr-only">{{ t('View products', 'Voir les produits') }}</span></th>
        </tr></thead>
        <tbody>
          <tr v-for="row in shops.items" :key="row.id">
            <td><strong>{{ row.name }}</strong><small>{{ referenceText(row, 'id', '') }}</small></td>
            <td>{{ formatAdminCode(row.status, adminLanguage) }}</td>
            <td><button type="button" class="text-button" @click="openView({ kind: 'shop', shop: row })">
              {{ t('View products', 'Voir les produits') }} <AdminIcon name="chevron_right" :size="15" />
            </button></td>
          </tr>
        </tbody>
      </table>
      <table v-else-if="listings" class="resource-table catalog-listings">
        <thead><tr>
          <th scope="col">{{ t('Product', 'Produit') }}</th>
          <th v-if="!shop" scope="col">{{ t('Shop', 'Boutique') }}</th>
          <th scope="col">{{ t('Status', 'État') }}</th>
          <th scope="col">{{ t('Price', 'Prix') }}</th>
          <th scope="col"><span class="sr-only">{{ t('Manage', 'Gérer') }}</span></th>
        </tr></thead>
        <tbody>
          <tr v-for="row in listings.items" :key="row.id">
            <td><strong>{{ row.name }}</strong><small>{{ referenceText(row, 'id', '') }}</small></td>
            <td v-if="!shop">
              {{ row.merchantName || (row.merchantId ? t('Shop name unavailable', 'Nom de boutique indisponible') : t('No shop', 'Sans boutique')) }}
              <small v-if="row.merchantId">{{ referenceText(row, 'merchantId', '') }}</small>
            </td>
            <td>
              {{ formatAdminCode(row.status, adminLanguage) }}
              <small v-if="row.outOfStock && row.status === 'ACTIVE'">{{ t('Out of stock', 'En rupture de stock') }}</small>
            </td>
            <td class="money-cell">
              {{ row.priceCfa == null ? '—' : formatPaymentCfa(row.priceCfa, adminLanguage) }}
              <small v-if="row.bargainingEnabled">{{ t('Negotiable', 'Négociable') }}</small>
            </td>
            <td><button type="button" class="text-button" @click="emit('openProduct', row)">
              {{ t('Manage', 'Gérer') }} <AdminIcon name="chevron_right" :size="15" />
            </button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <nav v-if="result && (result.page > 0 || result.hasNext)" class="catalog-pages" :aria-label="t('Result pages', 'Pages de résultats')">
      <button class="secondary" type="button" :disabled="!result.page" @click="movePage(-1)">{{ t('Previous', 'Précédent') }}</button>
      <span>{{ t('Page', 'Page') }} {{ result.page + 1 }}</span>
      <button class="secondary" type="button" :disabled="!result.hasNext" @click="movePage(1)">{{ t('Next', 'Suivant') }}</button>
    </nav>
    <p v-if="failure && result" class="subtle" role="status">
      {{ t('Catalog results could not be refreshed. Showing the last loaded results.', 'Impossible d’actualiser le catalogue. Les derniers résultats chargés restent affichés.') }}
      <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button>
    </p>
    </template>
  </section>
</template>

<style scoped>
.catalog-workspace { display: grid; gap: 1rem; }
.catalog-heading { margin: 0; gap: .75rem; align-items: flex-start; }
.catalog-views, .catalog-search, .catalog-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; }
.catalog-views [aria-current] { border-color: var(--accent); background: var(--surface-dim); }
.catalog-search > .search-field { flex: 0 1 24rem; max-width: 100%; }
.catalog-archived { display: inline-flex; gap: .5rem; align-items: center; margin-inline-start: .35rem; }
.catalog-archived input { flex: none; width: 1rem; height: 1rem; min-height: 0; }
.catalog-search + .subtle { margin: 0; }
.catalog-workspace .resource-table small:empty { display: none; }
.catalog-workspace .resource-table td:last-child { width: 1%; white-space: nowrap; }
.catalog-pages { justify-content: flex-end; }
</style>
