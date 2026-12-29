<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AdminCatalogShopFilter from './AdminCatalogShopFilter.vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import { hasAdminAccess } from './adminPermissions'
import { catalogSvg, readCatalogExport } from './catalogSvgExport'
import { catalogCategoryTitle, catalogShopPath, parseCatalogOverview, parseCatalogShopPage,
  type CatalogOverview, type CatalogShop, type CatalogShopFilters, type CatalogShopStatus } from './adminCatalog'
import type { AdminOperationsArea } from './adminOperationsRealtime'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { parseAdminDirectoryPage, readAdminDirectory, type AdminDirectoryPage } from './adminDirectory'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { formatPaymentCfa } from './paymentDisplay'

const ProductLibraryWorkspace = defineAsyncComponent(() => import('./ProductLibraryWorkspace.vue'))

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
type View = { kind: 'shops' | 'search' | 'unassigned' | 'library' } | { kind: 'shop'; shop: CatalogShop }
type CatalogFilters = CatalogShopFilters & { shopId?: string }

const props = defineProps<{
  request: AdminControlRequest
  refreshKey: number
  active: boolean
  requestLibraryPhoto: (path: string) => Promise<Blob>
  roles: readonly string[]
  initialShop?: CatalogShop
  canAddShop?: boolean
}>()
const emit = defineEmits<{ openProduct: [listing: Listing]; addShop: [] }>()
const emptyFilters = (): CatalogFilters => ({ query: '', status: '', category: '', page: 0 })
const view = ref<View>(props.initialShop ? { kind: 'shop', shop: props.initialShop } : { kind: 'shops' })
const formInput = ref<HTMLInputElement>()
const shopFilter = ref<InstanceType<typeof AdminCatalogShopFilter>>()
const draft = ref('')
const status = ref<CatalogShopStatus>('')
const category = ref('')
const searchShop = ref<CatalogShop>()
const filters = ref(emptyFilters())
let shopFilters = filters.value
const includeArchived = ref(Boolean(props.initialShop))
const shops = ref<AdminDirectoryPage<CatalogShop> & { total?: number }>()
const listings = ref<AdminDirectoryPage<Listing>>()
const overview = ref<CatalogOverview>()
const categories = ref<{ key: string; title: string }[]>([])
const detailedShops = ref(false)
const loading = ref(false)
const exporting = ref(false)
const exportedCount = ref<number>()
const exportFailure = ref<() => string>()
let mounted = true
const retry = ref(0)
const failure = ref<(() => string)>()
let requestVersion = 0
let quietlyReading = false
const shop = computed(() => view.value.kind === 'shop' ? view.value.shop : undefined)
const browsing = computed(() => view.value.kind === 'shops')
const library = computed(() => view.value.kind === 'library')
const libraryVisited = ref(false)
const finding = computed(() => view.value.kind === 'search')
const unassigned = computed(() => view.value.kind === 'unassigned')
const needsSearch = computed(() => finding.value && !filters.value.query && !filters.value.shopId)
const hasFilters = computed(() => Boolean(filters.value.query || filters.value.shopId ||
  filters.value.status || filters.value.category || includeArchived.value))
const result = computed(() => browsing.value ? shops.value : listings.value)
const heading = computed(() => shop.value?.name ?? (browsing.value ? t('Browse by shop', 'Parcourir par boutique')
  : view.value.kind === 'unassigned' ? t('Listings without a shop', 'Produits sans boutique') : t('Find a product', 'Trouver un produit')))
const subtitle = computed(() => {
  if (finding.value) return t('Search listings across shops or narrow the results to one shop.',
    'Recherchez dans les catalogues des boutiques ou limitez les résultats à une seule boutique.')
  if (unassigned.value) return t('Review existing listings that have no shop.', 'Consultez les produits existants sans boutique associée.')
  return undefined
})
const searchLabel = computed(() => browsing.value
  ? t('Shop name or reference', 'Nom ou référence de la boutique')
  : finding.value ? t('Product name, reference, barcode or description', 'Nom, référence, code-barres ou description du produit')
  : t('Product name, reference or description', 'Nom, référence ou description du produit'))
