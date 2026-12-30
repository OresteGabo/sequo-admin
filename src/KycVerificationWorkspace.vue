<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import AdminRecordHistory, { type AdminHistoryEntry } from './AdminRecordHistory.vue'
import CopyableReference from './CopyableReference.vue'
import KycVisitLookup from './KycVisitLookup.vue'
import PartnerApplicationChecks from './PartnerApplicationChecks.vue'
import PartnerOnboardingPanel from './PartnerOnboardingPanel.vue'
import RiderVerificationEvidence from './RiderVerificationEvidence.vue'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { revealStackedRecord } from './recordPreview'
import { riderOriginalLabel } from './riderInPersonReview'
import { partnerKinds, partnerMapPinUrl, partnerRejectionEmailMessage, type PartnerApplication, type PartnerKind,
  type PartnerOperation, type RiderReviewAttachment } from './partnerOnboarding'
import {
  findRiderVisit, kycModes, kycStates, readKycApplication, readKycQueue,
  type KycApplication, type KycFilters, type KycMode, type KycQueue, type KycStage, type KycState,
} from './kycVerification'

const props = defineProps<{
  request: AdminControlRequest
  actorId: string
  online: boolean
  payoutAccountsAvailable?: boolean
  downloadEvidence: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
}>()
const emit = defineEmits<{
  changed: [operation: PartnerOperation]
  manage: [operation: PartnerOperation, pane?: 'availability' | 'pay']
  openAccounts: []
}>()

type Tab = 'documents' | 'requirements' | 'audit'
type CopyPair = readonly [string, string]
const roleLabels: Record<PartnerKind, CopyPair> = {
  RIDER: ['Rider', 'Livreur'], VENDOR: ['Vendor', 'Commerçant'], HUB: ['Relay hub', 'Point relais'],
}
const pluralRoles: Record<PartnerKind, CopyPair> = {
  RIDER: ['Riders', 'Livreurs'], VENDOR: ['Vendors', 'Commerçants'], HUB: ['Relay hubs', 'Points relais'],
}
const modes: Record<KycMode, CopyPair> = {
  IN_PERSON: ['In person', 'En personne'], IN_APP: ['Online documents', 'Documents en ligne'],
  APPLICATION_ONLY: ['Application review', 'Examen de la candidature'],
}
const states: Record<KycState, CopyPair> = {
  PENDING: ['Pending', 'En attente'], APPROVED: ['Approved', 'Approuvée'], REJECTED: ['Declined', 'Refusée'],
}
const stages: Record<KycStage, CopyPair> = {
  AWAITING_VISIT: ['Awaiting originals check', 'Originaux à vérifier'],
  AWAITING_DOCUMENTS: ['Awaiting documents', 'Documents en attente'],
  AWAITING_INFORMATION: ['Awaiting applicant response', 'Réponse de la personne candidate en attente'],
  VERIFIED_IN_PERSON: ['Originals checked', 'Originaux vérifiés'],
  READY_FOR_REVIEW: ['Ready for review', 'Prête à examiner'],
}
const actionLabels: Record<string, CopyPair> = {
  SUBMIT: ['Application submitted', 'Candidature déposée'],
  APPROVE: ['Application approved', 'Candidature approuvée'],
  REJECT: ['Application declined', 'Candidature refusée'],
  REGISTER: ['Registration recorded', 'Inscription enregistrée'],
  VERIFY_IN_PERSON: ['Originals checked in person', 'Originaux vérifiés en personne'],
  REQUEST_DOCUMENT_REPLACEMENT: ['Document replacement requested', 'Remplacement de document demandé'],
}
const tabs = computed(() => [
  { id: 'documents', label: t('Documents & checks', 'Documents et contrôles') },
  { id: 'requirements', label: t('Role requirements', 'Exigences du rôle') },
  { id: 'audit', label: t('Audit log', 'Journal d’audit') },
] as const)
const roleTabs = ['', 'RIDER', 'VENDOR', 'HUB'] as const
const tab = ref<Tab>('documents')
const focusedTab = ref<Tab>()
const inactiveTabs = computed(() => tabs.value.filter(item => item.id !== tab.value))
const tabBase = useId()
const queueHeadingId = useId()
const caseHeadingId = useId()

const filters = reactive<KycFilters>({ kind: '', state: 'PENDING', mode: '', siteId: '', search: '' })
const searchInput = ref('')
const page = ref(0)
const queue = shallowRef<KycQueue>()
const loading = ref(false)
const loadedFilter = shallowRef<KycFilters>()
const failed = ref<() => string>()
const selectedId = ref('')
const detail = shallowRef<PartnerApplication>()
const detailLoading = ref(false)
const detailFailed = ref<() => string>()
const dialogKind = ref<PartnerKind>('RIDER')
const reviewPanel = ref<InstanceType<typeof PartnerOnboardingPanel>>()
const visitLookup = ref<InstanceType<typeof KycVisitLookup>>()
const newMenu = ref<HTMLDetailsElement>()
let requestVersion = 0
let detailVersion = 0
let searchTimer: number | undefined

