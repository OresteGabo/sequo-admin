<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { readKycApplication, readKycQueue, type KycApplication, type KycQueue, type KycStage, type KycState } from './kycVerification'
import type { PartnerApplication, PartnerKind } from './partnerOnboarding'

const props = defineProps<{
  kind: PartnerKind
  request: AdminControlRequest
  reviewerId: string | null
  pendingCount?: number
  active: boolean
  online: boolean
}>()
const emit = defineEmits<{ openApplication: [application: PartnerApplication] }>()

type PartnerView = 'directory' | 'requests'
type CopyPair = readonly [string, string]
const profiles: Record<PartnerKind, { directory: CopyPair; title: CopyPair; icon: string }> = {
  RIDER: { directory: ['Rider roster', 'Liste des livreurs'], title: ['Rider applications', 'Candidatures des livreurs'], icon: 'person' },
  VENDOR: { directory: ['Merchant directory', 'Répertoire des commerçants'], title: ['Merchant applications', 'Candidatures des commerçants'], icon: 'storefront' },
  HUB: { directory: ['Relay points', 'Points relais'], title: ['Relay point applications', 'Candidatures des points relais'], icon: 'inventory_2' },
}
const profile = computed(() => profiles[props.kind])
const tabs = computed(() => [
  { id: 'directory', label: t(...profile.value.directory) },
  { id: 'requests', label: t('New requests', 'Nouvelles demandes') },
] as const)
const statuses: readonly { value: KycState; label: CopyPair; empty: CopyPair }[] = [
  { value: 'PENDING', label: ['New', 'Nouvelles'], empty: ['No new applications.', 'Aucune nouvelle candidature.'] },
  { value: 'APPROVED', label: ['Approved', 'Approuvées'], empty: ['No approved applications.', 'Aucune candidature approuvée.'] },
  { value: 'REJECTED', label: ['Declined', 'Refusées'], empty: ['No declined applications.', 'Aucune candidature refusée.'] },
]
const pendingLabels: Record<KycStage, CopyPair> = {
  AWAITING_VISIT: ['Awaiting visit', 'Visite en attente'],
  AWAITING_DOCUMENTS: ['Awaiting documents', 'Documents en attente'],
  AWAITING_INFORMATION: ['Awaiting response', 'Réponse en attente'],
  VERIFIED_IN_PERSON: ['Originals checked', 'Originaux vérifiés'],
  READY_FOR_REVIEW: ['Ready for review', 'Prête à examiner'],
}
const view = ref<PartnerView>('directory')
const focusedTab = ref<PartnerView>()
const state = ref<KycState>('PENDING')
const page = ref(0)
const queue = shallowRef<KycQueue>()
const knownPending = ref<number>()
const loading = ref(false)
const opening = ref<string>()
const failure = ref<unknown>()
const openFailure = ref<unknown>()
const baseId = useId()
let listVersion = 0
let openVersion = 0

const directoryVisible = computed(() => !props.reviewerId || view.value === 'directory')
const requestsVisible = computed(() => !directoryVisible.value && props.active)
const totalPages = computed(() => queue.value ? Math.max(1, Math.ceil(queue.value.total / queue.value.limit)) : 1)
const pending = computed(() => knownPending.value ?? props.pendingCount)
const emptyLabel = computed(() => {
  const item = statuses.find(item => item.value === state.value)
  return item ? t(...item.empty) : ''
})

function count(value: number) {
  return value.toLocaleString(t('en-US', 'fr-FR'))
}

function tabId(value: PartnerView) {
  return `${baseId}-tab-${value}`
}

function panelId(value: PartnerView) {
  return `${baseId}-panel-${value}`
}

function moveTabFocus(event: KeyboardEvent, index: number) {
  const size = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + size - 1) % size,
    ArrowRight: (index + 1) % size,
    Home: 0,
    End: size - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  const target = tabs.value[positions[event.key]!]
  if (!target) return
  event.preventDefault()
  document.getElementById(tabId(target.id))?.focus()
}

function resetTabFocus(event: FocusEvent) {
  const list = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) focusedTab.value = undefined
}

function selectState(value: KycState) {
  if (state.value === value) return
  state.value = value
  page.value = 0
}

function rowStatus(item: KycApplication) {
  if (item.state === 'APPROVED') return t('Approved', 'Approuvée')
  if (item.state === 'REJECTED') return t('Declined', 'Refusée')
  return item.stage ? t(...pendingLabels[item.stage]) : t('Pending review', 'En attente d’examen')
}

function rowAction(item: KycApplication) {
  return item.state === 'PENDING' ? t('Review application', 'Examiner la candidature') : t('View application', 'Voir la candidature')
}

