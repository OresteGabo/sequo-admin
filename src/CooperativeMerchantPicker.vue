<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { readAdminDirectory, type AdminDirectoryPage } from './adminDirectory'
import { displayAdminError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import { referenceText } from './adminReferences'
import type { CooperativeMerchant } from './cooperativeForm'

const props = defineProps<{
  request: AdminControlRequest
  excludedIds: readonly string[]
  limit: number
  disabled: boolean
}>()
const selected = defineModel<CooperativeMerchant[]>({ required: true })
const search = ref('')
const searchInput = ref<HTMLInputElement>()
const searched = ref('')
const page = ref<AdminDirectoryPage<CooperativeMerchant>>()
const loading = ref(false)
const error = ref<(() => string)>()
const quietError = ref<(() => string)>()
const listId = useId()
const excludedIds = computed(() => new Set(props.excludedIds))
const selectedIds = computed(() => new Set(selected.value.map(merchant => merchant.id)))
const available = computed(() => page.value?.items.filter(merchant => !excludedIds.value.has(merchant.id)) ?? [])
const selectionSummary = computed(() => {
  if (loading.value || error.value) return selected.value
  const visibleIds = new Set(available.value.map(merchant => merchant.id))
  return selected.value.filter(merchant => !visibleIds.has(merchant.id))
})
const merchantLists = computed(() => [
  { id: 'results', label: t('Available merchants', 'Commerçants disponibles'), items: !loading.value && !error.value ? available.value : [] },
  { id: 'selected', label: t('Selected merchants', 'Commerçants sélectionnés'), items: selectionSummary.value },
])
function initials(name: string) {
  return name.replace(/^\s*\[[^\]]+\]\s*/u, '').trim().split(/\s+/u).slice(0, 2)
    .map(word => [...word][0]?.toLocaleUpperCase(adminLanguage.value)).join('')
}
let requestId = 0

async function load(query: string, pageNumber: number, quiet = false) {
  const id = ++requestId
  if (!quiet) loading.value = true
  error.value = undefined
  quietError.value = undefined
  try {
    const result = await readAdminDirectory<CooperativeMerchant>('merchants', { query, page: pageNumber }, props.request)
    if (id !== requestId) return
    page.value = result
    searched.value = query
  } catch (failure) {
    if (id !== requestId) return
    const failureStatus = quiet ? quietError : error
    failureStatus.value = () => displayAdminError(failure,
      t('Could not load merchants. Try your search again.', 'Impossible de charger les commerçants. Relancez la recherche.'))
  } finally {
    if (!quiet && id === requestId) loading.value = false
  }
}
function findMerchants() {
  if (!props.disabled && !loading.value) void load(search.value.trim(), 0)
}
function canSelect(merchant: CooperativeMerchant) {
  return !props.disabled && (selectedIds.value.has(merchant.id) || selected.value.length < props.limit)
}
function setSelected(merchant: CooperativeMerchant, checked: boolean) {
  if (!canSelect(merchant) || excludedIds.value.has(merchant.id) || checked === selectedIds.value.has(merchant.id)) return
  selected.value = checked
    ? [...selected.value, merchant]
    : selected.value.filter(current => current.id !== merchant.id)
}
function clearFromSummary(merchant: CooperativeMerchant, event: Event) {
  const row = (event.target as HTMLInputElement).closest('li')
  const adjacent = row?.nextElementSibling ?? row?.previousElementSibling
  setSelected(merchant, false)
  void nextTick(() => (adjacent?.querySelector('input') ?? searchInput.value)?.focus())
}

onMounted(findMerchants)
onBeforeUnmount(() => { requestId++ })
function refreshQuietly() {
  if (page.value && !props.disabled && !loading.value) return load(searched.value, page.value.page, true)
}
defineExpose({ refreshQuietly })
function toggleMerchant(merchant: CooperativeMerchant, group: string, event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  if (group === 'selected' && !checked) clearFromSummary(merchant, event)
  else setSelected(merchant, checked)
}
</script>