const summary = computed(() => [
  { label: t('Pending review', 'À examiner'), count: queue.value?.counts.pending, icon: 'audit' },
  { label: t('In person', 'En personne'), count: queue.value?.counts.inPerson, icon: 'location_on' },
  { label: t('Online documents', 'Documents en ligne'), count: queue.value?.counts.inApp, icon: 'inventory_2' },
  { label: t('Approved today', 'Approuvées aujourd’hui'), count: queue.value?.counts.approvedToday, icon: 'check' },
])
const selection = computed(() => queue.value?.applications.find(item => item.id === selectedId.value) ?? queue.value?.applications[0])
const selectedDetail = computed(() => detail.value?.id === selection.value?.id ? detail.value : undefined)
const visit = computed(() => selectedDetail.value?.verification?.visit)
const initialChecks = computed(() => selectedDetail.value?.reviewRequests?.filter(item => item.requiredPhotoKinds?.length) ?? [])
const originalKinds = computed(() => visit.value?.requiredOriginalKinds ?? [])
const displayChecks = computed(() => initialChecks.value.filter(item =>
  selection.value?.mode !== 'IN_PERSON' || item.attachments.some(attachment => attachment.photoKind),
))
const awaitingInformation = computed(() => selectedDetail.value?.state === 'PENDING' &&
  selectedDetail.value.reviewRequests?.some(item => !item.respondedAt && !item.requiredPhotoKinds?.length))
const hubMapUrl = computed(() => selection.value?.kind === 'HUB'
  ? partnerMapPinUrl(selectedDetail.value?.details.latitude ?? null, selectedDetail.value?.details.longitude ?? null) : null)
const approvedHubPinUrl = computed(() => {
  const operation = selectedDetail.value?.operation
  return selectedDetail.value?.kind === 'HUB' && operation?.action === 'APPROVE'
    ? partnerMapPinUrl(operation.details.latitude, operation.details.longitude) : null
})
const latestDecision = computed(() => selectedDetail.value?.operation && partnerRejectionEmailMessage(selectedDetail.value.operation))
const totalPages = computed(() => queue.value ? Math.max(1, Math.ceil(queue.value.total / queue.value.limit)) : 1)
const showingCurrentFilter = computed(() => Boolean(queue.value && loadedFilter.value && queue.value.page === page.value &&
  (Object.keys(filters) as (keyof KycFilters)[]).every(key => loadedFilter.value?.[key] === filters[key])))

const audit = computed<AdminHistoryEntry[]>(() => {
  const application = selectedDetail.value
  if (!application) return []
  const actions = application.history.map<AdminHistoryEntry>(entry => ({
    id: entry.id,
    title: Object.hasOwn(actionLabels, entry.action) ? t(actionLabels[entry.action]![0], actionLabels[entry.action]![1])
      : t('Recorded action', 'Action enregistrée'),
    at: entry.createdAt,
    actor: entry.actorReference,
    note: entry.action === 'SUBMIT' ? undefined : entry.reason,
  }))
  for (const request of application.reviewRequests ?? []) {
    const initial = Boolean(request.requiredPhotoKinds?.length)
    actions.push({
      id: request.id + ':request',
      title: initial ? t('Verification requested', 'Vérification demandée') : t('More information requested', 'Complément demandé'),
      at: request.requestedAt,
      note: initial ? undefined : request.message,
    })
    if (request.respondedAt && (!initial || request.attachments.length > 0)) {
      actions.push({
        id: request.id + ':response',
        title: t('Applicant response received', 'Réponse de la personne candidate reçue'),
        at: request.respondedAt,
      })
    }
  }
  return actions
})

function statusText(item: KycApplication) {
  if (item.state === 'PENDING' && item.stage) return t(...stages[item.stage])
  return t(...states[item.state])
}

function statusTone(item: KycApplication) {
  if (item.state === 'APPROVED' || item.stage === 'VERIFIED_IN_PERSON') return 'positive'
  return item.state === 'REJECTED' ? 'negative' : item.state === 'PENDING' ? 'warning' : 'neutral'
}

function applicationName(item: KycApplication) {
  return item.businessName || item.displayName
}

function tabId(value: Tab) { return `${tabBase}-tab-${value}` }
function panelId(value: Tab) { return `${tabBase}-panel-${value}` }