async function loadQueue() {
  if (!props.reviewerId || !requestsVisible.value || !props.online || loading.value) return
  const latest = ++listVersion
  const status = state.value
  const requestedKind = props.kind
  const requestedPage = page.value
  loading.value = true
  failure.value = undefined
  try {
    const data = await readKycQueue(props.request, { kind: requestedKind, state: status, mode: '', siteId: '', search: '' }, requestedPage)
    if (latest !== listVersion) return
    if (data.applications.some(item => item.kind !== requestedKind || item.state !== status)) {
      throw new Error('Invalid partner application queue.')
    }
    knownPending.value = data.counts.byKind[requestedKind]
    const lastPage = Math.max(0, Math.ceil(data.total / data.limit) - 1)
    if (requestedPage > lastPage) {
      page.value = lastPage
      return
    }
    queue.value = data
  } catch (error) {
    if (latest === listVersion) failure.value = error
  } finally {
    if (latest === listVersion) loading.value = false
  }
}

async function review(item: KycApplication) {
  if (!props.reviewerId || !requestsVisible.value || !props.online || opening.value) return
  const latest = ++openVersion
  const requestedKind = props.kind
  opening.value = item.id
  openFailure.value = undefined
  try {
    const application = await readKycApplication(props.request, item.id, requestedKind)
    if (latest === openVersion && requestedKind === props.kind && requestsVisible.value && props.online) emit('openApplication', application)
  } catch (error) {
    if (latest === openVersion) openFailure.value = error
  } finally {
    if (latest === openVersion) opening.value = undefined
  }
}

watch(() => props.pendingCount, value => {
  knownPending.value = value
})

watch([() => props.reviewerId, () => props.kind], () => {
  view.value = 'directory'
  focusedTab.value = undefined
  state.value = 'PENDING'
  page.value = 0
  knownPending.value = undefined
})

watch([() => props.reviewerId, () => props.kind, state, page], () => {
  listVersion++
  openVersion++
  loading.value = false
  opening.value = undefined
  queue.value = undefined
  openFailure.value = undefined
  failure.value = undefined
  void loadQueue()
})

watch([requestsVisible, () => props.online], ([visible, online]) => {
  if (visible && online) {
    void loadQueue()
    return
  }
  listVersion++
  openVersion++
  loading.value = false
  opening.value = undefined
})
onBeforeUnmount(() => { listVersion++; openVersion++ })

defineExpose({
  refreshVisibleApplications: (kinds: readonly PartnerKind[]) => kinds.includes(props.kind) ? loadQueue() : undefined,
  showDirectory: () => { view.value = 'directory' },
})
</script>

<template>
  <div class="partner-workspace">
    <div v-if="reviewerId" class="partner-workspace-tabs" role="tablist"
      :aria-label="t('Workspace views', 'Vues de l’espace de travail')" @focusout="resetTabFocus">
      <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" class="partner-workspace-tab" type="button" role="tab"
        :aria-controls="panelId(item.id)" :aria-selected="view === item.id" :tabindex="(focusedTab ?? view) === item.id ? 0 : -1"
        @focus="focusedTab = item.id" @keydown="moveTabFocus($event, index)" @click="view = item.id">
        {{ item.label }}
        <span v-if="item.id === 'requests' && pending !== undefined" class="partner-request-count">{{ count(pending) }}</span>
      </button>
    </div>

    <section v-show="directoryVisible" :id="reviewerId ? panelId('directory') : undefined"
      :role="reviewerId ? 'tabpanel' : undefined" :aria-labelledby="reviewerId ? tabId('directory') : undefined">
      <slot name="directory" :visible="directoryVisible" />
    </section>

    <section v-if="reviewerId" v-show="!directoryVisible" :id="panelId('requests')" class="panel partner-request-panel"
      role="tabpanel" :aria-labelledby="tabId('requests')" :aria-busy="loading">
      <header class="partner-request-heading">
        <h2>{{ t(...profile.title) }}<template v-if="queue"> ({{ count(queue.total) }})</template></h2>
        <button type="button" class="icon-button secondary" :disabled="loading || !online"
          :aria-label="t('Refresh applications', 'Actualiser les candidatures')" @click="loadQueue">
          <AdminIcon name="refresh" :size="17" :class="{ spinning: loading }" />
        </button>
      </header>

      <div class="partner-request-filters" role="group" :aria-label="t('Application status', 'Statut de la candidature')">
        <button v-for="item in statuses" :key="item.value" type="button" class="secondary partner-request-filter"
          :aria-pressed="state === item.value" @click="selectState(item.value)">
          {{ t(...item.label) }}
          <span v-if="item.value === 'PENDING' && pending !== undefined" class="partner-request-count">{{ count(pending) }}</span>
        </button>
      </div>

      <p v-if="!online" class="subtle partner-request-message" role="status">
        {{ t('Reconnect to refresh or review applications.', 'Reconnectez-vous pour actualiser ou examiner les candidatures.') }}
      </p>
      <p v-if="failure" class="error-text partner-request-message" role="alert">
        {{ displayAdminError(failure, t('Could not load applications. Refresh to try again.', 'Impossible de charger les candidatures. Actualisez pour réessayer.')) }}
      </p>
      <p v-if="openFailure" class="error-text partner-request-message" role="alert">
        {{ displayAdminError(openFailure, t('Could not open this application. Try again.', 'Impossible d’ouvrir cette candidature. Réessayez.')) }}
      </p>
      <p v-if="loading && !queue" class="subtle partner-request-message" role="status">{{ t('Loading applications…', 'Chargement des candidatures…') }}</p>
      <p v-else-if="queue && !queue.applications.length" class="subtle partner-request-message" role="status">{{ emptyLabel }}</p>

      <ul v-if="queue?.applications.length" class="partner-request-list">
        <li v-for="item in queue.applications" :key="item.id">
          <button type="button" class="secondary partner-request-row" :disabled="!online"
            :aria-disabled="Boolean(opening)" :aria-busy="opening === item.id" @click="review(item)">
            <span class="partner-request-avatar" aria-hidden="true"><AdminIcon :name="profile.icon" :size="21" /></span>
            <span class="partner-request-person">
              <strong>{{ item.businessName || item.displayName }}</strong>
              <span class="partner-request-meta">
                <span v-if="item.businessName && item.businessName !== item.displayName">{{ item.displayName }}</span>
                <span v-if="item.phoneNumber">{{ item.phoneNumber }}</span>
                <time :datetime="item.submittedAt">{{ formatAdminDateTime(item.submittedAt) }}</time>
              </span>
            </span>
            <span class="status-pill partner-request-status" :class="item.state === 'APPROVED' ? 'positive' : item.state === 'REJECTED' ? 'negative' : 'warning'">
              {{ rowStatus(item) }}
            </span>
            <span class="partner-request-action">
              {{ opening === item.id ? t('Opening…', 'Ouverture…') : rowAction(item) }}
              <AdminIcon name="chevron_right" :size="17" />
            </span>
          </button>
        </li>
      </ul>
      <footer v-if="queue && totalPages > 1" class="partner-request-pagination">
        <button type="button" class="secondary" :disabled="page === 0 || !online || loading" @click="page--">{{ t('Previous', 'Précédent') }}</button>
        <span role="status">{{ count(page + 1) }} / {{ count(totalPages) }}</span>
        <button type="button" class="secondary" :disabled="page + 1 >= totalPages || !online || loading" @click="page++">{{ t('Next', 'Suivant') }}</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.partner-workspace { min-width: 0; }