const placeholder = computed(() => browsing.value ? t('Search shops by name or reference…', 'Rechercher une boutique par nom ou référence…')
  : t(finding.value ? 'Name, reference, barcode or description…' : 'Name, reference or description…',
    finding.value ? 'Nom, référence, code-barres ou description…' : 'Nom, référence ou description…'))
const matchingShopTotal = computed(() => browsing.value ? shops.value?.total : undefined)
const availability = computed(() => overview.value?.activeListingCount
  ? new Intl.NumberFormat(adminLanguage.value, { style: 'percent', maximumFractionDigits: 1 })
    .format(overview.value.availableListingCount / overview.value.activeListingCount)
  : '—')
const categoryNames = computed(() => new Map(categories.value.map(entry => [entry.key, entry.title])))
const formatCount = (value: number) => new Intl.NumberFormat(adminLanguage.value).format(value)

async function exportCatalog() {
  if (exporting.value || !hasAdminAccess(props.roles)) return
  exporting.value = true
  exportedCount.value = undefined
  exportFailure.value = undefined
  try {
    const entries = readCatalogExport(await props.request<unknown>('/api/admin/web/catalog/export'))
    if (!mounted || !props.active || !hasAdminAccess(props.roles)) return
    const blob = new Blob([catalogSvg(entries, adminLanguage.value)], { type: 'image/svg+xml;charset=utf-8' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.href = url
    link.download = `sequo-catalog-${new Date().toISOString().slice(0, 10)}.svg`
    document.body.append(link)
    try {
      link.click()
      exportedCount.value = entries.length
    } finally {
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  } catch (error) {
    if (mounted) exportFailure.value = () => displayAdminError(error,
      t('Could not export the catalog. Try again.', 'Impossible d’exporter le catalogue. Réessayez.'))
  } finally {
    if (mounted) exporting.value = false
  }
}

function categoryName(key: string) {
  return catalogCategoryTitle(key, categoryNames.value.get(key))
}

function shopReference(row: CatalogShop) {
  return row.supportReference || referenceText(row, 'id', '')
}

function openView(next: View) {
  if (browsing.value) shopFilters = filters.value
  view.value = next
  if (next.kind === 'library') libraryVisited.value = true
  filters.value = next.kind === 'shops' ? shopFilters : emptyFilters()
  draft.value = filters.value.query
  status.value = filters.value.status
  category.value = filters.value.category
  searchShop.value = undefined
  includeArchived.value = false
  void nextTick(() => formInput.value?.focus())
}

function submitSearch() {
  const query = draft.value.trim()
  filters.value = { query, status: status.value, category: category.value, page: 0, shopId: searchShop.value?.id }
}

function resetSearch() {
  draft.value = ''
  status.value = ''
  category.value = ''
  searchShop.value = undefined
  includeArchived.value = false
  submitSearch()
  void nextTick(() => formInput.value?.focus())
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
watch([() => props.active, () => props.refreshKey], async ([active], _, onCleanup) => {
  if (!active) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const counts = parseCatalogOverview(await props.request<unknown>('/api/admin/web/catalog/overview'))
    if (current) overview.value = counts
  } catch {
    if (current) overview.value = undefined
  }
}, { immediate: true })

watch(() => props.request, async (request, _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  try {
    const entries = await request<unknown>('/api/catalog/categories')
    if (current && Array.isArray(entries)) categories.value = entries.filter(entry =>
      typeof entry?.key === 'string' && typeof entry.title === 'string')
  } catch {
    // Recorded category keys can still be displayed on shop rows.
  }
}, { immediate: true })

async function load(quiet = false) {
  const requestedView = view.value
  const requestedFilters = filters.value
  const requestedArchive = includeArchived.value
  const version = ++requestVersion
  const current = () => version === requestVersion && props.active &&
    view.value === requestedView && filters.value === requestedFilters && includeArchived.value === requestedArchive
  const shouldLoad = props.active && !needsSearch.value && !library.value
  if (!quiet) loading.value = shouldLoad
  if (!shouldLoad) return
  if (quiet) quietlyReading = true

  const { query, page } = filters.value
  try {
    if (browsing.value) {
      try {
        const pageResult = parseCatalogShopPage(await props.request<unknown>(catalogShopPath(requestedFilters)), page)
        if (current()) {
          shops.value = pageResult
          detailedShops.value = true
          failure.value = undefined
        }
      } catch (error) {
        if (!(error instanceof AdminRequestError) || error.status !== 404 || requestedFilters.status || requestedFilters.category) throw error
        const pageResult = await readAdminDirectory<CatalogShop>('merchants', { query, page }, props.request)
        if (current()) {
          shops.value = pageResult
          detailedShops.value = false
          failure.value = undefined
        }
      }
      return
    }

    const shopId = shop.value?.id ?? requestedFilters.shopId
    const shopless = requestedView.kind === 'unassigned'
    const limit = 50
    const params = new URLSearchParams({ page: String(page), limit: String(limit), includeArchived: String(includeArchived.value) })
    if (shopId) params.set('merchantId', shopId)
    if (shopless) {
      params.set('unassigned', 'true')
      params.set('includeInactive', 'true')
    }
    if (query) params.set('q', query)
    const response = await props.request<unknown>(`/api/admin/web/catalog/listings?${params}`)
    if (!current()) return
    const received = parseAdminDirectoryPage<Listing>(response, page, limit)
    if (received.items.some(item => (shopId && item.merchantId !== shopId) || (shopless && item.merchantId != null))) {
      throw new Error('Invalid catalog scope')
    }
    listings.value = received
    failure.value = undefined
  } catch (error) {
    if (current()) failure.value = () => displayAdminError(error,
      t('Could not load these results. Try again.', 'Impossible de charger ces résultats. Réessayez.'))
  } finally {
    if (quiet) quietlyReading = false
    else if (current()) loading.value = false
  }
}
watch([view, filters, includeArchived, retry, () => props.refreshKey, () => props.active], () => { void load() }, { immediate: true })
onBeforeUnmount(() => { mounted = false; requestVersion++ })
function shouldRefresh(areas: ReadonlySet<AdminOperationsArea>) {
  return props.active && !needsSearch.value && (browsing.value
    ? areas.has('MERCHANTS') || areas.has('USERS') : areas.has('CATALOG') || areas.has('MERCHANTS'))
}
function refreshVisible() {
  if (!loading.value && !quietlyReading && props.active && !needsSearch.value) void load(Boolean(result.value))
}
defineExpose({ shouldRefresh, refreshVisible, library })
</script>

<template>
  <section class="catalog-workspace" :aria-label="t('Catalog', 'Catalogue')">
    <dl v-if="!library && !shop && overview" class="catalog-overview" :aria-label="t('Catalog overview', 'Vue d’ensemble du catalogue')">
      <div>
        <dt>{{ t('Shops', 'Boutiques') }}</dt>
        <dd class="catalog-metric-value">{{ formatCount(overview.shopCount) }}</dd>
        <dd class="catalog-metric-note">{{ t('Active', 'Actives') }} {{ formatCount(overview.activeShopCount) }} · {{ t('Other statuses', 'Autres états') }} {{ formatCount(overview.shopCount - overview.activeShopCount) }}</dd>
      </div>
      <div :class="{ 'catalog-metric-current': finding }">
        <dt>{{ t('Products', 'Produits') }}</dt>
        <dd class="catalog-metric-value">{{ formatCount(overview.listingCount) }}</dd>
        <dd class="catalog-metric-note">{{ t('Excludes archived offers', 'Hors offres archivées') }}</dd>
      </div>
      <div :class="{ 'catalog-metric-current': unassigned }">
        <dt>{{ t('Without a shop', 'Sans boutique') }}</dt>
        <dd class="catalog-metric-value">{{ formatCount(overview.unassignedListingCount) }}</dd>
        <dd class="catalog-metric-note">{{ t('Excludes archived offers', 'Hors offres archivées') }}</dd>
      </div>
      <div>
        <dt>{{ t('In stock', 'En stock') }}</dt>
        <dd class="catalog-metric-value">{{ availability }}</dd>
        <dd class="catalog-metric-note">{{ t('Share of active listings', 'Part des produits actifs') }}</dd>
      </div>
    </dl>

    <div class="catalog-toolbar">
      <nav class="catalog-views" :aria-label="t('Catalog views', 'Vues du catalogue')">
        <button type="button" class="text-button" :aria-current="browsing || shop ? 'page' : undefined"
          @click="openView({ kind: 'shops' })">
          {{ t('Shops', 'Boutiques') }}<span v-if="overview" aria-hidden="true">({{ formatCount(overview.shopCount) }})</span>
        </button>
        <button type="button" class="text-button" :aria-current="finding ? 'page' : undefined"
          @click="openView({ kind: 'search' })">{{ t('Find a product', 'Trouver un produit') }}</button>
        <button type="button" class="text-button" :aria-current="unassigned ? 'page' : undefined"
          @click="openView({ kind: 'unassigned' })">
          {{ t('Listings without a shop', 'Produits sans boutique') }}<span v-if="overview" aria-hidden="true">({{ formatCount(overview.unassignedListingCount) }})</span>
        </button>
        <button type="button" class="text-button" :aria-current="library ? 'page' : undefined"
          @click="openView({ kind: 'library' })">{{ t('Product Library', 'Bibliothèque de produits') }}</button>
      </nav>
      <button v-if="hasAdminAccess(roles)" type="button" class="secondary catalog-export" :disabled="exporting"
        @click="exportCatalog">
        <AdminIcon name="download" :size="16" />
        {{ exporting ? t('Preparing SVG…', 'Préparation du SVG…') : t('Export all listings (SVG)', 'Exporter toutes les offres (SVG)') }}
      </button>
    </div>
    <p v-if="exportFailure" class="error-text catalog-export-status" role="alert">{{ exportFailure() }}</p>
    <p v-else-if="exportedCount !== undefined" class="subtle catalog-export-status" role="status">
      {{ t(`SVG generated for ${formatCount(exportedCount)} listings.`, `SVG généré pour ${formatCount(exportedCount)} offres.`) }}
    </p>

    <ProductLibraryWorkspace v-if="libraryVisited" v-show="library" :request="request" :request-photo="requestLibraryPhoto"
      :roles="roles" :active="active && library" :refresh-key="refreshKey" />
    <template v-if="!library">
      <div class="catalog-heading">
        <h2>{{ heading }}</h2>
        <CopyableReference v-if="shop && shopReference(shop)" :reference="shopReference(shop)"
          :label="t('Copy merchant reference', 'Copier la référence du commerçant')" plain />
        <p v-if="subtitle" class="subtle">{{ subtitle }}</p>
      </div>
      <form class="catalog-search" :class="{ 'catalog-listing-search': finding || unassigned }" @submit.prevent="submitSearch">
        <label class="search-field">
          <AdminIcon name="search" :size="17" />
          <input ref="formInput" v-model="draft" type="search" maxlength="160"
            :aria-label="searchLabel" :placeholder="placeholder" />
        </label>
        <template v-if="browsing && detailedShops">
          <select v-model="status" :aria-label="t('Shop status', 'État de la boutique')" @change="submitSearch">
            <option value="">{{ t('All statuses', 'Tous les états') }}</option>
            <option value="ACTIVE">{{ t('Active', 'Actives') }}</option>
            <option value="NOT_ACTIVE">{{ t('Non-active', 'Non actives') }}</option>
          </select>
          <select v-if="categories.length" v-model="category" :aria-label="t('Product category', 'Catégorie de produit')" @change="submitSearch">
            <option value="">{{ t('All categories', 'Toutes les catégories') }}</option>
            <option v-for="entry in categories" :key="entry.key" :value="entry.key">{{ categoryName(entry.key) }}</option>
          </select>
        </template>
        <button v-if="finding" type="button" class="secondary catalog-shop-filter"
          aria-haspopup="dialog" @click="shopFilter?.open()">
          <span>{{ searchShop?.name ?? t('All shops', 'Toutes les boutiques') }}</span>
          <AdminIcon name="expand_more" :size="16" />
        </button>
        <label v-if="!browsing" class="catalog-archived">
          <input type="checkbox" :checked="includeArchived" @change="toggleArchived" />
          {{ unassigned && (overview || detailedShops) ? t('Include archived products', 'Inclure les produits archivés')
            : t('Include inactive and archived', 'Inclure les produits inactifs et archivés') }}
        </label>
        <div class="catalog-search-actions">
          <button v-if="browsing && canAddShop" type="button" class="primary" @click="emit('addShop')">
            <span aria-hidden="true">+</span> {{ t('Add a shop', 'Ajouter une boutique') }}
          </button>
          <button type="submit" class="secondary">{{ t('Search', 'Rechercher') }}</button>
        </div>
      </form>
      <AdminCatalogShopFilter v-if="finding" ref="shopFilter" :request="request" :selected="searchShop"
        @select="searchShop = $event" />

      <p v-if="failure && !result" class="error-text" role="alert">
        {{ failure() }} <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button>
      </p>
      <p v-if="loading && !result" class="subtle" role="status">{{ t('Loading results…', 'Chargement des résultats…') }}</p>
      <div v-else-if="(finding || unassigned) && (needsSearch || (result && !result.items.length))" class="catalog-empty">
        <span class="catalog-empty-icon"><AdminIcon :name="unassigned ? 'inventory_2' : 'search'" :size="28" /></span>
        <div class="catalog-empty-copy" role="status">
          <template v-if="needsSearch">
            <h3>{{ t('Search for a product', 'Recherchez un produit') }}</h3>
            <p>{{ t('Enter a name, reference, verified barcode or description, or choose a shop.',
              'Saisissez un nom, une référence, un code-barres vérifié ou une description, ou choisissez une boutique.') }}</p>
          </template>
          <template v-else-if="result && result.page > 0">
            <h3>{{ t('No products on this page', 'Aucun produit sur cette page') }}</h3>
            <p>{{ t('Go back to the previous page to continue.', 'Revenez à la page précédente pour continuer.') }}</p>
          </template>
          <template v-else-if="unassigned && !hasFilters">
            <h3>{{ t('No products without a shop', 'Aucun produit sans boutique') }}</h3>
            <p>{{ t('All non-archived listings are associated with a shop.',
              'Tous les produits non archivés sont associés à une boutique.') }}</p>
          </template>
          <template v-else>
            <h3>{{ t('No matching products', 'Aucun produit correspondant') }}</h3>
            <p>{{ t('Try a different search or clear the filters.', 'Essayez une autre recherche ou réinitialisez les filtres.') }}</p>
          </template>
        </div>
        <button v-if="!needsSearch && hasFilters" class="secondary" type="button" @click="resetSearch">
          {{ t('Clear filters', 'Réinitialiser les filtres') }}
        </button>
      </div>
      <p v-else-if="result && !result.items.length" class="subtle" role="status">
        {{ browsing ? t('No shops found.', 'Aucune boutique trouvée.') : t('No matching listings.', 'Aucun produit correspondant.') }}
        <button v-if="hasFilters" class="text-button" type="button" @click="resetSearch">
          {{ t('Clear filters', 'Réinitialiser les filtres') }}
        </button>
      </p>

      <div v-if="result?.items.length || (result && result.page > 0)" class="catalog-table-frame">
        <div v-if="result.items.length" class="resource-table-wrap">
          <table v-if="browsing && shops" class="resource-table catalog-shops">
            <thead><tr>
              <th scope="col">{{ t('Shop', 'Boutique') }}</th>
              <th scope="col">{{ t('Reference', 'Référence') }}</th>
              <th v-if="detailedShops" scope="col">{{ t('Product categories', 'Catégories vendues') }}</th>
              <th v-if="detailedShops" scope="col" class="catalog-listing-count">{{ t('Products', 'Produits') }}</th>
              <th scope="col">{{ t('Status', 'État') }}</th>
              <th scope="col" class="catalog-row-action">{{ t('Actions', 'Actions') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="row in shops.items" :key="row.id">
                <td><strong>{{ row.name }}</strong></td>
                <td class="catalog-reference">{{ shopReference(row) || '—' }}</td>
                <td v-if="detailedShops">
                  <span v-if="!row.categories?.length" class="subtle">—</span>
                  <span v-else class="catalog-categories">
                    <span v-for="key in row.categories" :key="key" class="catalog-category">{{ categoryName(key) }}</span>
                  </span>
                </td>
                <td v-if="detailedShops" class="catalog-listing-count">{{ row.listingCount == null ? '—' : formatCount(row.listingCount) }}</td>
                <td>
                  <span class="catalog-status" :class="{ 'catalog-status-active': row.status === 'ACTIVE' }">
                    {{ formatAdminCode(row.status, adminLanguage) }}
                  </span>
                </td>
                <td class="catalog-row-action"><button type="button" class="secondary" @click="openView({ kind: 'shop', shop: row })">
                  {{ t('View products', 'Voir les produits') }} <AdminIcon name="arrow_forward" :size="14" />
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

        <div v-if="matchingShopTotal !== undefined || result.page > 0 || result.hasNext" class="catalog-table-footer">
          <p v-if="matchingShopTotal !== undefined && result.items.length" class="subtle">
            {{ t('Showing', 'Affichage de') }}
            {{ formatCount(result.page * result.limit + 1) }}–{{ formatCount(result.page * result.limit + result.items.length) }}
            {{ t('of', 'sur') }} {{ formatCount(matchingShopTotal) }}
          </p>
          <nav v-if="result.page > 0 || result.hasNext" class="catalog-pages" :aria-label="t('Result pages', 'Pages de résultats')">
            <button class="secondary" type="button" :disabled="!result.page" @click="movePage(-1)">{{ t('Previous', 'Précédent') }}</button>
            <span>{{ t('Page', 'Page') }} {{ result.page + 1 }}</span>
            <button class="secondary" type="button" :disabled="!result.hasNext" @click="movePage(1)">{{ t('Next', 'Suivant') }}</button>
          </nav>
        </div>
      </div>
      <p v-if="failure && result" class="subtle" role="status">
        {{ t('Catalog results could not be refreshed. Showing the last loaded results.', 'Impossible d’actualiser le catalogue. Les derniers résultats chargés restent affichés.') }}
        <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button>
      </p>
    </template>
  </section>
</template>

<style scoped>
.catalog-workspace { display: grid; gap: .9rem; min-width: 0; }
.catalog-overview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12.5rem), 1fr));
  gap: .75rem;
  margin: 0 0 .35rem;
}
.catalog-overview > div {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: .2rem .4rem;
  padding: .8rem 1rem;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 5px;
}
.catalog-overview > .catalog-metric-current { border-color: var(--green); }
.catalog-overview dt { color: var(--ink-soft); font-weight: 650; }
.catalog-metric-value {
  order: -1;
  margin: 0;
  color: var(--ink);
  font-size: 1.4rem;
  font-weight: 720;
  font-variant-numeric: tabular-nums;
}
.catalog-metric-note { flex-basis: 100%; margin: 0; color: var(--muted); font-size: .75rem; }
.catalog-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; min-width: 0; }
.catalog-toolbar .catalog-views { flex: 1 1 33rem; min-width: 0; }
.catalog-export { margin-inline-start: auto; }
.catalog-export-status { margin: 0; }
.catalog-views {
  display: flex;
  align-items: stretch;
  gap: .3rem;
  padding-inline: 3px;
  overflow-x: auto;
  border-bottom: 1px solid var(--line);
}
.catalog-views .text-button {
  flex: none;
  min-height: 41px;
  padding: .55rem .65rem;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--muted);
  white-space: nowrap;
}
.catalog-views .text-button[aria-current] {
  border-bottom-color: var(--green);
  color: var(--green-ink);
  font-weight: 700;
}
.catalog-views .text-button:focus-visible { outline-offset: -2px; }
.catalog-heading { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .85rem; min-width: 0; }
.catalog-heading h2 { margin: 0; font-size: 1rem; font-weight: 670; overflow-wrap: anywhere; }
.catalog-heading p { flex-basis: 100%; margin: -.25rem 0 0; }
.catalog-search, .catalog-search-actions, .catalog-pages {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .5rem;
}
.catalog-search > .search-field { flex: 1 1 16rem; min-width: 12rem; max-width: 26rem; }
.catalog-listing-search > .search-field { max-width: none; }
.catalog-search > select { width: auto; max-width: 100%; }
.catalog-shop-filter { display: inline-flex; align-items: center; gap: .4rem; max-width: min(100%, 16rem); }
.catalog-shop-filter span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.catalog-shop-filter svg { flex: none; }
.catalog-search-actions { margin-inline-start: auto; }
.catalog-archived { display: inline-flex; gap: .5rem; align-items: center; margin-inline-start: .35rem; }
.catalog-archived input { flex: none; width: 1rem; height: 1rem; min-height: 0; accent-color: var(--green); }
.catalog-workspace > .subtle { margin: 0; }
.catalog-empty {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: .75rem;
  min-height: 14rem;
  padding: 1.65rem 1rem;
  border: 1px solid var(--line);
  border-radius: 5px;
  background: var(--surface);
  text-align: center;
}
.catalog-empty-icon {
  display: grid;
  width: 3.75rem;
  height: 3.75rem;
  place-items: center;
  border-radius: 50%;
  color: var(--green-ink);
  background: var(--dispatch-attention);
}
.catalog-empty-copy { max-width: 33rem; }
.catalog-empty-copy h3 { margin: 0; font-size: 1rem; }
.catalog-empty-copy p { margin: .35rem 0 0; color: var(--muted); }
.catalog-table-frame { min-width: 0; border: 1px solid var(--line); border-radius: 5px; background: var(--surface); }
.catalog-table-frame .resource-table-wrap { border: 0; border-radius: 4px; }
.catalog-shops { min-width: 40rem; }
.catalog-reference, .catalog-listing-count { font-variant-numeric: tabular-nums; white-space: nowrap; }
.catalog-listing-count, .catalog-row-action { text-align: end; }
.catalog-row-action button { min-height: 32px; padding-block: .3rem; }
.catalog-category, .catalog-status {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  border-radius: 4px;
  padding: .12rem .45rem;
  background: var(--surface-soft);
  font-size: .75rem;
}
.catalog-categories { display: flex; flex-wrap: wrap; gap: .25rem; }
.catalog-category { border: 1px solid var(--line); }
.catalog-status::before { content: ''; width: .36rem; height: .36rem; border-radius: 50%; background: currentColor; }
.catalog-status-active { color: var(--green-ink); background: var(--dispatch-attention); }
.catalog-workspace .resource-table small:empty { display: none; }
.catalog-workspace .resource-table td:last-child { width: 1%; white-space: nowrap; }
.catalog-table-footer { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; padding: .45rem .7rem; }
.catalog-table-footer p { margin: 0; }
.catalog-pages { margin-inline-start: auto; }
@media (max-width: 560px) {
  .catalog-search > .search-field { flex-basis: 100%; max-width: none; }
  .catalog-search-actions { margin-inline-start: 0; }
}
</style>
