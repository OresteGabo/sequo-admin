<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import AdminIcon from './AdminIcon.vue'
import AdminRecordHistory from './AdminRecordHistory.vue'
import CopyableReference from './CopyableReference.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { formatAdminDateTime, t } from './adminLocale'
import {
  blankPartnerDraft, draftFromDetails, partnerDetails, partnerRejectionEmailMessage as rejectionEmailMessage,
  parsePartnerMapPin, partnerMapPinUrl, preparePartnerIntent, restorePartnerIntent, sendPartnerIntent, verifyPartnerOperation,
  type PartnerApplication, type PartnerIntent, type PartnerKind, type PartnerOperation, type PartnerPreview,
} from './partnerOnboarding'

const props = defineProps<{ kind: PartnerKind; request: AdminControlRequest; actorId: string; pendingCount?: number }>()
const emit = defineEmits<{ changed: [operation: PartnerOperation]; manage: [operation: PartnerOperation] }>()
const label = computed(() => ({ VENDOR: 'vendor', RIDER: 'rider', HUB: 'hub' }[props.kind]))
const frenchLabel = computed(() => ({ VENDOR: 'commerçant', RIDER: 'livreur', HUB: 'point relais' }[props.kind]))
const applicationTitles: Record<PartnerKind, readonly [string, string]> = {
  VENDOR: ['Merchant applications', 'Candidatures des commerçants'],
  RIDER: ['Rider applications', 'Candidatures des livreurs'],
  HUB: ['Relay point applications', 'Candidatures des points relais'],
}
const modes = ['DIRECT', 'APPLICATIONS'] as const
const states = computed(() => ({ PENDING: t('Pending', 'En attente'), APPROVED: t('Approved', 'Approuvée'), REJECTED: t('Declined', 'Refusée') }))
const queueStatuses = ['PENDING', 'APPROVED', 'REJECTED'] as const
const queueStatusLabels = computed(() => ({
  ...states.value,
  APPROVED: t('Approved', 'Approuvées'),
  REJECTED: t('Declined', 'Refusées'),
}))
const queueIcon = computed(() => ({ VENDOR: 'storefront', RIDER: 'riders', HUB: 'inventory_2' }[props.kind]))
const vehicleLabels: Readonly<Record<string, readonly [string, string]>> = {
  Moto: ['Motorcycle', 'Moto'], Bicycle: ['Bicycle', 'Vélo'], Car: ['Car', 'Voiture'], Van: ['Van', 'Camionnette'],
}
const actionLabels: Readonly<Record<string, readonly [string, string]>> = {
  SUBMIT: ['Submitted', 'Candidature déposée'],
  APPROVE: ['Approved', 'Candidature approuvée'],
  REJECT: ['Declined', 'Candidature refusée'],
  REGISTER: ['Registered', 'Inscription enregistrée'],
}
const declineReasonLimit = 240
const copyApplicationLabel = computed(() => t('Copy application ID', 'Copier l’identifiant de la candidature'))
const dialog = ref<HTMLDialogElement | null>(null)
const focusTarget = ref<HTMLElement | null>(null)
const mode = ref<'DIRECT' | 'APPLICATIONS'>('DIRECT')
const step = ref<'QUEUE' | 'DETAIL' | 'APPROVE' | 'DECLINE'>('QUEUE')
const state = ref<PartnerApplication['state']>('PENDING')
const emptyQueueText = computed(() => {
  if (state.value === 'APPROVED') return t('No approved applications.', 'Aucune candidature approuvée.')
  if (state.value === 'REJECTED') return t('No declined applications.', 'Aucune candidature refusée.')
  return t('No pending applications.', 'Aucune candidature en attente.')
})
const rows = ref<PartnerApplication[]>([])
const queuePendingCount = ref<number>()
const refreshFailed = ref(false)
const reviewChanged = ref(false)
const count = computed(() => props.pendingCount ?? queuePendingCount.value)
const countDescription = computed(() => count.value === undefined ? '' : t(
  `${count.value} pending application${count.value === 1 ? '' : 's'}`,
  `${count.value} candidature${count.value === 1 ? '' : 's'} en attente`,
))
const selected = ref<PartnerApplication | null>(null)
const draft = reactive(blankPartnerDraft())
const mapPinLink = ref('')
const savedPinUrl = computed(() => partnerMapPinUrl(
  draft.latitude.trim() ? Number(draft.latitude) : null,
  draft.longitude.trim() ? Number(draft.longitude) : null,
))
const draftPinUrl = computed(() => {
  if (!mapPinLink.value.trim()) return savedPinUrl.value
  const pin = parsePartnerMapPin(mapPinLink.value)
  return pin ? partnerMapPinUrl(pin.latitude, pin.longitude) : null
})
const applicationPinUrl = computed(() => partnerMapPinUrl(
  selected.value?.details.latitude ?? null, selected.value?.details.longitude ?? null,
))
const reason = ref('')
const workforce = ref('Freelancer')
const preview = ref<PartnerPreview | null>(null)
const reviewed = ref<PartnerIntent | null>(null)
const reviewedPinUrl = computed(() => partnerMapPinUrl(
  reviewed.value?.body.details?.latitude ?? null, reviewed.value?.body.details?.longitude ?? null,
))
const pending = ref<PartnerIntent | null>(null)
const result = ref<PartnerOperation | null>(null)
const resultEmail = computed(() => result.value && rejectionEmailMessage(result.value))
const decisionTime = computed(() => result.value && new Date(result.value.createdAt).toLocaleString(
  t('en-US', 'fr-FR'), { dateStyle: 'medium', timeStyle: 'short' },
))
const decisionTitle = computed(() => {
  if (result.value?.action === 'REJECT') return t('Application declined', 'Candidature refusée')
  const titles: Record<PartnerKind, readonly [string, string]> = {
    VENDOR: ['Merchant profile ready', 'Profil du commerçant prêt'],
    RIDER: ['Rider profile ready', 'Profil du livreur prêt'],
    HUB: ['Relay point profile ready', 'Profil du point relais prêt'],
  }
  return t(...titles[props.kind])
})
const loading = ref(false)
const busy = ref(false)
const error = ref<(() => string) | null>(null)
const notice = ref<(() => string) | null>(null)
const absent = ref(false)
const storageKey = computed(() => `sequo_partner_pending:${props.actorId}:${props.kind}`)
const locked = computed(() => busy.value || pending.value !== null || reviewed.value !== null)
const applicantEmail = computed(() => selected.value?.details.email?.trim() || null)
const reviewingApplication = computed(() => mode.value === 'APPLICATIONS' && selected.value !== null)
let generation = 0
let queueRequest = 0
let queueNeedsRefresh = false

