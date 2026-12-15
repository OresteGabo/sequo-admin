<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots } from 'vue'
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
const slots = useSlots()
const excludedIds = computed(() => new Set(props.excludedIds))
const selectedIds = computed(() => new Set(selected.value.map(merchant => merchant.id)))
const available = computed(() => page.value?.items.filter(merchant => !excludedIds.value.has(merchant.id)) ?? [])
const selectionSummary = computed(() => {
  if (slots.role || loading.value || error.value) return selected.value
  const visibleIds = new Set(available.value.map(merchant => merchant.id))
  return selected.value.filter(merchant => !visibleIds.has(merchant.id))
})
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
  if (!props.disabled) void load(search.value.trim(), 0)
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
</script>

<template>
  <div class="cooperative-picker">
    <div class="merchant-search">
      <label class="search-field">
        <AdminIcon name="search" :size="17" />
        <input ref="searchInput" v-model="search" type="search" maxlength="160" :disabled="disabled"
          :aria-label="t('Merchant name or reference', 'Nom ou référence du commerçant')"
          :placeholder="t('Merchant name or reference', 'Nom ou référence du commerçant')"
          @keydown.enter.prevent="findMerchants" />
      </label>
      <button type="button" class="secondary" :disabled="disabled || loading" @click="findMerchants">
        {{ t('Search', 'Rechercher') }}
      </button>
    </div>
    <p v-if="quietError" class="subtle" role="status">{{ quietError() }}</p>
    <p v-if="loading" class="subtle" role="status">{{ t('Looking up merchants…', 'Recherche des commerçants…') }}</p>
    <p v-else-if="error" class="error-text" role="alert">{{ error() }}</p>
    <template v-else-if="page">
      <ul v-if="available.length" class="merchant-results" :aria-label="t('Available merchants', 'Commerçants disponibles')">
        <li v-for="merchant in available" :key="merchant.id" :class="{ 'is-selected': selectedIds.has(merchant.id) }">
          <label class="merchant-option" :class="{ 'is-disabled': !canSelect(merchant) }">
            <input type="checkbox" :checked="selectedIds.has(merchant.id)" :disabled="!canSelect(merchant)"
              :aria-label="merchant.name" :aria-describedby="'merchant-result-' + merchant.id"
              @change="setSelected(merchant, ($event.target as HTMLInputElement).checked)" />
            <span>
              <strong>{{ merchant.name }}</strong>
              <small :id="'merchant-result-' + merchant.id" class="subtle">{{ [referenceText(merchant, 'id', ''), formatAdminCode(merchant.status, adminLanguage)].filter(Boolean).join(' · ') }}</small>
            </span>
          </label>
        </li>
      </ul>
      <p v-else class="subtle">
        {{ page.items.length ? t('No more merchants to add from these results.', 'Aucun autre commerçant à ajouter dans ces résultats.')
          : t('No merchants found.', 'Aucun commerçant trouvé.') }}
      </p>
      <nav v-if="page.page > 0 || page.hasNext" class="merchant-pages" :aria-label="t('Merchant search pages', 'Pages de recherche des commerçants')">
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
    <ul v-if="selectionSummary.length" class="selected-merchants" :aria-label="t('Selected merchants', 'Commerçants sélectionnés')">
      <li v-for="merchant in selectionSummary" :key="merchant.id" class="is-selected">
        <label class="merchant-option" :class="{ 'is-disabled': disabled }">
          <input type="checkbox" checked :disabled="disabled" :aria-label="merchant.name" @change="clearFromSummary(merchant, $event)" />
          <span>
            <strong>{{ merchant.name }}</strong>
            <small v-if="referenceText(merchant, 'id', '')" class="subtle">{{ referenceText(merchant, 'id', '') }}</small>
          </span>
        </label>
        <div v-if="$slots.role" class="merchant-row-actions">
          <slot name="role" :merchant="merchant" />
        </div>
      </li>
    </ul>
    <p v-if="selected.length >= limit" class="subtle" role="status">
      {{ t(`You can select up to ${limit} merchants at a time.`, `Vous pouvez sélectionner jusqu’à ${limit} commerçants à la fois.`) }}
    </p>
  </div>
</template>

<style scoped>
.cooperative-picker { display: grid; gap: .55rem; }
.merchant-search, .merchant-row-actions, .merchant-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.merchant-search label { flex: 1 1 13rem; }
.merchant-search label input { width: 100%; }
.selected-merchants, .merchant-results { padding: 0; margin: 0; list-style: none; border: 1px solid var(--line); border-radius: 4px; }
.merchant-results, .selected-merchants { max-height: 14rem; overflow: auto; }
.selected-merchants li { display: flex; flex-wrap: wrap; align-items: center; }
li + li { border-top: 1px solid var(--line); }
li small { display: block; font-weight: 400; }
.merchant-option {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  flex: 1 1 14rem;
  align-items: center;
  gap: .65rem;
  padding: .55rem .7rem;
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
.merchant-row-actions { padding: .25rem .7rem .25rem 0; }
.selection-count { font-weight: 600; }
.merchant-pages { justify-content: flex-end; }
.cooperative-picker p { margin: 0; }
</style>
