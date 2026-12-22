<script setup lang="ts">
import { ref, watch } from 'vue'
import CopyableReference from './CopyableReference.vue'
import type { AdminControlRequest } from './adminControls'
import type { AdminDirectoryPage } from './adminDirectory'
import { isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import {
  displayPackSummary, libraryError, libraryPack, libraryPage, packagedRequestsPath, packBrand, packDraft,
  packSearch, packTitle, type LibraryPack, type PackForm, type PackFormDraft, type PackUnit,
} from './adminPackagedItems'

type ItemRequest = {
  id: string; merchantId: string; name: string; category: string | null; brand: string | null; unbranded: boolean | null
  variant: string | null; packType: PackForm | null; netQuantity: number | null; netUnit: PackUnit | null
  packCount: number | null; barcode: string | null; status: string; linkedItemId: string | null
  message: string | null; revision: number; createdAt: string
}
const props = defineProps<{ request: AdminControlRequest; canReview: boolean }>()
const emit = defineEmits<{ prepareDraft: [seed: Partial<PackFormDraft>]; openPack: [pack: LibraryPack] }>()
const filters = ref({ status: '', page: 0 })
const rows = ref<AdminDirectoryPage<ItemRequest> | null>(null)
const refreshing = ref(false)
const failure = ref('')
const retry = ref(0)
const selected = ref<ItemRequest | null>(null)
const candidates = ref<LibraryPack[] | null>(null)
const candidateQuery = ref('')
const chosenId = ref('')
const message = ref('')
const checking = ref(false)
const busy = ref(false)
const pending = ref<{ id: string; body: Record<string, unknown> } | null>(null)

function statusText(status: string) {
  return status === 'NEEDS_DETAILS' ? t('Needs details', 'Détails demandés')
    : status === 'RESOLVED' ? t('Resolved', 'Résolue') : t('Pending review', 'En attente d’examen')
}

function requestDraft(item: ItemRequest): Partial<PackFormDraft> {
  return {
    name: item.name, category: item.category || '', variant: item.variant || '',
    packType: item.packType || '', netQuantity: item.netQuantity == null ? '' : String(item.netQuantity),
    netUnit: item.netUnit || '', packCount: item.packCount == null ? '' : String(item.packCount),
    barcode: item.barcode || '', unbranded: item.unbranded === true,
  }
}

function requestSummary(item: ItemRequest) {
  return displayPackSummary({ ...packDraft(), ...requestDraft(item) })
}

watch([filters, retry], async (_, __, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  const { status, page } = filters.value
  const query = new URLSearchParams({ page: String(page), limit: '25' })
  if (status) query.set('status', status)
  refreshing.value = true
  failure.value = ''
  try {
    const response = await props.request<unknown>(`${packagedRequestsPath}?${query}`)
    if (current) rows.value = libraryPage<ItemRequest>(response, page)
  } catch (error) {
    if (current) failure.value = libraryError(error, t('Missing item requests could not be loaded.', 'Impossible de charger les demandes d’articles manquants.'))
  } finally {
    if (current) refreshing.value = false
  }
}, { immediate: true })

function selectRequest(item: ItemRequest) {
  selected.value = item
  candidateQuery.value = item.barcode || item.name
  candidates.value = null
  chosenId.value = ''
  message.value = ''
  failure.value = ''
}

async function searchCandidates() {
  const current = selected.value
  const query = candidateQuery.value.trim()
  if (!current || !query) return
  checking.value = true
  failure.value = ''
  chosenId.value = ''
  try {
    const response = await props.request<unknown>(packSearch({ query, category: '', status: 'PUBLISHED', brandId: '', missingCover: false, page: 0 }, 10))
    if (selected.value !== current) return
    candidates.value = libraryPage<LibraryPack>(response, 0, 10).items.map(value => libraryPack(value)).filter(item => item.status === 'PUBLISHED')
  } catch (error) {
    if (selected.value === current) failure.value = libraryError(error, t('Candidate packs could not be loaded.', 'Impossible de charger les articles correspondants.'))
  } finally {
    checking.value = false
  }
}

async function writeReview(operation: NonNullable<typeof pending.value>) {
  pending.value = operation
  busy.value = true
  failure.value = ''
  try {
    await props.request<unknown>(`${packagedRequestsPath}/${encodeURIComponent(operation.id)}/review`, true, 'POST', operation.body)
    pending.value = null
    selected.value = null
    retry.value++
  } catch (error) {
    failure.value = libraryError(error, t('This review could not be confirmed.', 'La décision n’a pas pu être confirmée.'))
    if (!isTemporaryAdminFailure(error)) pending.value = null
  } finally {
    busy.value = false
  }
}

function review(status: 'NEEDS_DETAILS' | 'RESOLVED') {
  const request = selected.value
  if (!request || !props.canReview || busy.value || pending.value) return
  const linked = status === 'RESOLVED' && candidates.value?.find(candidate => candidate.id === chosenId.value)
  if (status === 'RESOLVED' && !linked || status === 'NEEDS_DETAILS' && !message.value.trim()) return
  void writeReview({ id: request.id, body: { status, linkedItemId: linked ? linked.id : null,
    message: message.value.trim() || null, expectedRevision: request.revision, idempotencyKey: crypto.randomUUID() } })
}
</script>

<template>
  <div class="library-requests">
    <h3>{{ t('Missing item requests', 'Demandes d’articles manquants') }}</h3>
    <p v-if="failure" class="error-text" role="alert">{{ failure }} <button v-if="!selected" class="text-button" type="button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button></p>
    <template v-if="selected">
      <button class="text-button" type="button" :disabled="busy || Boolean(pending)" @click="selected = null">{{ t('Back to requests', 'Retour aux demandes') }}</button>
      <h4>{{ selected.name }} · {{ statusText(selected.status) }}</h4>
      <dl class="request-details">
        <div><dt>{{ t('Shop reference', 'Référence de boutique') }}</dt><dd><CopyableReference :reference="selected.merchantId" :label="t('Copy shop reference', 'Copier la référence de boutique')" plain /></dd></div>
        <div><dt>{{ t('Brand', 'Marque') }}</dt><dd>{{ selected.unbranded ? t('Unbranded', 'Sans marque') : selected.brand || '—' }}</dd></div>
        <div><dt>{{ t('Variant', 'Variante') }}</dt><dd>{{ selected.variant || '—' }}</dd></div>
        <div><dt>{{ t('Selling pack', 'Conditionnement vendu') }}</dt><dd>{{ requestSummary(selected) || '—' }}</dd></div>
        <div><dt>{{ t('Barcode', 'Code-barres') }}</dt><dd>{{ selected.barcode || '—' }}</dd></div>
        <div v-if="selected.linkedItemId"><dt>{{ t('Linked item', 'Article lié') }}</dt><dd>{{ selected.linkedItemId }}</dd></div>
        <div v-if="selected.message"><dt>{{ t('Reply to the shop', 'Réponse à la boutique') }}</dt><dd>{{ selected.message }}</dd></div>
      </dl>
      <template v-if="canReview && selected.status !== 'RESOLVED'">
        <form class="request-actions" @submit.prevent="searchCandidates">
          <input v-model="candidateQuery" type="search" maxlength="160" :aria-label="t('Search published packs', 'Rechercher des articles publiés')" />
          <button type="submit" class="secondary" :disabled="checking || busy">{{ t('Find published packs', 'Chercher des articles publiés') }}</button>
          <button type="button" class="secondary" :disabled="busy || Boolean(pending)" @click="emit('prepareDraft', requestDraft(selected))">{{ t('Prepare a draft item', 'Préparer un brouillon d’article') }}</button>
        </form>
        <p v-if="checking" role="status" class="subtle">{{ t('Searching…', 'Recherche…') }}</p>
        <p v-else-if="candidates && !candidates.length" class="subtle">{{ t('No published item matches this search.', 'Aucun article publié ne correspond à cette recherche.') }}</p>
        <fieldset v-if="candidates?.length" class="request-candidates" :disabled="busy || Boolean(pending)">
          <legend>{{ t('Select the exact published pack', 'Choisir l’article publié exact') }}</legend>
          <div v-for="item in candidates" :key="item.id">
            <label><input v-model="chosenId" type="radio" name="matching-package" :value="item.id" />{{ packTitle(item) }} · {{ packBrand(item) }} · {{ item.variant || '—' }} · {{ displayPackSummary(packDraft(item)) || item.packSummary }}</label>
            <button type="button" class="text-button" @click="emit('openPack', item)">{{ t('View item', 'Voir l’article') }}</button>
          </div>
        </fieldset>
        <label class="request-message">{{ t('Reply to the shop', 'Réponse à la boutique') }}<textarea v-model="message" maxlength="500" rows="3" :disabled="busy || Boolean(pending)" /></label>
        <div class="request-actions">
          <button type="button" class="primary" :disabled="busy || Boolean(pending) || !chosenId" @click="review('RESOLVED')">{{ t('Link and resolve', 'Lier et résoudre') }}</button>
          <button type="button" class="secondary" :disabled="busy || Boolean(pending) || !message.trim()" @click="review('NEEDS_DETAILS')">{{ t('Ask for details', 'Demander des précisions') }}</button>
          <button v-if="pending && !busy" type="button" class="text-button" @click="writeReview(pending)">{{ t('Retry same request', 'Relancer la même demande') }}</button>
        </div>
      </template>
    </template>
    <template v-else>
      <label class="request-filter">{{ t('Status', 'État') }}
        <select :value="filters.status" @change="filters = { status: ($event.target as HTMLSelectElement).value, page: 0 }">
          <option value="">{{ t('All requests', 'Toutes les demandes') }}</option>
          <option value="PENDING">{{ statusText('PENDING') }}</option>
          <option value="NEEDS_DETAILS">{{ statusText('NEEDS_DETAILS') }}</option>
          <option value="RESOLVED">{{ statusText('RESOLVED') }}</option>
        </select>
      </label>
      <p v-if="refreshing" class="subtle" role="status">{{ t('Loading requests…', 'Chargement des demandes…') }}</p>
      <p v-else-if="rows && !rows.items.length" class="subtle" role="status">{{ t('No requests match this status.', 'Aucune demande ne correspond à cet état.') }}</p>
      <div v-if="rows?.items.length" class="resource-table-wrap">
        <table class="resource-table">
          <thead><tr><th scope="col">{{ t('Requested pack', 'Article demandé') }}</th><th scope="col">{{ t('Status', 'État') }}</th><th scope="col">{{ t('Submitted', 'Date de demande') }}</th><th scope="col"><span class="sr-only">{{ t('Review', 'Examiner') }}</span></th></tr></thead>
          <tbody><tr v-for="row in rows.items" :key="row.id"><td><strong>{{ row.name }}</strong><small>{{ requestSummary(row) }}</small></td><td>{{ statusText(row.status) }}</td>
            <td>{{ formatAdminDateTime(row.createdAt) }}</td><td><button type="button" class="text-button" @click="selectRequest(row)">{{ t('Review', 'Examiner') }}</button></td></tr></tbody>
        </table>
      </div>
      <nav v-if="rows && (rows.page || rows.hasNext)" class="request-actions" :aria-label="t('Request pages', 'Pages de demandes')">
        <button type="button" class="secondary" :disabled="!rows.page || refreshing" @click="filters = { ...filters, page: filters.page - 1 }">{{ t('Previous', 'Précédent') }}</button>
        <span>{{ t('Page', 'Page') }} {{ rows.page + 1 }}</span>
        <button type="button" class="secondary" :disabled="!rows.hasNext || refreshing" @click="filters = { ...filters, page: filters.page + 1 }">{{ t('Next', 'Suivant') }}</button>
      </nav>
    </template>
  </div>
</template>

<style scoped>
.library-requests { display: grid; gap: .75rem; }
.library-requests > .text-button { justify-self: start; }
.library-requests h3, .library-requests h4 { margin: 0; }
.request-actions, .request-filter { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.request-actions input, .request-filter select { max-width: min(100%, 22rem); }
.request-details { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .75rem; margin: 0; }
.request-details dt { color: var(--muted); }
.request-details dd { margin: .25rem 0 0; }
.request-message { display: grid; gap: .3rem; max-width: 40rem; }
.request-candidates { border: 1px solid var(--line); border-radius: .55rem; }
.request-candidates > div { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; padding: .3rem; }
.request-candidates label { display: inline-flex; gap: .5rem; align-items: center; }
.request-candidates input { width: 1rem; min-height: 0; }
</style>