function message(error: unknown) {
  return displayAdminError(error, t('The partner action could not be confirmed.', 'L’action concernant le partenaire n’a pas pu être confirmée.'))
}
function vehicleLabel(vehicle: string | null | undefined) {
  return vehicle && Object.hasOwn(vehicleLabels, vehicle) ? t(...vehicleLabels[vehicle]!) : t('Vehicle unavailable', 'Véhicule indisponible')
}
function applicationDate(submittedAt: string) {
  return new Date(submittedAt).toLocaleDateString(t('en-US', 'fr-FR'), { dateStyle: 'medium' })
}
function actionLabel(action: string) {
  return Object.hasOwn(actionLabels, action) ? t(...actionLabels[action]!) : t('Action unavailable', 'Action indisponible')
}
function clearDraft() {
  Object.assign(draft, blankPartnerDraft())
  mapPinLink.value = ''
  reason.value = ''
  workforce.value = 'Freelancer'
  preview.value = null
}
async function focusView() {
  await nextTick()
  if (dialog.value?.open) focusTarget.value?.focus()
}
async function loadQueue(quiet = false) {
  const current = generation
  const requestId = ++queueRequest
  const filter = state.value
  if (!quiet) {
    loading.value = true
    error.value = null
    refreshFailed.value = false
  }
  try {
    const data = await props.request<PartnerApplication[]>(`/api/admin/web/partner-applications?kind=${props.kind}&state=${filter}`)
    if (current !== generation || requestId !== queueRequest) return
    if (!Array.isArray(data)) throw new Error('Invalid application list.')
    rows.value = data
    queueNeedsRefresh = false
    refreshFailed.value = false
    if (step.value === 'QUEUE') error.value = null
    if (filter === 'PENDING') queuePendingCount.value = data.length
  } catch (failure) {
    if (current === generation && requestId === queueRequest) {
      if (quiet || rows.value.length) refreshFailed.value = true
      else {
        rows.value = []
        error.value = () => displayAdminError(failure,
          t('Could not load applications. Try again.', 'Impossible de charger les candidatures. Réessayez.'))
      }
    }
  } finally {
    if (current === generation && requestId === queueRequest) loading.value = false
  }
}
function selectQueueStatus(status: PartnerApplication['state']) {
  if (state.value === status) return
  rows.value = []
  state.value = status
  void loadQueue()
}

async function refreshVisibleApplications(kinds: readonly PartnerKind[]) {
  if (!kinds.includes(props.kind) || !dialog.value?.open || mode.value !== 'APPLICATIONS' ||
      pending.value || busy.value) return
  if (result.value) {
    const operation = result.value
    if (operation.action !== 'REJECT' || !operation.applicationId ||
        operation.rejectionEmailStatus === 'SENT' || operation.rejectionEmailStatus === 'FAILED') return
    const version = generation
    try {
      const updated = await props.request<PartnerApplication>(`/api/admin/web/partner-applications/${encodeURIComponent(operation.applicationId)}`)
      if (version === generation && result.value === operation && dialog.value?.open &&
          updated.id === operation.applicationId && updated.operation?.id === operation.id) {
        result.value = updated.operation
      }
    } catch { /* Keep the last confirmed decision visible. */ }
    return
  }
  if (step.value === 'QUEUE') {
    await loadQueue(true)
    return
  }
  const application = selected.value
  if (!application) return
  queueNeedsRefresh = true
  const current = generation
  const stillSelected = () => current === generation && dialog.value?.open && selected.value === application
  try {
    const updated = await props.request<PartnerApplication>(`/api/admin/web/partner-applications/${encodeURIComponent(application.id)}`)
    if (!stillSelected() || pending.value) return
    if (updated?.id !== application.id || updated.kind !== props.kind) {
      throw new Error('The application response does not match the selected record.')
    }
    refreshFailed.value = false
    if (step.value === 'DETAIL' && !locked.value) {
      selected.value = updated
    } else if (updated.state !== application.state || updated.updatedAt !== application.updatedAt) {
      reviewChanged.value = true
    }
  } catch {
    if (stillSelected()) refreshFailed.value = true
  }
}

