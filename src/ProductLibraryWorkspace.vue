<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { catalogCategoryTitle } from './adminCatalog'
import CopyableReference from './CopyableReference.vue'
import ProductLibraryCategoryGuide from './ProductLibraryCategoryGuide.vue'
import ProductLibraryEditor from './ProductLibraryEditor.vue'
import ProductLibraryBrands from './ProductLibraryBrands.vue'
import ProductLibraryRequests from './ProductLibraryRequests.vue'
import ProductLibraryOfferLinks from './ProductLibraryOfferLinks.vue'
import type { AdminControlRequest } from './adminControls'
import { hasAdminRole } from './adminPermissions'
import type { AdminDirectoryPage } from './adminDirectory'
import { t } from './adminLocale'
import {
  displayPackSummary, libraryError, libraryPack, libraryPage, packagedBrandsPath, packagedItemsPageSize,
  packBrand, packDraft, packPath, packSearch, packStateLabel, packStates, packTitle,
  type LibraryBrand, type LibraryCategory, type LibraryFamily, type LibraryPack, type PackFilters, type PackFormDraft,
} from './adminPackagedItems'

const props = defineProps<{
  request: AdminControlRequest
  requestPhoto: (path: string) => Promise<Blob>
  roles: readonly string[]
  refreshKey: number
  active: boolean
}>()
const tab = ref<'items' | 'brands' | 'requests' | 'offer-links'>('items')
const offerReviewVisited = ref(false)
const canEdit = computed(() => hasAdminRole(props.roles, 'ADMIN'))
const canPublish = computed(() => hasAdminRole(props.roles, 'STAFF_MANAGER'))
const queryInput = ref<HTMLInputElement>()
const query = ref('')
const filterCategory = ref('')
const filterStatus = ref('')
const filterBrandId = ref('')
const missingCover = ref(false)
const filters = ref<PackFilters>({ query: '', category: '', status: '', brandId: '', missingCover: false, page: 0 })
const list = ref<AdminDirectoryPage<LibraryPack> | null>(null)
const loading = ref(false)
const readError = ref('')
const retry = ref(0)
const categories = ref<LibraryCategory[]>([])
const categoryGuide = ref<InstanceType<typeof ProductLibraryCategoryGuide>>()
const families = ref<LibraryFamily[]>([])
const brands = ref<LibraryBrand[]>([])
const directoryError = ref('')
const brandPage = ref(-1)
const moreBrands = ref(false)
const brandLoading = ref(false)
const editor = ref<{ key: string; item: LibraryPack | null; seed?: Partial<PackFormDraft> } | null>(null)
const opening = ref('')
const openError = ref('')
let openGeneration = 0
const showingItems = computed(() => props.active && tab.value === 'items')
const emptyState = computed(() => {
  if (loading.value || readError.value || !list.value || list.value.items.length) return null
  if (list.value.page > 0) return 'page'
  const { query, category, status, brandId, missingCover } = filters.value
  return query || category || status || brandId || missingCover ? 'filtered' : 'library'
})

function submitFilters() {
  filters.value = { query: query.value.trim(), category: filterCategory.value,
    status: filterStatus.value, brandId: filterBrandId.value, missingCover: missingCover.value, page: 0 }
}

function resetFilters() {
  query.value = ''
  filterCategory.value = ''
  filterStatus.value = ''
  filterBrandId.value = ''
  missingCover.value = false
  submitFilters()
  void nextTick(() => queryInput.value?.focus())
}

function selectTab(next: typeof tab.value) {
  opening.value = ''
  openGeneration++
  if (next === 'offer-links') offerReviewVisited.value = true
  tab.value = next
}