.partner-workspace-tabs {
  display: flex;
  gap: 16px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
}
.partner-workspace-tabs .partner-workspace-tab {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  min-height: 42px;
  padding: 6px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--ink-soft);
  white-space: nowrap;
}
.partner-workspace-tabs .partner-workspace-tab:hover { background: var(--dispatch-tint); }
.partner-workspace-tabs .partner-workspace-tab[aria-selected="true"] {
  border-bottom-color: var(--dispatch-row-marker);
  color: var(--ink);
  font-weight: 700;
}
.partner-workspace-tabs .partner-workspace-tab:focus-visible { outline-offset: -3px; }
.partner-request-count {
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--dispatch-tint);
  color: var(--ink);
  text-align: center;
  font-size: 11px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
}
.partner-workspace-tab[aria-selected="true"] .partner-request-count,
.partner-request-filter[aria-pressed="true"] .partner-request-count {
  color: var(--surface);
  background: var(--green-dark);
}
.partner-request-panel { min-width: 0; padding: 16px; }
.partner-request-heading, .partner-request-filters, .partner-request-pagination {
  display: flex;
  align-items: center;
  gap: 8px;
}
.partner-request-heading { justify-content: space-between; margin-bottom: 12px; }
.partner-request-heading h2 { margin: 0; font-size: 17px; }
.partner-request-heading button.icon-button { border: 1px solid var(--line-strong); }
.partner-request-filters { flex-wrap: wrap; margin-bottom: 14px; }
.partner-request-filters .partner-request-filter {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 5px 11px;
  border-radius: 999px;
}
.partner-request-filters .partner-request-filter[aria-pressed="true"] {
  border-color: var(--dispatch-row-marker);
  background: var(--dispatch-tint);
  color: var(--ink);
  font-weight: 700;
}
.partner-request-message { margin: 8px 0; }
.partner-request-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.partner-request-list .partner-request-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 58px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius);
  text-align: start;
}
.partner-request-row .partner-request-avatar {
  grid-area: 1 / 1;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 7px;
  color: var(--ink-soft);
  background: var(--dispatch-tint);
}
.partner-request-person { display: grid; gap: 3px; min-width: 0; }
.partner-request-person strong { color: var(--ink); overflow-wrap: anywhere; }
.partner-request-meta { display: flex; flex-wrap: wrap; gap: 3px 9px; color: var(--muted); font-size: 12px; }
.partner-request-action { display: inline-flex; gap: 5px; align-items: center; justify-self: end; font-size: 12px; }
.partner-request-pagination { justify-content: flex-end; margin-top: 12px; }
.partner-request-pagination span { color: var(--ink-soft); font-variant-numeric: tabular-nums; }

@media (max-width: 640px) {
  .partner-request-list .partner-request-row { grid-template-columns: auto minmax(0, 1fr); gap: 6px 10px; }
  .partner-request-row .partner-request-avatar { grid-row: 1 / span 3; align-self: start; }
  .partner-request-status, .partner-request-action { grid-column: 2; justify-self: start; }
}
</style>