function chooseMode(next: typeof mode.value) {
  if (locked.value) return
  mode.value = next
  step.value = 'QUEUE'
  selected.value = null
  result.value = null
  notice.value = null
  error.value = null
  refreshFailed.value = false
  reviewChanged.value = false
  clearDraft()
  if (next === 'APPLICATIONS') {
    if (state.value !== 'PENDING') selectQueueStatus('PENDING')
    else void loadQueue()
  }
  void focusView()
}
function open() {
  if (!dialog.value || dialog.value.open) return
  if (!pending.value) {
    reviewed.value = null
    chooseMode('DIRECT')
  }
  dialog.value.showModal()
  void focusView()
}
function close() {
  if (!busy.value) dialog.value?.close()
}
function reviewApplication(application: PartnerApplication) {
  if (locked.value) return
  selected.value = application
  step.value = 'DETAIL'
  result.value = null
  notice.value = null
  error.value = null
  refreshFailed.value = false
  reviewChanged.value = false
  clearDraft()
  void focusView()
}
function showDecision(next: 'APPROVE' | 'DECLINE') {
  if (locked.value || selected.value?.state !== 'PENDING') return
  error.value = null
  reason.value = ''
  if (next === 'APPROVE') Object.assign(draft, draftFromDetails(selected.value.details))
  step.value = next
  void focusView()
}
function returnToQueue(later = false) {
  if (locked.value) return
  selected.value = null
  step.value = 'QUEUE'
  error.value = null
  clearDraft()
  const changed = reviewChanged.value
  reviewChanged.value = false
  notice.value = null
  if (later) {
    notice.value = () => changed
      ? t('No decision recorded in this session.', 'Aucune décision enregistrée dans cette session.')
      : t('No decision recorded. The application stays pending.', 'Aucune décision enregistrée. La candidature reste en attente.')
  }
  if (queueNeedsRefresh) void loadQueue(true)
  void focusView()
}
async function review() {
  if (locked.value || reviewChanged.value) return
  error.value = null
  notice.value = null
  const current = generation
  busy.value = true
  try {
    const details = partnerDetails(props.kind, draft, mapPinLink.value)
    if (!reason.value.trim()) throw new AdminDisplayError('Add the reason for this registration or approval.', 'Indiquez le motif de cette inscription ou approbation.')
    const data = await props.request<PartnerPreview>('/api/admin/web/onboarding/preview', true, 'POST', { kind: props.kind, details })
    if (current !== generation) return
    preview.value = data
    reviewed.value = preparePartnerIntent(props.actorId, props.kind, data, reason.value, crypto.randomUUID(), workforce.value, selected.value)
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = () => displayAdminError(failure,
      t('Could not review these details. Check them and try again.', 'Impossible de vérifier ces informations. Contrôlez-les et réessayez.'))
  } finally {
    if (current === generation) busy.value = false
  }
}
function reviewReject() {
  if (locked.value || reviewChanged.value || selected.value?.state !== 'PENDING') return
  const applicantReason = reason.value.trim()
  if (!applicantReason || applicantReason.length > declineReasonLimit) {
    error.value = () => t(`Enter an applicant-facing reason of up to ${declineReasonLimit} characters.`, `Indiquez un motif destiné à la personne candidate, en ${declineReasonLimit} caractères maximum.`)
    return
  }
  error.value = null
  reviewed.value = {
    actorId: props.actorId,
    kind: props.kind,
    action: 'REJECT',
    applicationId: selected.value.id,
    body: {
      reason: applicantReason,
      idempotencyKey: crypto.randomUUID(),
      expectedApplicationUpdatedAt: selected.value.updatedAt,
    },
  }
  void focusView()
}
function editReview() {
  reviewed.value = null
  preview.value = null
  error.value = null
  void focusView()
}
function deferReview() {
  if (busy.value || pending.value) return
  reviewed.value = null
  returnToQueue(true)
}
function applyResult(operation: PartnerOperation, recovered = false) {
  result.value = operation
  sessionStorage.removeItem(storageKey.value)
  pending.value = null
  selected.value = null
  absent.value = false
  clearDraft()
  if (operation.action !== 'REGISTER') {
    mode.value = 'APPLICATIONS'
    step.value = 'QUEUE'
    state.value = 'PENDING'
  }
  reviewChanged.value = false
  refreshFailed.value = false
  notice.value = recovered ? () => t('Action confirmed in the history.', 'Action confirmée dans l’historique.') : null
  emit('changed', operation)
  void focusView()
}
async function confirm() {
  const intent = pending.value ?? reviewed.value
  if (!intent || busy.value || (reviewChanged.value && !pending.value)) return
  try {
    sessionStorage.setItem(storageKey.value, JSON.stringify(intent))
  } catch {
    error.value = () => t('The reviewed action could not be saved for retry. No request was sent.', 'L’action examinée n’a pas pu être enregistrée pour un nouvel essai. Aucune requête n’a été envoyée.')
    return
  }
  pending.value = intent
  reviewed.value = null
  absent.value = false
  busy.value = true
  error.value = null
  const current = generation
  try {
    const operation = await sendPartnerIntent(props.request, intent)
    if (current === generation) applyResult(operation)
  } catch (failure) {
    if (current === generation) error.value = () => `${message(failure)} ${t('The exact reviewed action is retained for recovery.', 'L’action examinée a été conservée à l’identique pour permettre sa reprise.')}`
  } finally {
    if (current === generation) busy.value = false
  }
}
async function checkPending() {
  const intent = pending.value
  if (!intent || busy.value) return
  const current = generation
  busy.value = true
  error.value = null
  absent.value = false
  try {
    const data = await props.request<{ operation: PartnerOperation | null }>(`/api/admin/web/onboarding/operations/${encodeURIComponent(intent.body.idempotencyKey)}`)
    if (current !== generation) return
    if (data.operation) {
      applyResult(verifyPartnerOperation(data.operation, intent), true)
    } else {
      absent.value = true
      notice.value = () => t('No saved action found. Retry the same action or reopen the application before editing.', 'Aucune action enregistrée. Relancez la même action ou rouvrez la candidature avant de la modifier.')
    }
  } catch (failure) {
    if (current === generation) error.value = () => message(failure)
  } finally {
    if (current === generation) busy.value = false
  }
}
async function editUnrecorded() {
  const intent = pending.value
  if (!intent || !absent.value || busy.value) return
  const current = generation
  busy.value = true
  error.value = null
  try {
    if (intent.action !== 'REGISTER') {
      const currentApplications = await props.request<PartnerApplication[]>(`/api/admin/web/partner-applications?kind=${props.kind}&state=PENDING`)
      if (current !== generation) return
      const application = currentApplications.find(row => row.id === intent.applicationId)
      if (!application) throw new AdminDisplayError('The saved application is no longer pending in this queue. Check its server history before retrying.', 'La candidature enregistrée n’est plus en attente. Consultez son historique sur le serveur avant de réessayer.')
      selected.value = application
      mode.value = 'APPLICATIONS'
      step.value = intent.action === 'REJECT' ? 'DECLINE' : 'APPROVE'
      state.value = 'PENDING'
      rows.value = currentApplications
      queuePendingCount.value = currentApplications.length
    }
    sessionStorage.removeItem(storageKey.value)
    pending.value = null
    absent.value = false
    notice.value = null
    clearDraft()
    if (intent.body.details) Object.assign(draft, draftFromDetails(intent.body.details))
    reason.value = intent.body.reason
    workforce.value = intent.body.workforceType || 'Freelancer'
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = () => message(failure)
  } finally {
    if (current === generation) busy.value = false
  }
}
function manage(operation: PartnerOperation) {
  close()
  emit('manage', operation)
}