async function loadBrands(reset = true) {
  if (brandLoading.value) return
  const page = reset ? 0 : brandPage.value + 1
  const limit = 50
  brandLoading.value = true
  try {
    const result = libraryPage<LibraryBrand>(await props.request<unknown>(`${packagedBrandsPath}?page=${page}&limit=${limit}`), page, limit)
    brands.value = reset ? result.items : [...brands.value, ...result.items.filter(brand => !brands.value.some(shown => shown.id === brand.id))]
    brandPage.value = page
    moreBrands.value = result.hasNext
  } finally {
    brandLoading.value = false
  }
}

async function loadMoreBrands() {
  try { await loadBrands(false) }
  catch (error) { directoryError.value = libraryError(error, t('More brands could not be loaded.', 'Impossible de charger d’autres marques.')) }
}

async function loadDirectories() {
  directoryError.value = ''
  const results = await Promise.allSettled([
    props.request<LibraryCategory[]>('/api/catalog/categories').then(value => {
      if (!Array.isArray(value)) throw new Error('Invalid category list')
      categories.value = value
    }),
    props.request<LibraryFamily[]>('/api/catalog/product-references/essentials').then(value => {
      if (!Array.isArray(value)) throw new Error('Invalid family list')
      families.value = value
    }),
    loadBrands(),
  ])
  const rejected = results.find(item => item.status === 'rejected')
  if (rejected?.status === 'rejected') {
    directoryError.value = libraryError(rejected.reason, t('Some categories, families or brands could not be loaded.', 'Impossible de charger certaines catégories, familles ou marques.'))
  }
}

