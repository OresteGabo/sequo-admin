<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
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
const blocked = computed(() => new Set([...props.excludedIds, ...selected.value.map(merchant => merchant.id)]))
const available = computed(() => page.value?.items.filter(merchant => !blocked.value.has(merchant.id)) ?? [])
let requestId = 0

async function load(query: string, pageNumber: number) {
  const id = ++requestId
  loading.value = true
  error.value = undefined
  try {
    const result = await readAdminDirectory<CooperativeMerchant>('merchants', { query, page: pageNumber }, props.request)
    if (id !== requestId) return
    page.value = result
    searched.value = query
  } catch (failure) {
    if (id !== requestId) return
    error.value = () => displayAdminError(failure,
      t('Could not load merchants. Try your search again.', 'Impossible de charger les commerçants. Relancez la recherche.'))
  } finally {
    if (id === requestId) loading.value = false
  }
}
function findMerchants() {
  void load(search.value.trim(), 0)
}
function addMerchant(merchant: CooperativeMerchant) {
  if (props.disabled || blocked.value.has(merchant.id) || selected.value.length >= props.limit) return
  selected.value = [...selected.value, merchant]
  void nextTick(() => searchInput.value?.focus())
}
function removeMerchant(id: string) {
  selected.value = selected.value.filter(merchant => merchant.id !== id)
}

onMounted(findMerchants)
onBeforeUnmount(() => { requestId++ })
</script>

<template>
  <div class="cooperative-picker">
    <ul v-if="selected.length" class="selected-merchants" :aria-label="t('Selected merchants', 'Commerçants sélectionnés')">
      <li v-for="merchant in selected" :key="merchant.id">
        <div>
          <strong>{{ merchant.name }}</strong>
          <small v-if="referenceText(merchant, 'id', '')" class="subtle">{{ referenceText(merchant, 'id', '') }}</small>
        </div>
        <div class="merchant-row-actions">
          <slot name="role" :merchant="merchant" />
          <button type="button" class="text-button" :disabled="disabled" @click="removeMerchant(merchant.id)">
            {{ t('Remove', 'Retirer') }}
          </button>
        </div>
      </li>
    </ul>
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
    <p v-if="loading" class="subtle" role="status">{{ t('Looking up merchants…', 'Recherche des commerçants…') }}</p>
    <p v-else-if="error" class="error-text" role="alert">{{ error() }}</p>
    <template v-else-if="page">
      <ul v-if="available.length" class="merchant-results" :aria-label="t('Available merchants', 'Commerçants disponibles')">
        <li v-for="merchant in available" :key="merchant.id">
          <div>
            <strong>{{ merchant.name }}</strong>
            <small class="subtle">{{ [referenceText(merchant, 'id', ''), formatAdminCode(merchant.status, adminLanguage)].filter(Boolean).join(' · ') }}</small>
          </div>
          <button type="button" class="text-button" :disabled="disabled || selected.length >= limit" @click="addMerchant(merchant)">
            {{ t('Add', 'Ajouter') }}
          </button>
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
.merchant-results { max-height: 14rem; overflow: auto; }
.selected-merchants li, .merchant-results li { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: .5rem .7rem; }
li + li { border-top: 1px solid var(--line); }
li small { display: block; }
.merchant-pages { justify-content: flex-end; }
.cooperative-picker p { margin: 0; }
</style>