function moveTabFocus(event: KeyboardEvent, index: number) {
  const count = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
    Home: 0, End: count - 1,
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

async function loadQueue() {
  if (!props.online) return
  const version = ++requestVersion
  const requestFilters = { ...filters }
  const requestPage = page.value
  loading.value = true
  failed.value = undefined
  try {
    const next = await readKycQueue(props.request, requestFilters, requestPage)
    if (version !== requestVersion) return
    if (requestPage > 0 && requestPage * next.limit >= next.total) {
      page.value = Math.max(0, Math.ceil(next.total / next.limit) - 1)
      return
    }
    queue.value = next
    loadedFilter.value = requestFilters
  } catch (failure) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(failure, t('Could not load the verification queue.', 'Impossible de charger la file de vérification.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

async function loadDetail() {
  const version = ++detailVersion
  const item = selection.value
  detailFailed.value = undefined
  if (detail.value?.id !== item?.id) detail.value = undefined
  if (!item || !props.online) {
    detailLoading.value = false
    return
  }
  detailLoading.value = true
  try {
    const application = await readKycApplication(props.request, item.id, item.kind)
    if (version === detailVersion) detail.value = application
  } catch (failure) {
    if (version === detailVersion) {
      detailFailed.value = () => displayAdminError(failure, t('Could not load this application.', 'Impossible de charger cette candidature.'))
    }
  } finally {
    if (version === detailVersion) detailLoading.value = false
  }
}

async function refreshQuietly() {
  if (!props.online) return
  await Promise.all([loading.value ? undefined : loadQueue(), reviewPanel.value?.refreshVisibleApplications(partnerKinds)])
}

function refreshVisibleApplications(kinds: readonly PartnerKind[]) {
  if (!props.online) return
  if (!loading.value) void loadQueue()
  void reviewPanel.value?.refreshVisibleApplications(kinds)
}

function searchNow() {
  if (searchTimer !== undefined) window.clearTimeout(searchTimer)
  searchTimer = undefined
  page.value = 0
  filters.search = searchInput.value.trim()
}

function selectRole(kind: PartnerKind | '') {
  filters.kind = kind
  if (kind && kind !== 'RIDER' && filters.mode === 'IN_PERSON') {
    filters.mode = ''
    filters.siteId = ''
  }
  page.value = 0
}

function selectMode() {
  if (filters.mode !== 'IN_PERSON') filters.siteId = ''
  page.value = 0
}

function selectApplication(item: KycApplication, event: Event) {
  selectedId.value = item.id
  void revealStackedRecord(event)
}

async function openRegistration(kind: PartnerKind) {
  if (!props.online) return
  if (newMenu.value) newMenu.value.open = false
  dialogKind.value = kind
  await nextTick()
  reviewPanel.value?.open()
}

async function openReview(application: PartnerApplication, code?: string) {
  if (!props.online) return
  dialogKind.value = application.kind
  await nextTick()
  await reviewPanel.value?.openApplication(application, code)
}

function reviewUpdated(application: PartnerApplication) {
  if (selection.value?.id === application.id) detail.value = application
  if (!loading.value) void loadQueue()
}

function manageApplication(operation: PartnerOperation, pane?: 'availability') {
  emit('manage', operation, pane)
}

function decisionRecorded(operation: PartnerOperation) {
  emit('changed', operation)
  void refreshQuietly()
}

watch(searchInput, () => {
  if (searchTimer !== undefined) window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(searchNow, 280)
})
watch([() => props.request, () => props.actorId], () => {
  requestVersion++
  detailVersion++
  queue.value = undefined
  detail.value = undefined
  loadedFilter.value = undefined
  selectedId.value = ''
  loading.value = false
  detailLoading.value = false
})
watch([() => props.request, () => props.actorId, () => props.online, () => ({ ...filters }), page], () => {
  if (!props.online) {
    requestVersion++
    loading.value = false
    return
  }
  void loadQueue()
}, { immediate: true })
watch([() => selection.value?.id, () => selection.value?.updatedAt, () => props.online, () => props.request], () => {
  void loadDetail()
})
onBeforeUnmount(() => {
  requestVersion++
  detailVersion++
  if (searchTimer !== undefined) window.clearTimeout(searchTimer)
})
defineExpose({ loading, refreshQuietly, refreshVisibleApplications })
</script>

<template>
  <div class="kyc-workspace">
    <div class="kyc-strip">
      <div class="kyc-kind-tabs" role="group" :aria-label="t('Filter by partner role', 'Filtrer par rôle partenaire')">
        <button v-for="kind in roleTabs" :key="kind" type="button" class="kyc-kind-tab" :aria-pressed="filters.kind === kind" @click="selectRole(kind)">
          {{ kind ? t(...pluralRoles[kind]) : t('All applications', 'Toutes les candidatures') }}
          <span v-if="queue && filters.state === 'PENDING'" class="kyc-kind-count">
            {{ kind ? queue.counts.byKind[kind] : queue.counts.pending }}
            <span class="sr-only">{{ t('pending', 'en attente') }}</span>
          </span>
        </button>
      </div>
      <div class="kyc-top-actions">
        <button type="button" class="text-button kyc-account-link" @click="emit('openAccounts')">
          <AdminIcon name="shield" :size="16" />{{ t('Account access', 'Accès aux comptes') }}
        </button>
        <button type="button" class="secondary" :disabled="!online" @click="visitLookup?.open()">
          <AdminIcon name="search" :size="16" />{{ t('Scan QR / code', 'Scanner QR / code') }}
        </button>
        <details ref="newMenu" class="kyc-new-menu">
          <summary class="kyc-new-trigger"><AdminIcon name="person" :size="16" />{{ t('New registration', 'Nouvelle inscription') }}<AdminIcon name="expand_more" :size="14" /></summary>
          <div class="kyc-new-options">
            <button v-for="kind in partnerKinds" :key="kind" type="button" class="secondary" :disabled="!online" @click="openRegistration(kind)">{{ t(...roleLabels[kind]) }}</button>
          </div>
        </details>
      </div>
    </div>

    <div class="kyc-summary" :aria-label="t('Verification status totals', 'Totaux de vérification')">
      <div v-for="card in summary" :key="card.label" class="panel kyc-summary-card">
        <span>{{ card.label }}</span>
        <AdminIcon :name="card.icon" :size="18" />
        <strong>{{ card.count === undefined ? '—' : card.count.toLocaleString(adminLanguage === 'fr' ? 'fr-FR' : 'en-GB') }}</strong>
      </div>
    </div>

    <div class="kyc-filters">
      <form class="kyc-search" @submit.prevent="searchNow">
        <label><span class="sr-only">{{ t('Search', 'Recherche') }}</span>
          <span class="kyc-search-field"><AdminIcon name="search" :size="16" />
            <input v-model="searchInput" type="search" maxlength="160" :placeholder="t('Name, reference or phone', 'Nom, référence ou téléphone')" />
          </span>
        </label>
      </form>
      <label class="kyc-select">
        <span>{{ t('Mode', 'Mode') }}</span>
        <select v-model="filters.mode" @change="selectMode">
          <option value="">{{ t('All modes', 'Tous les modes') }}</option>
          <option v-for="mode in kycModes" :key="mode" :value="mode">{{ t(...modes[mode]) }}</option>
        </select>
      </label>
      <label class="kyc-select">
        <span>{{ t('Verification site', 'Lieu de vérification') }}</span>
        <select v-model="filters.siteId" @change="page = 0">
          <option value="">{{ t('All sites', 'Tous les lieux') }}</option>
          <option v-for="site in queue?.sites ?? []" :key="site.id" :value="site.id">{{ site.name }}</option>
        </select>
      </label>
      <label class="kyc-select">
        <span>{{ t('Status', 'Statut') }}</span>
        <select v-model="filters.state" @change="page = 0">
          <option value="">{{ t('All statuses', 'Tous les statuts') }}</option>
          <option v-for="state in kycStates" :key="state" :value="state">{{ t(...states[state]) }}</option>
        </select>
      </label>
      <p v-if="queue" class="kyc-refreshed"><AdminIcon name="clock" :size="15" />
        {{ t('Updated', 'Actualisé') }}
        <time :datetime="queue.updatedAt">{{ formatAdminDateTime(queue.updatedAt) }}</time>
      </p>
    </div>

    <div v-if="failed || !online" class="kyc-feedback">
      <p v-if="failed" class="error-text" role="status">{{ failed() }}</p>
      <p v-else class="subtle" role="status">{{ t('Reconnect to refresh verification and record decisions.', 'Reconnectez-vous pour actualiser les dossiers et enregistrer les décisions.') }}</p>
      <button v-if="failed" type="button" class="secondary" :disabled="loading || !online" @click="refreshQuietly">{{ t('Retry', 'Réessayer') }}</button>
    </div>

    <div class="kyc-layout record-split-view">
      <section class="panel kyc-queue" :aria-labelledby="queueHeadingId">
        <header class="kyc-panel-heading">
          <h2 :id="queueHeadingId">{{ t('Verification queue', 'File de vérification') }}<span v-if="showingCurrentFilter && queue"> ({{ queue.total }})</span></h2>
        </header>
        <p v-if="loading && !showingCurrentFilter" class="kyc-empty" role="status">{{ t('Loading applications…', 'Chargement des candidatures…') }}</p>
        <p v-else-if="showingCurrentFilter && !queue?.applications.length" class="kyc-empty" role="status">
          {{ t('No applications match these filters.', 'Aucune candidature ne correspond à ces filtres.') }}
        </p>
        <ul v-if="showingCurrentFilter && queue?.applications.length" class="kyc-list">
          <li v-for="item in queue.applications" :key="item.id">
            <button class="kyc-case-row" type="button" :aria-pressed="selection?.id === item.id" @click="selectApplication(item, $event)">
              <span class="kyc-case-badges">
                <span class="status-pill" :class="item.mode === 'IN_PERSON' ? 'positive' : 'neutral'">{{ t(...modes[item.mode]) }}</span>
                <span class="kyc-role" :data-kind="item.kind">{{ t(...roleLabels[item.kind]) }}</span>
              </span>
              <strong>{{ applicationName(item) }}</strong>
              <span class="kyc-case-foot">
                <span>{{ item.site?.name || formatAdminDateTime(item.submittedAt) }}</span>
                <span class="status-pill" :class="statusTone(item)">{{ statusText(item) }}</span>
              </span>
            </button>
          </li>
        </ul>
        <footer v-if="showingCurrentFilter && queue && totalPages > 1" class="kyc-pagination">
          <button type="button" class="secondary" :disabled="page === 0 || !online || loading" @click="page--">{{ t('Previous', 'Précédent') }}</button>
          <span>{{ page + 1 }} / {{ totalPages }}</span>
          <button type="button" class="secondary" :disabled="page + 1 >= totalPages || !online || loading" @click="page++">{{ t('Next', 'Suivant') }}</button>
        </footer>
      </section>

      <aside v-if="selection && showingCurrentFilter" class="panel kyc-case record-preview" tabindex="-1" :aria-labelledby="caseHeadingId">
        <header class="kyc-panel-heading kyc-detail-heading">
          <div class="kyc-identity">
            <span class="kyc-identity-icon"><AdminIcon name="person" :size="20" /></span>
            <div>
              <h2 :id="caseHeadingId">{{ applicationName(selection) }}</h2>
              <p>{{ [
                selection.businessName && selection.displayName,
                selectedDetail?.details.phoneNumber || selection.phoneNumber,
                selectedDetail?.signedInRiderApplicant && t('Service in Lomé', 'Service à Lomé'),
              ].filter(Boolean).join(' · ') || t(...roleLabels[selection.kind]) }}</p>
            </div>
          </div>
          <div class="kyc-case-badges">
            <span class="kyc-role" :data-kind="selection.kind">{{ t(...roleLabels[selection.kind]) }}</span>
            <span class="status-pill" :class="statusTone(selection)">{{ statusText(selection) }}</span>
          </div>
        </header>
        <div class="kyc-detail-tabs" role="tablist" :aria-label="t('Verification details', 'Détails de la vérification')" @focusout="resetTabFocus">
          <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" class="kyc-detail-tab" type="button"
            role="tab" :aria-controls="panelId(item.id)" :aria-selected="tab === item.id" :tabindex="(focusedTab ?? tab) === item.id ? 0 : -1"
            @focus="focusedTab = item.id" @keydown="moveTabFocus($event, index)" @click="tab = item.id">
            {{ item.label }}
          </button>
        </div>
        <div v-for="item in inactiveTabs" :id="panelId(item.id)" :key="item.id" role="tabpanel" :aria-labelledby="tabId(item.id)" hidden />
        <section :id="panelId(tab)" class="kyc-tab-panel" role="tabpanel" :aria-labelledby="tabId(tab)" tabindex="0">
          <div v-if="detailFailed" class="kyc-feedback">
            <p class="error-text" role="status">{{ detailFailed() }}</p>
            <button type="button" class="secondary" :disabled="!online || detailLoading" @click="loadDetail">{{ t('Retry', 'Réessayer') }}</button>
          </div>
          <p v-else-if="detailLoading && !selectedDetail" class="subtle" role="status">{{ t('Loading application…', 'Chargement de la candidature…') }}</p>

          <template v-if="tab === 'documents'">
            <div v-if="selection.mode === 'IN_PERSON'" class="kyc-visit-summary">
              <AdminIcon :name="visit?.verifiedAt || selection.verifiedAt ? 'check' : 'location_on'" :size="18" />
              <div>
                <strong>{{ visit?.site.name || selection.site?.name || t('Verification site unavailable', 'Lieu de vérification indisponible') }}</strong>
                <p v-if="visit?.verifiedAt || selection.verifiedAt">{{ t('Originals checked', 'Originaux vérifiés') }} · {{ formatAdminDateTime((visit?.verifiedAt || selection.verifiedAt)!) }}</p>
                <p v-else-if="selection.site && !selection.site.available">{{ t('The applicant must choose an available site.', 'La personne candidate doit choisir un lieu disponible.') }}</p>
                <p v-else>{{ t('Confirm the applicant and inspect the originals at the selected site before recording the check.', 'Confirmez l’identité et examinez les originaux sur place avant d’enregistrer le contrôle.') }}</p>
              </div>
            </div>
            <ul v-if="originalKinds.length" class="kyc-check-list">
              <li v-for="kind in originalKinds" :key="kind">
                <AdminIcon name="shield" :size="17" /><strong>{{ riderOriginalLabel(kind) }}</strong>
                <span class="status-pill" :class="visit?.verifiedAt ? 'positive' : 'neutral'">{{ visit?.verifiedAt ? t('Original checked', 'Original vérifié') : t('Check required', 'Contrôle requis') }}</span>
              </li>
            </ul>
            <RiderVerificationEvidence v-for="item in displayChecks" :key="item.id" :verification="item" :application-id="selection.id"
              :state="selection.state" :download="downloadEvidence" :disabled="!online" />
            <template v-if="selectedDetail && !originalKinds.length && !displayChecks.length">
              <h3>{{ t('Submitted application', 'Candidature déposée') }}</h3>
              <dl class="kyc-facts">
                <div><dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ selectedDetail.details.displayName }}</dd></div>
                <div v-if="selectedDetail.details.businessName"><dt>{{ t('Business or site', 'Commerce ou point relais') }}</dt><dd>{{ selectedDetail.details.businessName }}</dd></div>
                <div v-if="selectedDetail.details.email || selectedDetail.details.phoneNumber">
                  <dt>{{ t('Submitted contact', 'Coordonnées déclarées') }}</dt>
                  <dd>{{ [selectedDetail.details.email, selectedDetail.details.phoneNumber].filter(Boolean).join(' · ') }}</dd>
                </div>
                <div v-if="!selectedDetail.signedInRiderApplicant && (selectedDetail.details.city || selectedDetail.details.neighborhood)">
                  <dt>{{ t('Area', 'Zone') }}</dt><dd>{{ [selectedDetail.details.neighborhood, selectedDetail.details.city].filter(Boolean).join(' · ') }}</dd>
                </div>
              </dl>
              <p v-if="selectedDetail.kind === 'RIDER'" class="subtle">
                {{ t('No verification photos are recorded for this application.', 'Aucune photo de vérification enregistrée pour cette candidature.') }}
              </p>
              <PartnerApplicationChecks v-else class="kyc-application-checks" :key="selectedDetail.id" :application="selectedDetail"
                :download="downloadEvidence" :disabled="!online" :map-pin-url="hubMapUrl" :approved-pin-url="approvedHubPinUrl" />
            </template>
            <p v-if="awaitingInformation" class="status-pill warning">{{ t('Awaiting applicant response', 'Réponse de la personne candidate en attente') }}</p>
            <p v-if="latestDecision" class="subtle">{{ latestDecision }}</p>
          </template>

          <template v-else-if="tab === 'requirements'">
            <h3>{{ t(...roleLabels[selection.kind]) }}</h3>
            <ul class="kyc-requirements">
              <li>{{ t('Review the submitted identity and contact information.', 'Examinez l’identité et les coordonnées déclarées.') }}</li>
              <li v-if="selection.kind === 'VENDOR'">{{ t('Confirm the business name and operating area before approving merchant access.', 'Confirmez le nom du commerce et sa zone d’activité avant d’approuver son accès.') }}</li>
              <li v-if="selection.kind === 'HUB'">{{ t('Confirm the relay point name, area and map pin before approving relay access.', 'Confirmez le nom, la zone et le repère du point relais avant d’approuver son accès.') }}</li>
              <li v-if="selection.kind === 'RIDER' && selectedDetail?.details.vehicleType">
                {{ t('Vehicle recorded', 'Véhicule déclaré') }} · {{ selectedDetail.details.vehicleType === 'Moto' ? t('Motorcycle', 'Moto') : selectedDetail.details.vehicleType === 'Bicycle' ? t('Bicycle', 'Vélo') : selectedDetail.details.vehicleType }}
              </li>
              <li v-if="selection.kind === 'RIDER' && selection.mode !== 'APPLICATION_ONLY'">
                {{ t('Review the requested rider evidence or record an in-person originals check, according to the selected method.', 'Examinez les justificatifs demandés ou enregistrez le contrôle des originaux sur place, selon le mode choisi.') }}
              </li>
              <li v-if="selection.kind === 'RIDER'">{{ t('Payout account verification is handled separately after rider approval.', 'Le compte de versement est vérifié séparément après l’approbation du livreur.') }}</li>
              <li v-if="selectedDetail?.documentReview?.required">
                {{ t('Review the required documents before approving the application.',
                  'Examinez les documents requis avant d’approuver la candidature.') }}
              </li>
              <li>{{ t('Record a reason when approving or declining the application.', 'Enregistrez un motif lors de l’approbation ou du refus.') }}</li>
            </ul>
          </template>

          <template v-else>
            <AdminRecordHistory v-if="audit.length" :entries="audit" />
            <p v-else-if="selectedDetail" class="subtle">{{ t('No review events recorded.', 'Aucun événement de vérification enregistré.') }}</p>
            <p class="kyc-application-id">
              {{ t('Application ID', 'Identifiant de candidature') }} <CopyableReference :reference="selection.id"
                :label="t('Copy application ID', 'Copier l’identifiant de la candidature')" />
            </p>
          </template>
        </section>

        <footer class="kyc-actions">
          <button v-if="payoutAccountsAvailable && selectedDetail?.state === 'APPROVED' && selectedDetail.kind === 'RIDER' && selectedDetail.operation?.entityId"
            type="button" class="secondary" :disabled="!online" @click="emit('manage', selectedDetail.operation, 'pay')">
            <AdminIcon name="payments" :size="16" />{{ t('Review payout account', 'Vérifier le compte de versement') }}
          </button>
          <button type="button" aria-haspopup="dialog" :disabled="!selectedDetail || !online || detailLoading || Boolean(detailFailed)"
            @click="selectedDetail && openReview(selectedDetail)">
            <AdminIcon name="shield" :size="16" />
            {{ selection.state === 'PENDING' ? t('Review application', 'Examiner la candidature') : t('Open application record', 'Ouvrir le dossier') }}
            <AdminIcon name="chevron_right" :size="16" />
          </button>
        </footer>
      </aside>

      <section v-else-if="queue && !loading" class="panel kyc-empty-case">
        <AdminIcon name="shield" :size="25" />
        <p>{{ t('Select an application to review its evidence and decisions.', 'Sélectionnez une candidature pour consulter les preuves et les décisions.') }}</p>
      </section>
    </div>

    <KycVisitLookup ref="visitLookup" :online="online" :lookup="reference => findRiderVisit(request, reference)" @found="openReview" />
    <PartnerOnboardingPanel :key="`${actorId}:${dialogKind}`" ref="reviewPanel" :kind="dialogKind" :actor-id="actorId"
      :request="request" :download-evidence="downloadEvidence" kyc-queue-available
      @changed="decisionRecorded" @manage="manageApplication" @review-updated="reviewUpdated" />
  </div>
</template>

<style scoped>
.kyc-workspace {
  --kyc-panel-wash: color-mix(in srgb, var(--surface) 72%, var(--surface-soft));
  container-type: inline-size;
}
.kyc-workspace :is(.kyc-summary-card, .kyc-queue, .kyc-case, .kyc-empty-case) {
  border-radius: var(--dispatch-panel-radius, 8px);
  box-shadow: var(--dispatch-panel-shadow, 0 1px 2px #26261f0a);
}
.kyc-strip, .kyc-top-actions, .kyc-case-badges, .kyc-case-foot, .kyc-identity, .kyc-actions, .kyc-feedback {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
.kyc-strip { justify-content: space-between; margin-block-end: 10px; border-block-end: 1px solid var(--line); padding-block-end: 4px; }
.kyc-kind-tabs { display: flex; flex-wrap: wrap; gap: 4px; }
.kyc-kind-tabs .kyc-kind-tab {
  min-height: 34px;
  padding: 5px 8px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.kyc-kind-tabs .kyc-kind-tab:hover { background: var(--dispatch-tint); color: var(--ink); }
.kyc-kind-tabs .kyc-kind-tab[aria-pressed='true'] { border-block-end-color: var(--dispatch-row-marker); color: var(--ink); }
.kyc-kind-count { font-variant-numeric: tabular-nums; color: var(--muted); font-weight: 500; }
.kyc-top-actions > button { min-height: 34px; padding: 5px 9px; border-radius: 6px; }
.kyc-new-menu { position: relative; }
.kyc-new-trigger {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 5px 9px;
  list-style: none;
  border-radius: 6px;
  background: var(--green);
  color: #fff;
  cursor: pointer;
}
.kyc-new-trigger:hover { background: var(--green-dark); }
.kyc-new-trigger::-webkit-details-marker { display: none; }
.kyc-new-options {
  position: absolute;
  z-index: 20;
  inset-block-start: calc(100% + 4px);
  inset-inline-end: 0;
  display: grid;
  min-width: max(100%, 130px);
  gap: 3px;
  padding: 4px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  box-shadow: 0 4px 12px #26261f14;
}
.kyc-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-block-end: 10px; }
.kyc-summary .kyc-summary-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-content: start;
  align-items: start;
  gap: 4px 8px;
  padding: 10px 12px;
  min-height: 69px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.35;
}
.kyc-summary-card strong { color: var(--ink); font-size: 21px; line-height: 1.18; font-variant-numeric: tabular-nums; }
.kyc-summary-card svg { color: var(--green); }
.kyc-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-block-end: 12px; }
.kyc-search { flex: 1 1 230px; }
.kyc-search label { min-width: 0; }
.kyc-search-field { position: relative; }
.kyc-search svg { position: absolute; inset-inline-start: 9px; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
.kyc-search input { min-height: 34px; padding: 5px 9px 5px 30px; border-radius: 6px; }
.kyc-select {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  min-width: 0;
  gap: 5px;
  padding-inline-start: 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
}
.kyc-select > span { flex: 0 0 auto; color: var(--muted); font-size: 11px; }
.kyc-filters .kyc-select select {
  width: auto;
  min-width: 0;
  min-height: 32px;
  max-width: 15ch;
  padding: 3px 4px;
  border: 0;
  background: transparent;
  font-size: 12px;
  text-overflow: ellipsis;
}
.kyc-select:focus-within { border-color: var(--dispatch-focus); box-shadow: 0 0 0 2px #ab762e29; }
.kyc-filters .kyc-select select:focus { box-shadow: none; }
.kyc-refreshed { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 0; color: var(--muted); font-size: 11px; }
.kyc-layout { display: grid; align-items: start; gap: 12px; }
.kyc-layout .kyc-queue, .kyc-layout .kyc-case { padding: 0; min-width: 0; }
.kyc-panel-heading, .kyc-pagination { padding: 9px 12px; border-block-end: 1px solid var(--line); }
.kyc-panel-heading { background: var(--kyc-panel-wash); border-start-start-radius: inherit; border-start-end-radius: inherit; }
.kyc-panel-heading h2 { margin: 0; color: var(--ink); font-size: 14px; }
.kyc-panel-heading p { margin: 2px 0 0; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.kyc-empty, .kyc-application-id { padding: 10px 12px; margin: 0; color: var(--muted); }
.kyc-empty-case { display: grid; justify-items: center; align-content: center; min-height: 160px; color: var(--muted); text-align: center; }
.kyc-list { display: grid; gap: 6px; max-height: 500px; overflow: auto; margin: 0; padding: 8px; list-style: none; }
.kyc-list .kyc-case-row {
  display: grid;
  justify-content: stretch;
  gap: 3px;
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--kyc-panel-wash);
  color: var(--ink);
  text-align: start;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.kyc-list .kyc-case-row:hover { background: var(--dispatch-row-hover); }
.kyc-case-row:focus-visible { outline-offset: -3px; }
.kyc-list .kyc-case-row[aria-pressed='true'] { background: var(--dispatch-attention); border-color: var(--dispatch-row-marker); }
.kyc-case-row .kyc-case-badges, .kyc-case-foot, .kyc-detail-heading, .kyc-pagination { justify-content: space-between; }
.kyc-case-row > strong { font-weight: 650; }
.kyc-case-foot { color: var(--muted); font-size: 11px; font-weight: 500; }
.kyc-workspace :is(.kyc-case-badges, .kyc-case-foot, .kyc-check-list) .status-pill { padding: 1px 6px; font-size: 11px; }
.kyc-role { display: inline-flex; padding: 2px 6px; border-radius: 4px; background: var(--dispatch-tint); color: var(--green-ink); font-size: 11px; font-weight: 650; }
.kyc-role[data-kind='RIDER'] { background: var(--mint); color: var(--dispatch-positive); }
.kyc-role[data-kind='VENDOR'] { background: var(--amber-soft); color: var(--amber); }
.kyc-pagination { display: flex; align-items: center; gap: 6px; border-block: 1px solid var(--line) 0; color: var(--muted); }
.kyc-pagination button { min-height: 30px; padding: 3px 7px; }
.kyc-detail-heading { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.kyc-identity { flex-wrap: nowrap; }
.kyc-identity-icon { display: grid; flex: 0 0 34px; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--mint); color: var(--dispatch-positive); }
.kyc-detail-tabs { display: flex; overflow-x: auto; max-width: 100%; padding-inline: 8px; border-block-end: 1px solid var(--line); }
.kyc-detail-tabs .kyc-detail-tab {
  flex: 0 0 auto;
  min-height: 35px;
  padding: 5px 8px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.kyc-detail-tabs .kyc-detail-tab:hover { background: var(--dispatch-tint); color: var(--ink); }
.kyc-detail-tabs .kyc-detail-tab[aria-selected='true'] { border-block-end-color: var(--dispatch-row-marker); color: var(--ink); font-weight: 700; }
.kyc-detail-tab:focus-visible { outline-offset: -3px; }
.kyc-tab-panel { min-height: 130px; padding: 11px 12px; }
.kyc-tab-panel h3 { margin: 0 0 8px; font-size: 13px; color: var(--ink); }
.kyc-tab-panel:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.kyc-visit-summary { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--dispatch-attention); }
.kyc-visit-summary > svg { color: var(--green); }
.kyc-visit-summary p { margin: 2px 0 0; color: var(--ink-soft); font-size: 12px; }
.kyc-check-list { list-style: none; padding: 0; margin: 6px 0 0; }
.kyc-check-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding: 7px 0; }
.kyc-check-list li + li { border-block-start: 1px solid var(--line); }
.kyc-check-list li > strong { font-weight: 600; }
.kyc-check-list li .status-pill { margin-inline-start: auto; }
.kyc-facts > div { grid-template-columns: minmax(0, 115px) minmax(0, 1fr); gap: 6px; padding: 6px 0; border-color: var(--line); }
.kyc-application-checks { margin-block-start: 12px; }
.kyc-facts dt { color: var(--muted); }
.kyc-facts dd { color: var(--ink); }
.kyc-requirements { padding-inline-start: 20px; margin: 0; }
.kyc-requirements li + li { margin-block-start: 5px; }
.kyc-actions {
  justify-content: flex-end;
  padding: 8px 12px;
  border-block-start: 1px solid var(--line);
  border-end-start-radius: inherit;
  border-end-end-radius: inherit;
  background: var(--kyc-panel-wash);
}
.kyc-actions > button { min-height: 34px; padding: 5px 10px; border-radius: 6px; font-size: 12px; }
.kyc-feedback { margin-block: 7px; }
.kyc-feedback p { margin: 0; }
@container (min-width: 610px) {
  .kyc-summary { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .kyc-search { flex: 0 1 240px; }
}
@container (min-width: 790px) {
  .kyc-layout { grid-template-columns: minmax(255px, 35%) minmax(0, 1fr); }
  .kyc-refreshed { margin-inline-start: auto; }
}
</style>