watch(() => props.active, active => { if (active && !categories.value.length) void loadDirectories() }, { immediate: true })
watch(filters, () => { list.value = null }, { flush: 'sync' })
watch([showingItems, filters, retry, () => props.refreshKey], async (_, __, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  if (!showingItems.value) return
  const requested = filters.value
  loading.value = true
  readError.value = ''
  try {
    const response = await props.request<unknown>(packSearch(requested))
    if (!current) return
    const result = libraryPage<LibraryPack>(response, requested.page)
    list.value = { ...result, items: result.items.map(value => libraryPack(value)) }
  } catch (error) {
    if (current) readError.value = libraryError(error, t('Could not load packaged items. Try again.', 'Impossible de charger les articles emballés. Réessayez.'))
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })

onBeforeUnmount(() => { openGeneration++ })

async function openItem(summary: LibraryPack) {
  const version = ++openGeneration
  opening.value = summary.id
  openError.value = ''
  try {
    const response = await props.request<unknown>(packPath(summary.id))
    if (version === openGeneration) editor.value = { key: summary.id, item: libraryPack(response, summary.id) }
  } catch (error) {
    if (version === openGeneration) openError.value = libraryError(error, t('This item could not be opened.', 'Impossible d’ouvrir cet article.'))
  } finally {
    if (version === openGeneration) opening.value = ''
  }
}

function closeEditor() {
  editor.value = null
  retry.value++
  void nextTick(() => queryInput.value?.focus())
}

function prepareDraft(seed?: Partial<PackFormDraft>) {
  selectTab('items')
  editor.value = { key: 'new', item: null, seed }
}
</script>

<template>
  <div class="product-library-workspace" :class="{ 'pack-editor-active': editor && active }">
    <ProductLibraryEditor v-if="editor" :key="editor.key" :item="editor.item" :seed="editor.seed" :request="request" :request-photo="requestPhoto"
      :categories="categories" :families="families" :brands="brands" :more-brands="moreBrands"
      :can-edit="canEdit" :can-publish="canPublish" @load-more-brands="loadMoreBrands"
      @family-created="family => families = [...families.filter(value => value.id !== family.id), family]"
      @brand-created="brand => brands = [brand, ...brands.filter(value => value.id !== brand.id)]"
      @category-guide="categoryGuide?.open($event)"
      @field-help="(trigger, topic) => categoryGuide?.open(trigger, topic)"
      @close="closeEditor" @saved="retry++" />
    <template v-else>
      <div class="library-navigation">
        <nav class="library-tabs" :aria-label="t('Product Library views', 'Vues de la bibliothèque de produits')">
          <button type="button" class="secondary" :aria-current="tab === 'items' ? 'page' : undefined" @click="selectTab('items')">{{ t('Packaged items', 'Articles emballés') }}</button>
          <button type="button" class="secondary" :aria-current="tab === 'brands' ? 'page' : undefined" @click="selectTab('brands')">{{ t('Brands', 'Marques') }}</button>
          <button type="button" class="secondary" :aria-current="tab === 'requests' ? 'page' : undefined" @click="selectTab('requests')">{{ t('Missing item requests', 'Demandes d’articles manquants') }}</button>
          <button v-if="canEdit" type="button" class="secondary" :aria-current="tab === 'offer-links' ? 'page' : undefined"
            @click="selectTab('offer-links')">{{ t('Review offer links', 'Vérifier les liens d’offres') }}</button>
        </nav>
        <button type="button" class="text-button library-category-guide" aria-haspopup="dialog"
          @click="categoryGuide?.open($event.currentTarget as HTMLButtonElement)">
          <AdminIcon name="help" :size="16" /> {{ t('Category guide', 'Guide des catégories') }}
        </button>
      </div>
      <template v-if="tab === 'items'">
        <div class="section-caption library-heading">
          <div>
            <h3>{{ t('Packaged items', 'Articles emballés') }}</h3>
            <p>{{ t('Manage the exact packs sellers can select for their shop offers.', 'Gérez les articles précis que les commerçants peuvent sélectionner pour leurs offres.') }}</p>
          </div>
          <button v-if="canEdit && emptyState !== 'library'" type="button" class="primary" @click="prepareDraft()">
            <span aria-hidden="true">+</span> {{ t('New packaged item', 'Nouvel article emballé') }}
          </button>
        </div>
        <form class="library-filters" @submit.prevent="submitFilters">
          <label class="search-field">
            <AdminIcon name="search" :size="17" />
            <input ref="queryInput" v-model="query" type="search" maxlength="160" :aria-label="t('Product name, brand or barcode', 'Nom, marque ou code-barres')"
              :placeholder="t('Product name, brand or barcode', 'Nom, marque ou code-barres')" />
          </label>
          <label class="sr-only" for="product-library-category">{{ t('Category', 'Catégorie') }}</label>
          <select id="product-library-category" v-model="filterCategory">
            <option value="">{{ t('All categories', 'Toutes les catégories') }}</option>
            <option v-for="category in categories" :key="category.key" :value="category.key">{{ catalogCategoryTitle(category.key, category.title) }}</option>
          </select>
          <label class="sr-only" for="product-library-status">{{ t('Lifecycle', 'État de publication') }}</label>
          <select id="product-library-status" v-model="filterStatus">
            <option value="">{{ t('All states', 'Tous les états') }}</option>
            <option v-for="status in packStates" :key="status" :value="status">{{ packStateLabel(status) }}</option>
          </select>
          <div class="library-brand-filter">
            <label class="sr-only" for="product-library-brand">{{ t('Brand', 'Marque') }}</label>
            <select id="product-library-brand" v-model="filterBrandId">
              <option value="">{{ t('All brands', 'Toutes les marques') }}</option>
              <option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option>
            </select>
            <button v-if="moreBrands" class="text-button" type="button" :disabled="brandLoading" @click="loadMoreBrands">{{ t('More brands', 'Plus de marques') }}</button>
          </div>
          <div class="library-filter-actions">
            <label class="library-missing"><input v-model="missingCover" type="checkbox" />{{ t('Missing approved cover', 'Sans couverture approuvée') }}</label>
            <button type="submit" class="secondary">{{ t('Search', 'Rechercher') }}</button>
          </div>
        </form>
        <p v-if="directoryError" class="error-text" role="alert">{{ directoryError }} <button type="button" class="text-button" @click="loadDirectories">{{ t('Retry', 'Réessayer') }}</button></p>
        <p v-if="openError" class="error-text" role="alert">{{ openError }}</p>
        <p v-if="readError" class="error-text" role="alert">{{ readError }} <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button></p>
        <p v-if="loading && !list?.items.length" role="status" class="subtle">{{ t('Loading packaged items…', 'Chargement des articles emballés…') }}</p>
        <div v-else-if="emptyState" class="library-empty">
          <div class="library-empty-icon"><AdminIcon :name="emptyState === 'library' ? 'inventory_2' : 'search'" :size="29" /></div>
          <div class="library-empty-copy" role="status">
            <template v-if="emptyState === 'library'">
              <h4>{{ t('No packaged items yet', 'Aucun article emballé pour le moment') }}</h4>
              <p v-if="canEdit">{{ t('Add a pack with the exact brand, formulation and size sellers can offer.', 'Ajoutez un article avec la marque, la formulation et le conditionnement exacts que les commerçants peuvent proposer.') }}</p>
            </template>
            <template v-else-if="emptyState === 'filtered'">
              <h4>{{ t('No packaged items match these filters', 'Aucun article emballé ne correspond à ces filtres') }}</h4>
              <p>{{ t('Try a different search or reset the filters.', 'Modifiez votre recherche ou réinitialisez les filtres.') }}</p>
            </template>
            <h4 v-else>{{ t('No packaged items on this page', 'Aucun article emballé sur cette page') }}</h4>
          </div>
          <button v-if="emptyState === 'library' && canEdit" type="button" class="primary" @click="prepareDraft()">
            <span aria-hidden="true">+</span> {{ t('New packaged item', 'Nouvel article emballé') }}
          </button>
          <button v-else-if="emptyState === 'filtered'" type="button" class="secondary" @click="resetFilters">
            {{ t('Reset filters', 'Réinitialiser les filtres') }}
          </button>
        </div>
        <div v-if="list?.items.length" class="resource-table-wrap">
          <table class="resource-table library-table">
            <thead>
              <tr><th scope="col">{{ t('Packaged item', 'Article emballé') }}</th><th scope="col">{{ t('Brand', 'Marque') }}</th>
                <th scope="col">{{ t('Selling pack', 'Conditionnement vendu') }}</th><th scope="col">{{ t('Lifecycle', 'État de publication') }}</th>
                <th scope="col">{{ t('Cover', 'Couverture') }}</th><th scope="col">{{ t('Linked offers', 'Offres liées') }}</th>
                <th scope="col"><span class="sr-only">{{ t('Open item', 'Ouvrir l’article') }}</span></th></tr>
            </thead>
            <tbody>
              <tr v-for="item in list.items" :key="item.id">
                <td><strong>{{ packTitle(item) }}</strong><small><CopyableReference :reference="item.id" :label="t('Copy item reference', 'Copier la référence de l’article')" plain /></small></td>
                <td>{{ packBrand(item) }}<small v-if="item.variant">{{ item.variant }}</small></td>
                <td>{{ displayPackSummary(packDraft(item)) || item.packSummary || '—' }}</td>
                <td>{{ packStateLabel(item.status) }}</td>
                <td>{{ item.images.some(image => image.cover && image.status === 'APPROVED') ? t('Approved', 'Approuvée') : t('Missing', 'Manquante') }}</td>
                <td>{{ item.linkedOfferCount }}</td>
                <td><button type="button" class="text-button" :disabled="Boolean(opening)" @click="openItem(item)">
                  {{ opening === item.id ? t('Opening…', 'Ouverture…') : canEdit ? t('Manage', 'Gérer') : t('Open', 'Ouvrir') }} <AdminIcon name="chevron_right" :size="15" />
                </button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <nav v-if="list && (list.page > 0 || list.hasNext)" class="library-pages" :aria-label="t('Result pages', 'Pages de résultats')">
          <button class="secondary" type="button" :disabled="!list.page || loading" @click="filters = { ...filters, page: filters.page - 1 }">{{ t('Previous', 'Précédent') }}</button>
          <span>{{ t('Page', 'Page') }} {{ list.page + 1 }}</span>
          <button class="secondary" type="button" :disabled="!list.hasNext || loading" @click="filters = { ...filters, page: filters.page + 1 }">{{ t('Next', 'Suivant') }}</button>
        </nav>
      </template>
      <ProductLibraryBrands v-else-if="tab === 'brands'" :request="request" :can-edit="canEdit" @changed="loadDirectories" />
      <ProductLibraryRequests v-else-if="tab === 'requests'" :request="request" :can-review="canEdit" @open-pack="openItem" @prepare-draft="prepareDraft" />
      <ProductLibraryOfferLinks v-if="offerReviewVisited && canEdit" v-show="tab === 'offer-links'"
        :active="active && tab === 'offer-links'" :request="request" :refresh-key="refreshKey" :can-write="canPublish"
        :brands="brands" :categories="categories" :families="families" :more-brands="moreBrands"
        @load-more-brands="loadMoreBrands" @changed="retry++" />
    </template>
    <ProductLibraryCategoryGuide ref="categoryGuide" :categories="categories" />
  </div>
</template>

<style scoped>
.product-library-workspace { display: grid; gap: .95rem; min-width: 0; }
.library-navigation { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .3rem .6rem; }
.library-category-guide { flex: none; }
.library-tabs, .library-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.library-tabs .secondary { min-height: 2rem; padding: .3rem .75rem; border-radius: 999px; border-color: var(--line); }
.library-tabs .secondary[aria-current] { border-color: var(--line-strong); background: var(--dispatch-attention); color: var(--green-ink); }
.library-heading { margin: 0; align-items: center; gap: .6rem 1rem; }
.library-heading h3 { margin: 0 0 .25rem; font-size: 1rem; }
.library-heading p { margin: 0; }
.library-filters { display: grid; grid-template-columns: minmax(12rem, 1.4fr) repeat(3, minmax(7rem, 1fr)) auto; align-items: start; gap: .55rem; }
.library-filters :is(.search-field, select, .library-brand-filter) { min-width: 0; width: 100%; }
.library-filters .search-field { max-width: none; }
.library-filters :is(.search-field input, select, .library-filter-actions .secondary) { min-height: 2.2rem; }
.library-brand-filter { display: grid; gap: .15rem; }
.library-brand-filter .text-button { justify-self: start; padding-inline: 0; }
.library-filter-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .65rem; min-height: 2.2rem; }
.library-missing { display: inline-flex; gap: .4rem; align-items: center; }
.library-missing input { flex: none; width: 1rem; min-height: 0; }
.library-empty { display: grid; justify-items: center; align-content: center; gap: .7rem; min-height: 14rem; padding: 1.75rem 1rem;
  border: 1px solid var(--line); border-radius: .45rem; background: var(--surface); text-align: center; }
.library-empty-icon { display: grid; place-items: center; width: 3.75rem; height: 3.75rem; border-radius: 50%;
  background: var(--dispatch-attention); color: var(--green-ink); }
.library-empty-copy { max-width: 33rem; }
.library-empty-copy h4 { margin: 0; font-size: 1rem; }
.library-empty-copy p { margin: .35rem 0 0; color: var(--muted); }
.library-table td:last-child { white-space: nowrap; }
.library-pages { justify-content: flex-end; }
@media (max-width: 1180px) {
  .library-filters { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .library-filters .search-field { grid-column: 1 / -1; }
  .library-filter-actions { grid-column: 1 / -1; justify-content: flex-end; }
}
@media (max-width: 580px) {
  .library-filters { grid-template-columns: minmax(0, 1fr); }
  .library-filter-actions { justify-content: space-between; }
}
</style>