<template>
  <div class="cooperative-picker">
    <div class="merchant-search">
      <label class="search-field">
        <AdminIcon name="search" :size="17" />
        <input ref="searchInput" v-model="search" type="search" maxlength="160" :disabled="disabled"
          :aria-label="t('Merchant name or reference', 'Nom ou référence du commerçant')"
          :placeholder="t('Search by merchant name or reference', 'Rechercher par nom ou référence du commerçant')"
          @keydown.enter.prevent="findMerchants" />
      </label>
      <button type="button" class="secondary" :disabled="disabled || loading" @click="findMerchants">
        {{ t('Search', 'Rechercher') }}
      </button>
    </div>
    <p v-if="quietError" class="subtle" role="status">{{ quietError() }}</p>
    <p v-if="loading" class="subtle" role="status">{{ t('Looking up merchants…', 'Recherche des commerçants…') }}</p>
    <p v-else-if="error" class="error-text" role="alert">{{ error() }}</p>
    <template v-for="group in merchantLists" :key="group.id">
      <h4 v-if="group.id === 'selected' && group.items.length" class="selected-merchants-title">
        {{ t('Selected from other results', 'Sélectionnés dans d’autres résultats') }}
      </h4>
      <ul v-if="group.items.length" :class="group.id === 'results' ? 'merchant-results' : 'selected-merchants'"
        :aria-label="group.label">
        <li v-for="(merchant, index) in group.items" :key="merchant.id" :class="{ 'is-selected': selectedIds.has(merchant.id) }">
          <label class="merchant-option" :class="{ 'is-disabled': !canSelect(merchant) }">
            <input type="checkbox" :checked="selectedIds.has(merchant.id)" :disabled="!canSelect(merchant)"
              :aria-label="merchant.name" :aria-describedby="`${listId}-${group.id}-${index}`"
              @change="toggleMerchant(merchant, group.id, $event)" />
            <span class="merchant-avatar" aria-hidden="true">{{ initials(merchant.name) }}</span>
            <span class="merchant-identity">
              <strong>{{ merchant.name }}</strong>
              <small :id="`${listId}-${group.id}-${index}`">{{ referenceText(merchant, 'id', '') }}</small>
            </span>
          </label>
          <div class="merchant-row-actions">
            <span class="status-pill" :class="merchant.status === 'ACTIVE' ? 'positive' : 'neutral'">
              {{ formatAdminCode(merchant.status, adminLanguage) }}
            </span>
            <slot name="role" :merchant="merchant" :can-select="canSelect(merchant)" />
          </div>
        </li>
      </ul>
      <p v-else-if="group.id === 'results' && page && !loading && !error" class="subtle">
        {{ page.items.length ? t('No more merchants to add from these results.', 'Aucun autre commerçant à ajouter dans ces résultats.')
          : t('No merchants found.', 'Aucun commerçant trouvé.') }}
      </p>
      <nav v-if="group.id === 'results' && page && !loading && !error && (page.page > 0 || page.hasNext)" class="merchant-pages"
        :aria-label="t('Merchant search pages', 'Pages de recherche des commerçants')">
        <button type="button" class="secondary" :disabled="disabled || page.page === 0" @click="load(searched, page.page - 1)">{{ t('Previous', 'Précédent') }}</button>
        <span>{{ t('Page', 'Page') }} {{ page.page + 1 }}</span>
        <button type="button" class="secondary" :disabled="disabled || !page.hasNext" @click="load(searched, page.page + 1)">{{ t('Next', 'Suivant') }}</button>
      </nav>
    </template>
    <p class="selection-count subtle" role="status">
      {{ t(
        selected.length === 1 ? '1 merchant selected' : selected.length + ' merchants selected',
        selected.length === 1 ? '1 commerçant sélectionné' : selected.length + ' commerçants sélectionnés',
      ) }}
    </p>
    <p v-if="selected.length >= limit" class="subtle" role="status">
      {{ t(`You can select up to ${limit} merchants at a time.`, `Vous pouvez sélectionner jusqu’à ${limit} commerçants à la fois.`) }}
    </p>
  </div>
</template>

<style scoped>
.cooperative-picker { display: grid; gap: .55rem; }
.merchant-search, .merchant-row-actions, .merchant-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.merchant-search label { flex: 1 1 13rem; min-width: 0; }
.merchant-search label input { width: 100%; min-width: 0; }
.selected-merchants, .merchant-results { padding: 0; margin: 0; list-style: none; border: 1px solid var(--line); border-radius: 4px; }
.merchant-results, .selected-merchants { max-block-size: 15rem; overflow: auto; }
.selected-merchants-title { margin: 0; color: var(--ink-soft); font-size: 12px; }
.merchant-results li, .selected-merchants li { display: flex; flex-wrap: wrap; align-items: center; }
.merchant-identity small { color: var(--muted); font-variant-numeric: tabular-nums; }
li + li { border-top: 1px solid var(--line); }
li small { display: block; font-weight: 400; }
.merchant-option {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  flex: 1 1 12rem;
  align-items: center;
  min-width: 0;
  gap: .5rem;
  padding: .4rem .55rem;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.merchant-option input {
  width: 16px;
  height: 16px;
  min-height: 16px;
  padding: 0;
  margin: 0;
  accent-color: var(--green);
  cursor: inherit;
}
.merchant-option:focus-within { outline: 2px solid var(--dispatch-focus, var(--green)); outline-offset: -2px; }
.merchant-option:not(.is-disabled):hover { background: var(--dispatch-row-hover, var(--surface-soft)); }
.merchant-option.is-disabled { cursor: default; }
li.is-selected, li.is-selected .merchant-option:hover { background: var(--dispatch-row-selected, var(--surface-soft)); }
.merchant-avatar {
  display: grid;
  place-items: center;
  inline-size: 28px;
  block-size: 28px;
  border-radius: 50%;
  background: var(--dispatch-tint, var(--surface-soft));
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 650;
}
.merchant-row-actions { justify-content: flex-end; gap: .4rem; margin-inline-start: auto; padding: .25rem .55rem; }
.merchant-row-actions .status-pill { padding-block: 1px; }
@media (max-width: 440px) {
  .merchant-option { flex-basis: 100%; }
  .merchant-row-actions { padding-block-start: 0; }
}
.selection-count { font-weight: 600; }
.merchant-pages { justify-content: flex-end; }
.cooperative-picker p { margin: 0; }
</style>