watch(() => [props.actorId, props.kind], () => {
  generation++
  queueRequest++
  dialog.value?.close()
  mode.value = 'DIRECT'
  step.value = 'QUEUE'
  state.value = 'PENDING'
  rows.value = []
  queuePendingCount.value = undefined
  selected.value = null
  reviewed.value = null
  pending.value = null
  result.value = null
  notice.value = null
  error.value = null
  refreshFailed.value = false
  reviewChanged.value = false
  queueNeedsRefresh = false
  busy.value = false
  loading.value = false
  absent.value = false
  clearDraft()
  try {
    const saved = sessionStorage.getItem(storageKey.value)
    if (saved) {
      pending.value = restorePartnerIntent(saved, props.actorId, props.kind)
      notice.value = () => t('A reviewed action is saved. Check its result or retry the same details.', 'Une action examinée est enregistrée. Vérifiez le résultat ou réessayez avec les mêmes informations.')
    }
  } catch (failure) { error.value = () => message(failure) }
}, { immediate: true })
onBeforeUnmount(() => { generation++; dialog.value?.close() })
defineExpose({ open, refreshVisibleApplications })
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog partner-onboarding" aria-labelledby="partner-onboarding-title" @cancel.prevent="close" @keydown.stop>
    <header class="partner-header">
      <h2 id="partner-onboarding-title">{{ mode === 'APPLICATIONS' ? t(...applicationTitles[kind]) : t(`Add a ${label}`, `Ajouter un ${frenchLabel}`) }}</h2>
      <button type="button" class="icon-button partner-close" :aria-label="t('Close', 'Fermer')" :title="t('Close', 'Fermer')" :disabled="busy" @click="close">
        <AdminIcon name="close" :size="19" />
      </button>
    </header>
    <nav class="partner-modes" :aria-label="t('Onboarding view', 'Inscription des partenaires')">
      <button
        v-for="item in modes" :key="item" type="button"
        :aria-pressed="mode === item" :disabled="locked"
        :aria-describedby="item === 'APPLICATIONS' && countDescription ? 'partner-onboarding-pending-count' : undefined"
        @click="chooseMode(item)"
      >{{ item === 'DIRECT' ? t('New', 'Nouvelle inscription') : t('Applications', 'Candidatures') }}<span v-if="item === 'APPLICATIONS' && count" class="partner-count" aria-hidden="true">{{ count }}</span></button>
      <span v-if="countDescription" id="partner-onboarding-pending-count" hidden>{{ countDescription }}</span>
    </nav>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="notice" class="notice-text" role="status">{{ notice() }}</p>
    <p v-if="refreshFailed" class="subtle" role="status">
      {{ t('Could not update applications. The last loaded information is shown.', 'Impossible d’actualiser les candidatures. Les dernières informations chargées restent visibles.') }}
    </p>
    <p v-if="reviewChanged" class="notice-text" role="status">
      {{ t('This application changed in another session. Return to the list to see the latest decision.', 'Cette candidature a changé dans une autre session. Revenez à la liste pour consulter la dernière décision.') }}
    </p>

    <section v-if="result" class="partner-result" aria-labelledby="partner-decision-title">
      <header class="partner-decision" :class="{ 'is-declined': result.action === 'REJECT' }">
        <span class="partner-decision-icon"><AdminIcon :name="result.action === 'REJECT' ? 'close' : 'check'" :size="22" /></span>
        <div>
          <h3 id="partner-decision-title" ref="focusTarget" tabindex="-1">{{ decisionTitle }}</h3>
          <p class="partner-applicant">{{ result.details.displayName }}</p>
          <p v-if="result.details.businessName" class="partner-business">{{ result.details.businessName }}</p>
        </div>
      </header>

      <p v-if="result.action !== 'REJECT'" class="partner-sign-in">
        {{ t('They can now sign in through their app to access their profile.', 'La personne peut maintenant se connecter à son application pour accéder à son profil.') }}
      </p>
      <dl class="partner-decision-facts">
        <div>
          <dt>{{ t('Recorded on', 'Date de décision') }}</dt>
          <dd><time :datetime="result.createdAt">{{ decisionTime }}</time></dd>
        </div>
        <div v-if="result.actorReference">
          <dt>{{ t('Recorded by', 'Enregistrée par') }}</dt>
          <dd>{{ result.actorReference }}</dd>
        </div>
        <div v-if="result.entityReference">
          <dt>{{ t('Profile reference', 'Référence du profil') }}</dt>
          <dd><CopyableReference :reference="result.entityReference" /></dd>
        </div>
        <div v-if="result.userReference">
          <dt>{{ t('Account reference', 'Référence du compte') }}</dt>
          <dd><CopyableReference :reference="result.userReference" /></dd>
        </div>
      </dl>

      <div v-if="result.reason || resultEmail" class="partner-result-cards">
        <section v-if="result.reason">
          <h4>{{ result.action === 'REJECT' ? t('Reason for declining', 'Motif du refus') : t('Reason', 'Motif') }}</h4>
          <p class="partner-result-reason">{{ result.reason }}</p>
        </section>
        <section v-if="resultEmail" class="partner-result-email">
          <h4><AdminIcon name="mail" :size="16" />{{ t('Email status', 'Statut de l’e-mail') }}</h4>
          <p role="status">{{ resultEmail }}</p>
        </section>
      </div>

      <details v-if="result.applicationId" class="partner-support">
        <summary>
          <AdminIcon name="info" :size="16" />{{ t('Support details', 'Détails pour l’assistance') }}
          <AdminIcon name="expand_more" :size="16" class="partner-support-caret" />
        </summary>
        <div class="partner-support-detail">
          <span>{{ t('Application identifier', 'Identifiant de la candidature') }}</span>
          <CopyableReference :reference="result.applicationId" :label="copyApplicationLabel" />
        </div>
      </details>

      <footer class="partner-actions partner-result-actions">
        <button v-if="result.entityId" type="button" @click="manage(result)">{{ t(`Open ${label} settings`, `Ouvrir les paramètres du ${frenchLabel}`) }}</button>
        <button type="button" :class="{ secondary: result.entityId }" @click="chooseMode(mode === 'DIRECT' ? 'DIRECT' : 'APPLICATIONS')">
          <AdminIcon v-if="mode === 'APPLICATIONS'" name="arrow_forward" :size="16" class="partner-back-arrow" />
          {{ mode === 'DIRECT' ? t(`Add another ${label}`, `Ajouter un autre ${frenchLabel}`) : t('Back to applications', 'Retour aux candidatures') }}
        </button>
      </footer>
    </section>

    <section v-else-if="pending" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">{{ t('Saved action awaiting confirmation', 'Action enregistrée en attente de confirmation') }}</h3>
      <p v-if="pending.body.details?.displayName || selected?.details.displayName">{{ pending.body.details?.displayName || selected?.details.displayName }}</p>
      <p>{{ pending.body.details?.businessName || pending.body.details?.email || actionLabel(pending.action) }}</p>
      <details v-if="pending.applicationId">
        <summary>{{ t('Support details', 'Détails pour l’assistance') }}</summary>
        <p>
          {{ t('Application identifier', 'Identifiant de la candidature') }}
          <CopyableReference :reference="pending.applicationId" :label="copyApplicationLabel" />
        </p>
      </details>
      <p>{{ pending.body.reason }}</p>
      <p>{{ t('Check the application history before editing these details.', 'Vérifiez l’historique de la candidature avant de modifier ces informations.') }}</p>
      <div class="partner-actions">
        <button type="button" class="secondary" :disabled="busy" @click="checkPending">{{ t('Check saved result', 'Vérifier le résultat enregistré') }}</button>
        <button type="button" :disabled="busy" @click="confirm">{{ t('Retry exact action', 'Réessayer la même action') }}</button>
        <button v-if="absent" type="button" class="secondary" :disabled="busy" @click="editUnrecorded">{{ t('Return to details after checking', 'Revenir aux détails après vérification') }}</button>
      </div>
    </section>

    <section v-else-if="reviewed" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">{{ reviewed.action === 'REJECT' ? t('Reject this application?', 'Refuser cette candidature ?') : t(`Confirm ${label} ${selected ? 'approval' : 'registration'}`, `Confirmer ${selected ? 'l’approbation' : 'l’inscription'} du ${frenchLabel}`) }}</h3>
      <template v-if="reviewed.action === 'REJECT'">
        <p>{{ selected?.details.displayName }}</p>
        <p v-if="applicantEmail"><strong>{{ t('Email recipient', 'Destinataire de l’e-mail') }}</strong> {{ applicantEmail }}</p>
        <p v-else>{{ t('Email unavailable. The application can still be rejected.', 'Aucune adresse e-mail disponible. La candidature peut tout de même être refusée.') }}</p>
        <p><strong>{{ t('Applicant-facing reason', 'Motif communiqué à la personne candidate') }}</strong> {{ reviewed.body.reason }}</p>
      </template>
      <template v-else>
        <p v-if="preview?.existingAccount"><strong>{{ t('Existing account matched', 'Compte existant trouvé') }}</strong> {{ preview.existingAccount.displayName || preview.existingAccount.email || preview.existingAccount.phoneNumber }} · {{ preview.existingAccount.publicReference }}{{ t('. Its identity details are retained.', '. Ses informations d’identité sont conservées.') }}</p>
        <p v-else>{{ t('A new account will be created with the reviewed contact details.', 'Un nouveau compte sera créé à partir des coordonnées examinées.') }}</p>
        <dl v-if="reviewed.body.details" class="operational-facts">
          <div><dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ reviewed.body.details.displayName }}</dd></div>
          <div v-if="reviewed.body.details.businessName"><dt>{{ t('Business name', 'Nom commercial') }}</dt><dd>{{ reviewed.body.details.businessName }}</dd></div>
          <div v-if="reviewed.body.details.email"><dt>{{ t('Email', 'E-mail') }}</dt><dd>{{ reviewed.body.details.email }}</dd></div>
          <div v-if="reviewed.body.details.phoneNumber"><dt>{{ t('Phone', 'Téléphone') }}</dt><dd>{{ reviewed.body.details.phoneNumber }}</dd></div>
          <div><dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ [reviewed.body.details.neighborhood, reviewed.body.details.city].filter(Boolean).join(', ') }}</dd></div>
          <template v-if="kind === 'RIDER'">
            <div><dt>{{ t('Vehicle', 'Véhicule') }}</dt><dd>{{ vehicleLabel(reviewed.body.details.vehicleType) }}</dd></div>
            <div><dt>{{ t('Employment type', 'Type d’emploi') }}</dt><dd>{{ reviewed.body.workforceType === 'SequoSalaried' ? t('SEQUO salaried', 'Salarié SEQUO') : t('Independent rider', 'Livreur indépendant') }}</dd></div>
          </template>
        </dl>
        <p v-if="kind === 'HUB' && reviewedPinUrl">
          <a :href="reviewedPinUrl" target="_blank" rel="noopener noreferrer">{{ t('Check relay point on the map', 'Vérifier le point relais sur la carte') }}</a>
        </p>
        <p><strong>{{ t('Reason', 'Motif') }}</strong> {{ reviewed.body.reason }}</p>
      </template>
      <div class="partner-actions">
        <button type="button" class="secondary" @click="editReview">{{ reviewed.action === 'REJECT' ? t('Edit reason', 'Modifier le motif') : t('Back to details', 'Retour aux détails') }}</button>
        <button type="button" :aria-disabled="reviewChanged" @click="confirm">{{ reviewed.action === 'REJECT' ? t('Reject application', 'Refuser la candidature') : t('Confirm and register', 'Confirmer et inscrire') }}</button>
        <button v-if="selected" type="button" class="secondary" @click="deferReview">{{ t('Review later', 'Examiner plus tard') }}</button>
      </div>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && step === 'QUEUE'" class="partner-queue" aria-labelledby="partner-queue-title">
      <h3 id="partner-queue-title" ref="focusTarget" tabindex="-1" class="sr-only">{{ t('Application list', 'Liste des candidatures') }}</h3>
      <div class="partner-queue-tools">
        <div class="partner-status-filters" role="group" :aria-label="t('Application status', 'Statut de la candidature')">
          <button v-for="status in queueStatuses" :key="status" type="button" :aria-pressed="state === status"
            @click="selectQueueStatus(status)">{{ queueStatusLabels[status] }}</button>
        </div>
        <button type="button" class="secondary icon-button partner-queue-refresh"
          :aria-label="t('Refresh applications', 'Actualiser les candidatures')"
          :title="t('Refresh applications', 'Actualiser les candidatures')"
          :aria-disabled="loading" @click="!loading && loadQueue()">
          <AdminIcon name="refresh" :size="18" :class="{ spinning: loading }" />
        </button>
      </div>
      <div :aria-busy="loading">
        <ul v-if="rows.length" class="partner-application-list">
          <li v-for="row in rows" :key="row.id">
            <span class="partner-application-icon"><AdminIcon :name="queueIcon" :size="20" /></span>
            <div class="partner-application-copy">
              <h4>{{ row.details.businessName || row.details.displayName }}</h4>
              <p v-if="row.details.businessName && row.details.businessName !== row.details.displayName">{{ row.details.displayName }}</p>
              <div class="partner-application-meta">
                <span v-if="row.details.city || row.details.neighborhood">{{ [row.details.city, row.details.neighborhood].filter(Boolean).join(', ') }}</span>
                <span class="partner-application-date">
                  <AdminIcon name="calendar" :size="14" />
                  <time :datetime="row.submittedAt" :title="formatAdminDateTime(row.submittedAt)">{{ applicationDate(row.submittedAt) }}</time>
                </span>
              </div>
            </div>
            <button type="button" class="secondary partner-application-action" @click="reviewApplication(row)">
              {{ row.state === 'PENDING' ? t('Review application', 'Examiner la candidature') : t('View decision', 'Voir la décision') }}
              <AdminIcon name="chevron_right" :size="15" />
            </button>
          </li>
        </ul>
        <p v-else-if="!error" class="partner-queue-empty" role="status">
          {{ loading ? t('Loading applications…', 'Chargement des candidatures…') : emptyQueueText }}
        </p>
      </div>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && selected && step === 'DETAIL'" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">{{ selected.details.businessName || selected.details.displayName }} · {{ states[selected.state] }}</h3>
      <dl class="operational-facts">
        <div v-if="selected.details.businessName"><dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ selected.details.displayName }}</dd></div>
        <div v-if="applicantEmail"><dt>{{ t('Email', 'E-mail') }}</dt><dd>{{ applicantEmail }}</dd></div>
        <div v-if="selected.details.phoneNumber"><dt>{{ t('Phone', 'Téléphone') }}</dt><dd>{{ selected.details.phoneNumber }}</dd></div>
        <div v-if="selected.details.city || selected.details.neighborhood">
          <dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ [selected.details.neighborhood, selected.details.city].filter(Boolean).join(', ') }}</dd>
        </div>
        <div v-if="selected.details.landmark"><dt>{{ t('Directions', 'Indications d’accès') }}</dt><dd>{{ selected.details.landmark }}</dd></div>
        <div v-if="selected.details.vehicleType"><dt>{{ t('Vehicle', 'Véhicule') }}</dt><dd>{{ vehicleLabel(selected.details.vehicleType) }}</dd></div>
        <div><dt>{{ t('Submitted', 'Date de candidature') }}</dt><dd>{{ formatAdminDateTime(selected.submittedAt) }}</dd></div>
      </dl>
      <p v-if="kind === 'HUB' && applicationPinUrl">
        <a :href="applicationPinUrl" target="_blank" rel="noopener noreferrer">{{ t('View the submitted map pin', 'Voir le repère fourni sur la carte') }}</a>
      </p>
      <p v-if="selected.reviewReason"><strong>{{ t('Review reason', 'Motif de la décision') }}</strong> {{ selected.reviewReason }}</p>
      <p v-if="selected.operation && rejectionEmailMessage(selected.operation)">{{ rejectionEmailMessage(selected.operation) }}</p>
      <details v-if="selected.history.length">
        <summary>{{ t('Application history', 'Historique de la candidature') }}</summary>
        <AdminRecordHistory :entries="selected.history.map(entry => ({
          id: entry.id, title: actionLabel(entry.action), at: entry.createdAt, actor: entry.actorReference,
          note: entry.action === 'SUBMIT' ? undefined : entry.reason,
        }))" />
      </details>
      <details>
        <summary>{{ t('Support details', 'Détails pour l’assistance') }}</summary>
        <p>
          {{ t('Application identifier', 'Identifiant de la candidature') }}
          <CopyableReference :reference="selected.id" :label="copyApplicationLabel" />
        </p>
      </details>
      <div class="partner-actions">
        <template v-if="selected.state === 'PENDING'">
          <button type="button" @click="showDecision('APPROVE')">{{ t('Approve application', 'Approuver la candidature') }}</button>
          <button type="button" class="secondary" @click="showDecision('DECLINE')">{{ t('Decline application', 'Refuser la candidature') }}</button>
          <button type="button" class="secondary" @click="returnToQueue(true)">{{ t('Review later', 'Examiner plus tard') }}</button>
        </template>
        <template v-else>
          <button v-if="selected.operation?.entityId" type="button" @click="manage(selected.operation)">{{ t(`Open ${label} settings`, `Ouvrir les paramètres du ${frenchLabel}`) }}</button>
          <button type="button" class="secondary" @click="returnToQueue()">{{ t('Back to applications', 'Retour aux candidatures') }}</button>
        </template>
      </div>
    </section>

    <form v-else-if="mode === 'APPLICATIONS' && selected && step === 'DECLINE'" @submit.prevent="reviewReject">
      <h3 ref="focusTarget" tabindex="-1">{{ t('Decline', 'Refuser') }} {{ selected.details.businessName || selected.details.displayName }}</h3>
      <p v-if="applicantEmail"><strong>{{ t('Email recipient', 'Destinataire de l’e-mail') }}</strong> {{ applicantEmail }}{{ t('. The rejection email uses the reason below.', '. Le motif ci-dessous sera inclus dans l’e-mail de refus.') }}</p>
      <p v-else>{{ t('Email unavailable. The reason is still recorded with the application.', 'Aucune adresse e-mail disponible. Le motif sera tout de même enregistré avec la candidature.') }}</p>
      <label>{{ t('Reason shown to the applicant', 'Motif communiqué à la personne candidate') }}<textarea v-model="reason" required :maxlength="declineReasonLimit" rows="3" /></label>
      <div class="partner-actions"><button type="submit" :aria-disabled="reviewChanged">{{ t('Review rejection', 'Vérifier le refus') }}</button><button type="button" class="secondary" @click="returnToQueue(true)">{{ t('Review later', 'Examiner plus tard') }}</button></div>
    </form>

    <form v-else @submit.prevent="review">
      <h3 ref="focusTarget" tabindex="-1">{{ reviewingApplication ? `${t('Approve', 'Approuver')} ${selected?.details.businessName || selected?.details.displayName}` : t('Contact and profile details', 'Coordonnées et profil') }}</h3>
      <fieldset :disabled="locked">
        <div class="action-field-grid">
          <label>{{ t('Person’s full name', 'Nom complet') }}<input v-model="draft.displayName" required maxlength="160" autocomplete="name" /></label>
          <label>{{ t('Email', 'E-mail') }}<input v-model="draft.email" type="email" maxlength="254" autocomplete="email" /></label>
          <label>{{ t('Phone with country code', 'Téléphone avec indicatif international') }}<input v-model="draft.phoneNumber" type="tel" maxlength="32" placeholder="+228…" autocomplete="tel" /></label>
          <label v-if="kind !== 'RIDER'">{{ kind === 'VENDOR' ? t('Shop name', 'Nom de la boutique') : t('Hub name', 'Nom du point relais') }}<input v-model="draft.businessName" required :maxlength="kind === 'HUB' ? 120 : 160" /></label>
          <label>{{ t('City', 'Ville') }}<input v-model="draft.city" required maxlength="128" /></label>
          <label>{{ t('Neighborhood', 'Quartier') }}<input v-model="draft.neighborhood" required maxlength="128" /></label>
          <label>{{ t('Address / directions', 'Adresse ou indications d’accès') }}<textarea v-model="draft.landmark" maxlength="500" rows="2" /></label>
          <template v-if="kind === 'RIDER'">
            <label>{{ t('Vehicle', 'Véhicule') }}<select v-model="draft.vehicleType" required><option value="" disabled>{{ t('Choose vehicle', 'Choisir un véhicule') }}</option><option v-for="vehicle in ['Moto', 'Bicycle', 'Car', 'Van']" :key="vehicle" :value="vehicle">{{ vehicleLabel(vehicle) }}</option></select></label>
            <label>{{ t('Recorded workforce', 'Statut professionnel') }}<select v-model="workforce"><option value="Freelancer">{{ t('Independent rider', 'Livreur indépendant') }}</option><option value="SequoSalaried">{{ t('SEQUO salaried · confirmed contract', 'Salarié SEQUO · contrat confirmé') }}</option></select></label>
          </template>
          <div v-if="kind === 'HUB'" class="partner-map-pin">
            <label>
              <span>{{ t('Map pin link', 'Lien du repère sur la carte') }}</span>
              <input v-model="mapPinLink" type="url" autocomplete="off" maxlength="2048" aria-describedby="partner-map-pin-help"
                :placeholder="savedPinUrl ? t('Paste a link to change the location', 'Collez un lien pour modifier l’emplacement') : 'https://www.openstreetmap.org/…'" />
            </label>
            <p id="partner-map-pin-help" class="subtle">
              <a href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer">{{ t('Open OpenStreetMap', 'Ouvrir OpenStreetMap') }}</a>
              {{ t(' and use Share → Include marker. Place the marker on the site and paste the full link.', ' et utilisez Partager → Inclure un marqueur. Placez le repère sur le site et collez le lien complet.') }}
            </p>
            <p v-if="draftPinUrl" role="status">
              {{ mapPinLink.trim() ? t('Map pin ready.', 'Repère prêt.') : t('Location already provided.', 'Emplacement déjà renseigné.') }}
              <a :href="draftPinUrl" target="_blank" rel="noopener noreferrer">{{ t('Check on map', 'Vérifier sur la carte') }}</a>
            </p>
          </div>
          <label>{{ reviewingApplication ? t('Reason for approval', 'Motif de l’approbation') : t('Reason for registration', 'Motif de l’inscription') }}<textarea v-model="reason" required maxlength="1000" rows="2" /></label>
        </div>
      </fieldset>
      <div class="partner-actions">
        <button type="submit" :disabled="locked" :aria-disabled="reviewChanged">{{ busy ? t('Checking…', 'Vérification…') : reviewingApplication ? t('Review approval', 'Vérifier l’approbation') : t(`Review new ${label}`, `Vérifier le nouveau ${frenchLabel}`) }}</button>
        <button v-if="reviewingApplication" type="button" class="secondary" :disabled="locked" @click="returnToQueue(true)">{{ t('Review later', 'Examiner plus tard') }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.partner-onboarding {
  width: min(660px, calc(100vw - 28px));
  max-width: none;
  max-height: calc(100dvh - 28px);
  margin: auto;
  padding: clamp(16px, 3.5vw, 28px);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  overscroll-behavior: contain;
}
.partner-onboarding::backdrop { background: #28282170; }
.partner-onboarding > .error-text { color: var(--red); }
.partner-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.partner-header h2 { margin: 0; }
.partner-close { flex: 0 0 auto; border: 1px solid var(--line); }
.partner-modes, .partner-actions { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; }
.partner-modes {
  align-items: stretch;
  gap: 16px;
  margin: 4px 0 18px;
  border-bottom: 1px solid var(--line);
}
.partner-modes button {
  justify-content: flex-start;
  padding: 8px 2px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  box-shadow: none;
}
.partner-modes button:hover:not(:disabled) { color: var(--ink); }
.partner-modes [aria-pressed='true'] { border-bottom-color: var(--green); color: var(--green-ink); font-weight: 700; }
.partner-count {
  min-width: 20px;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--green-ink);
  text-align: center;
  font-size: .75rem;
  font-weight: 700;
}
.partner-onboarding fieldset { border: 0; padding: 0; min-width: 0; }
.partner-onboarding form { display: grid; gap: 13px; }
.partner-map-pin { grid-column: 1 / -1; display: grid; gap: 6px; min-width: 0; }
.partner-map-pin a { text-underline-offset: 2px; }
.partner-map-pin p { font-size: .82rem; }
.partner-review { display: grid; gap: 9px; overflow-wrap: anywhere; }
.partner-review details > summary { cursor: pointer; }
.partner-result { display: grid; gap: 16px; overflow-wrap: anywhere; }
.partner-decision {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--mint-2);
}
.partner-decision.is-declined { background: var(--amber-soft); }
.partner-decision-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 8px;
  color: #355a41;
  background: #e3efe5;
}
.is-declined .partner-decision-icon { color: #863f36; background: #f5e1da; }
.partner-decision h3 { font-size: clamp(19px, 3vw, 24px); line-height: 1.2; letter-spacing: -.025em; }
.partner-applicant { margin-top: 4px; font-size: .94rem; font-weight: 650; }
.partner-business, .partner-sign-in { color: var(--muted); }
.partner-decision-facts, .partner-result-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: 10px 18px;
  margin: 0;
}
.partner-decision-facts {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding-inline: 1px;
}
.partner-decision-facts > div {
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 3px;
  padding: 2px 0 8px;
  border-color: var(--line);
}
.partner-decision-facts dt, .partner-support-detail > span:first-child { color: var(--muted); font-size: .78rem; }
.partner-decision-facts dd { color: var(--ink); font-size: .88rem; font-weight: 570; }
.partner-result-cards > section {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 8px;
}
.partner-result-cards h4 { display: flex; align-items: center; gap: 7px; margin-bottom: 4px; font-size: .83rem; }
.partner-result-cards p { color: var(--ink-soft); }
.partner-result-reason { white-space: pre-wrap; }
.partner-support { border-block: 1px solid var(--line); }
.partner-support summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 7px 3px;
  color: var(--muted);
  cursor: pointer;
  list-style: none;
}
.partner-support summary::-webkit-details-marker { display: none; }
.partner-support summary:hover { color: var(--ink); }
.partner-support-caret { margin-inline-start: auto; }
.partner-support[open] .partner-support-caret { transform: rotate(180deg); }
.partner-support-detail { display: grid; justify-items: start; gap: 2px; padding: 0 3px 8px 27px; }
.partner-result-actions { justify-content: flex-end; }
.partner-back-arrow { transform: rotate(180deg); }
.partner-queue { display: grid; gap: 12px; }
.partner-queue-tools { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
.partner-status-filters {
  justify-self: start;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  max-width: 100%;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-soft);
}
.partner-status-filters button {
  min-height: 32px;
  padding: 4px 11px;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font-size: .82rem;
}
.partner-status-filters button:hover { color: var(--ink); }
.partner-status-filters [aria-pressed='true'] {
  border-color: var(--line-strong);
  background: var(--surface);
  color: var(--green-ink);
  font-weight: 700;
}
.partner-queue-refresh { flex-shrink: 0; margin-inline-start: auto; }
.partner-queue-empty {
  padding: 24px 12px;
  border: 1px dashed var(--line-strong);
  border-radius: 8px;
  color: var(--muted);
  text-align: center;
}
.partner-application-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.partner-application-list li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.partner-application-list li:focus-within { border-color: var(--line-strong); }
.partner-application-icon {
  display: grid;
  place-items: center;
  align-self: start;
  width: 36px;
  height: 36px;
  border-radius: 7px;
  background: var(--surface-soft);
  color: var(--green-ink);
}
.partner-application-copy { min-width: 0; overflow-wrap: anywhere; }
.partner-application-copy h4 { font-size: .94rem; line-height: 1.3; }
.partner-application-copy :is(h4, p), .partner-application-meta > span:first-child:not(.partner-application-date) {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.partner-application-copy p, .partner-application-meta { color: var(--muted); font-size: .8rem; }
.partner-application-copy p { margin-top: 2px; }
.partner-application-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 12px; margin-top: 5px; }
.partner-application-date { display: flex; align-items: center; gap: 4px; }
.partner-application-action { max-width: 100%; }
@media (max-width: 550px) {
  .partner-status-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); justify-self: stretch; }
  .partner-status-filters button { min-width: 0; padding-inline: 4px; overflow-wrap: anywhere; }
  .partner-application-list li { grid-template-columns: auto minmax(0, 1fr); align-items: start; }
  .partner-application-action { grid-column: 2; justify-self: start; }
  .partner-result { gap: 12px; }
  .partner-result-actions > button { flex: 1 1 auto; }
}
</style>
