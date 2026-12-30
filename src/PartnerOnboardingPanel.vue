<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import AdminIcon from './AdminIcon.vue'
import AdminRecordHistory from './AdminRecordHistory.vue'
import CopyableReference from './CopyableReference.vue'
import PartnerApplicationChecks from './PartnerApplicationChecks.vue'
import RiderApplicationReview from './RiderApplicationReview.vue'
import { normalizeRiderVisitCode } from './riderInPersonReview'
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { formatAdminDateTime, t } from './adminLocale'
import {
  blankPartnerDraft, checkedPartnerApplication, draftFromDetails, partnerDetails, partnerRejectionEmailMessage as rejectionEmailMessage,
  parsePartnerMapPin, partnerDocumentsAwaitingApproval, partnerMapPinUrl, preparePartnerIntent, restorePartnerIntent, riderReviewMessageLimit, sendPartnerIntent, verifyPartnerOperation,
  type PartnerApplication, type PartnerIntent, type PartnerKind, type PartnerOperation, type PartnerPreview, type RiderReviewAttachment,
} from './partnerOnboarding'

const props = defineProps<{
  kind: PartnerKind; request: AdminControlRequest; actorId: string; pendingCount?: number
  downloadEvidence: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
}>()
const emit = defineEmits<{
  changed: [operation: PartnerOperation]
  manage: [operation: PartnerOperation, pane?: 'availability']
  reviewUpdated: [application: PartnerApplication]
}>()
const label = computed(() => ({ VENDOR: 'vendor', RIDER: 'rider', HUB: 'hub' }[props.kind]))
const frenchLabel = computed(() => ({ VENDOR: 'commerçant', RIDER: 'livreur', HUB: 'point relais' }[props.kind]))
const applicationTitles: Record<PartnerKind, readonly [string, string]> = {
  VENDOR: ['Merchant applications', 'Candidatures des commerçants'],
  RIDER: ['Rider applications', 'Candidatures des livreurs'],
  HUB: ['Relay point applications', 'Candidatures des points relais'],
}
const applicationTitle = computed(() => ({
  VENDOR: t('Merchant application', 'Candidature commerçant'),
  RIDER: t('Rider application', 'Candidature livreur'),
  HUB: t('Relay point application', 'Candidature point relais'),
}[props.kind]))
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
  VERIFY_IN_PERSON: ['Originals checked in person', 'Originaux vérifiés en personne'],
  REQUEST_DOCUMENT_REPLACEMENT: ['Document replacement requested', 'Remplacement de document demandé'],
}
const declineReasonLimit = 240
const copyApplicationLabel = computed(() => t('Copy application ID', 'Copier l’identifiant de la candidature'))
const dialog = ref<HTMLDialogElement | null>(null)
const dialogTitleId = useId()
const dialogOpen = ref(false)
const applicationOpenedByCaller = ref(false)
const riderApplicationReview = ref<InstanceType<typeof RiderApplicationReview>>()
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
const scannedVisit = ref<{ applicationId: string; updatedAt: string; code: string }>()
const selectedVisitCode = computed(() => {
  const scan = scannedVisit.value
  return scan && selected.value?.id === scan.applicationId && selected.value.updatedAt === scan.updatedAt
    ? scan.code : undefined
})
const applicationDetailStatus = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')
const applicationDetailLoaded = ref(false)
const reviewRequestUnconfirmed = ref(false)
const applicationDetailReady = computed(() => selected.value === null || applicationDetailStatus.value === 'ready')
const awaitingRiderResponse = computed(() => selected.value?.kind === 'RIDER' && selected.value.state === 'PENDING' &&
  selected.value.reviewRequests?.some(item => !item.respondedAt))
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
const approvedPinUrl = computed(() => {
  const operation = selected.value?.operation
  return selected.value?.kind === 'HUB' && operation?.action === 'APPROVE'
    ? partnerMapPinUrl(operation.details.latitude, operation.details.longitude) : null
})
const reason = ref('')
const decisionMessage = ref('')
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
const applicationSheet = computed(() =>
  (mode.value === 'APPLICATIONS' && step.value !== 'QUEUE') ||
  Boolean(pending.value?.applicationId || result.value?.applicationId),
)
const decisionUnavailable = computed(() => locked.value || !applicationDetailReady.value || reviewRequestUnconfirmed.value)
const awaitingPartnerDocuments = computed(() => partnerDocumentsAwaitingApproval(selected.value))
const approvalWaitingForApplicant = computed(() => awaitingRiderResponse.value || awaitingPartnerDocuments.value)
const applicantEmail = computed(() => selected.value?.details.email?.trim() || null)
const signedInRiderApplicant = computed(() => selected.value?.kind === 'RIDER' && selected.value.signedInRiderApplicant === true)
const reviewingApplication = computed(() => mode.value === 'APPLICATIONS' && selected.value !== null)
let generation = 0
let queueRequest = 0
let applicationDetailRequest = 0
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
  decisionMessage.value = ''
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

async function readApplicationDetail() {
  const application = selected.value
  if (!application || step.value !== 'DETAIL' || !dialogOpen.value ||
      busy.value || applicationDetailStatus.value === 'loading') return
  const current = generation
  const requestId = ++applicationDetailRequest
  const stillSelected = () => generation === current && requestId === applicationDetailRequest &&
    dialogOpen.value && step.value === 'DETAIL' && selected.value === application
  applicationDetailStatus.value = 'loading'
  try {
    const path = `/api/admin/web/partner-applications/${encodeURIComponent(application.id)}`
    const data = checkedPartnerApplication(await props.request<PartnerApplication>(path), application.id, props.kind)
    if (!stillSelected()) return
    selected.value = data
    if (applicationOpenedByCaller.value) state.value = data.state
    if (scannedVisit.value?.updatedAt !== data.updatedAt) scannedVisit.value = undefined
    applicationDetailStatus.value = 'ready'
    applicationDetailLoaded.value = true
    refreshFailed.value = false
  } catch (failure) {
    if (!stillSelected()) return
    applicationDetailStatus.value = 'failed'
    error.value = () => displayAdminError(failure, props.kind === 'RIDER'
      ? t('Could not confirm the Rider application. Refresh to try again.', 'Impossible de confirmer la candidature du livreur. Actualisez pour réessayer.')
      : t('Could not confirm the application. Refresh to try again.', 'Impossible de confirmer la candidature. Actualisez pour réessayer.'))
  }
}

function applyApplicationReviewAction(application: PartnerApplication, action: 'information' | 'in-person' | 'replacement') {
  if (!dialogOpen.value || selected.value?.kind !== application.kind || selected.value.id !== application.id) return
  selected.value = application
  scannedVisit.value = undefined
  queueNeedsRefresh = true
  emit('reviewUpdated', application)
  notice.value = () => action === 'in-person'
    ? t('Originals check recorded. Review the application to make a decision.', 'Vérification des originaux enregistrée. Examinez la candidature pour prendre une décision.')
    : action === 'replacement'
      ? t('Replacement request recorded.', 'Demande de remplacement enregistrée.')
      : t('Information request recorded.', 'Demande de complément enregistrée.')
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
  if (step.value === 'DETAIL' && !locked.value) {
    await readApplicationDetail()
    return
  }
  const current = generation
  const stillSelected = () => current === generation && dialog.value?.open && selected.value === application
  try {
    const updated = checkedPartnerApplication(await props.request<PartnerApplication>(
      `/api/admin/web/partner-applications/${encodeURIComponent(application.id)}`), application.id, props.kind)
    if (!stillSelected() || pending.value) return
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
  scannedVisit.value = undefined
  applicationDetailStatus.value = 'idle'
  applicationDetailLoaded.value = false
  reviewRequestUnconfirmed.value = false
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
  applicationOpenedByCaller.value = false
  if (!pending.value) {
    reviewed.value = null
    chooseMode('DIRECT')
  }
  dialog.value.showModal()
  dialogOpen.value = true
  void focusView()
}
function openApplication(application: PartnerApplication, visitCode?: string) {
  if (!dialog.value || dialog.value.open || application.kind !== props.kind || !application.id) return
  if (pending.value) {
    open()
    applicationOpenedByCaller.value = true
    return
  }
  applicationOpenedByCaller.value = true
  reviewed.value = null
  mode.value = 'APPLICATIONS'
  state.value = application.state
  rows.value = []
  queueNeedsRefresh = true
  dialog.value.showModal()
  dialogOpen.value = true
  reviewApplication(application, visitCode)
}
function close() {
  if (busy.value) return
  dialog.value?.close()
  dialogOpen.value = false
  scannedVisit.value = undefined
}
function reviewApplication(application: PartnerApplication, visitCode?: string) {
  if (locked.value) return
  selected.value = application
  const code = application.kind === 'RIDER' ? normalizeRiderVisitCode(visitCode) : undefined
  scannedVisit.value = code ? { applicationId: application.id, updatedAt: application.updatedAt, code } : undefined
  step.value = 'DETAIL'
  result.value = null
  notice.value = null
  error.value = null
  refreshFailed.value = false
  reviewChanged.value = false
  applicationDetailStatus.value = 'idle'
  applicationDetailLoaded.value = false
  reviewRequestUnconfirmed.value = false
  clearDraft()
  void refreshApplicationDetail()
  void focusView()
}
async function refreshApplicationDetail() {
  error.value = null
  await readApplicationDetail()
}
function showDecision(next: 'APPROVE' | 'DECLINE') {
  if (decisionUnavailable.value || selected.value?.state !== 'PENDING' ||
      (next === 'APPROVE' && approvalWaitingForApplicant.value)) return
  error.value = null
  reason.value = ''
  decisionMessage.value = ''
  if (next === 'APPROVE') Object.assign(draft, draftFromDetails(selected.value.details))
  step.value = next
  void focusView()
}
function returnToQueue(later = false) {
  if (locked.value) return
  if (applicationOpenedByCaller.value) {
    close()
    return
  }
  selected.value = null
  scannedVisit.value = undefined
  applicationDetailStatus.value = 'idle'
  applicationDetailLoaded.value = false
  reviewRequestUnconfirmed.value = false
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
  if (locked.value || reviewChanged.value || (reviewingApplication.value && (!applicationDetailReady.value || approvalWaitingForApplicant.value))) return
  error.value = null
  notice.value = null
  const current = generation
  busy.value = true
  try {
    const application = selected.value
    const details = partnerDetails(props.kind, draft, mapPinLink.value, application)
    if (!reason.value.trim()) throw new AdminDisplayError('Add the reason for this registration or approval.', 'Indiquez le motif de cette inscription ou approbation.')
    const data = await props.request<PartnerPreview>('/api/admin/web/onboarding/preview', true, 'POST', {
      kind: props.kind,
      details,
      applicationId: signedInRiderApplicant.value ? application?.id : undefined,
    })
    if (current !== generation) return
    preview.value = data
    reviewed.value = preparePartnerIntent(props.actorId, props.kind, data, reason.value, crypto.randomUUID(), workforce.value, application)
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = () => displayAdminError(failure,
      t('Could not review these details. Check them and try again.', 'Impossible de vérifier ces informations. Contrôlez-les et réessayez.'))
  } finally {
    if (current === generation) busy.value = false
  }
}
function reviewReject() {
  if (locked.value || reviewChanged.value || !applicationDetailReady.value || selected.value?.state !== 'PENDING') return
  const cleanReason = reason.value.trim()
  const applicantMessage = decisionMessage.value.trim()
  if (!cleanReason || cleanReason.length > declineReasonLimit) {
    error.value = () => t(`Enter a reason of up to ${declineReasonLimit} characters.`, `Indiquez un motif en ${declineReasonLimit} caractères maximum.`)
    return
  }
  if (applicantMessage.length > riderReviewMessageLimit) return
  error.value = null
  reviewed.value = {
    actorId: props.actorId,
    kind: props.kind,
    action: 'REJECT',
    applicationId: selected.value.id,
    body: {
      reason: cleanReason,
      ...(signedInRiderApplicant.value && applicantMessage ? { decisionMessage: applicantMessage } : {}),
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
function continueAfterResult() {
  if (applicationOpenedByCaller.value && result.value?.applicationId) close()
  else chooseMode(mode.value)
}
function applyResult(operation: PartnerOperation, recovered = false) {
  result.value = operation
  sessionStorage.removeItem(storageKey.value)
  pending.value = null
  selected.value = null
  scannedVisit.value = undefined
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
      const refreshed = checkedPartnerApplication(await props.request<PartnerApplication>(
        `/api/admin/web/partner-applications/${encodeURIComponent(application.id)}`), application.id, props.kind)
      if (current !== generation) return
      if (refreshed.state !== 'PENDING') throw new AdminDisplayError('Review the latest application decision before continuing.', 'Consultez la dernière décision avant de poursuivre.')
      selected.value = refreshed
      applicationDetailStatus.value = 'ready'
      applicationDetailLoaded.value = true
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
    decisionMessage.value = intent.body.decisionMessage ?? ''
    workforce.value = intent.body.workforceType || 'Freelancer'
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = () => message(failure)
  } finally {
    if (current === generation) busy.value = false
  }
}
function manage(operation: PartnerOperation, pane?: 'availability') {
  close()
  emit('manage', operation, pane)
}

watch(() => [props.actorId, props.kind], () => {
  generation++
  queueRequest++
  dialog.value?.close()
  dialogOpen.value = false
  applicationOpenedByCaller.value = false
  applicationDetailStatus.value = 'idle'
  applicationDetailLoaded.value = false
  reviewRequestUnconfirmed.value = false
  mode.value = 'DIRECT'
  step.value = 'QUEUE'
  state.value = 'PENDING'
  rows.value = []
  queuePendingCount.value = undefined
  selected.value = null
  scannedVisit.value = undefined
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
defineExpose({ open, openApplication, busy, refreshVisibleApplications })
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog partner-onboarding" :class="{ 'partner-application-sheet': applicationSheet }"
    :aria-labelledby="dialogTitleId" @cancel.prevent="close" @keydown.stop>
    <header class="partner-header">
      <button v-if="applicationSheet && !pending" type="button" class="icon-button partner-sheet-back"
        :aria-label="t('Back to applications', 'Retour aux candidatures')" :disabled="busy"
        @click="result ? continueAfterResult() : deferReview()">
        <AdminIcon name="arrow_forward" :size="18" class="partner-back-arrow" />
      </button>
      <h2 :id="dialogTitleId">
        {{ applicationSheet ? applicationTitle
          : mode === 'APPLICATIONS' ? t(...applicationTitles[kind]) : t(`Add a ${label}`, `Ajouter un ${frenchLabel}`) }}
      </h2>
      <button type="button" class="icon-button partner-close" :aria-label="t('Close', 'Fermer')" :title="t('Close', 'Fermer')" :disabled="busy" @click="close">
        <AdminIcon name="close" :size="19" />
      </button>
    </header>
    <nav v-if="!applicationSheet" class="partner-modes" :aria-label="t('Onboarding view', 'Inscription des partenaires')">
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
        <button v-if="kind === 'RIDER' && result.entityId" type="button" class="secondary" @click="manage(result, 'availability')">
          {{ t('Dispatch availability', 'Disponibilité pour les affectations') }}
        </button>
        <button type="button" :class="{ secondary: result.entityId }" @click="continueAfterResult">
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
        <template v-if="signedInRiderApplicant">
          <p><strong>{{ t('Internal review reason', 'Motif interne') }}</strong> {{ reviewed.body.reason }}</p>
          <p v-if="reviewed.body.decisionMessage"><strong>{{ t('Message in Sequo Rider', 'Message dans Sequo Rider') }}</strong> {{ reviewed.body.decisionMessage }}</p>
        </template>
        <template v-else>
          <p v-if="applicantEmail"><strong>{{ t('Email recipient', 'Destinataire de l’e-mail') }}</strong> {{ applicantEmail }}</p>
          <p v-else>{{ t('Email unavailable. The application can still be rejected.', 'Aucune adresse e-mail disponible. La candidature peut tout de même être refusée.') }}</p>
          <p><strong>{{ t('Applicant-facing reason', 'Motif communiqué à la personne candidate') }}</strong> {{ reviewed.body.reason }}</p>
        </template>
      </template>
      <template v-else>
        <p v-if="preview?.existingAccount"><strong>{{ t('Existing account matched', 'Compte existant trouvé') }}</strong> {{ preview.existingAccount.displayName || preview.existingAccount.email || preview.existingAccount.phoneNumber }} · {{ preview.existingAccount.publicReference }}{{ t('. Its identity details are retained.', '. Ses informations d’identité sont conservées.') }}</p>
        <p v-else>{{ t('A new account will be created with the reviewed contact details.', 'Un nouveau compte sera créé à partir des coordonnées examinées.') }}</p>
        <dl v-if="reviewed.body.details" class="operational-facts">
          <div><dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ reviewed.body.details.displayName }}</dd></div>
          <div v-if="reviewed.body.details.businessName"><dt>{{ t('Business name', 'Nom commercial') }}</dt><dd>{{ reviewed.body.details.businessName }}</dd></div>
          <div v-if="reviewed.body.details.email"><dt>{{ t('Email', 'E-mail') }}</dt><dd>{{ reviewed.body.details.email }}</dd></div>
          <div v-if="reviewed.body.details.phoneNumber"><dt>{{ t('Phone', 'Téléphone') }}</dt><dd>{{ reviewed.body.details.phoneNumber }}</dd></div>
          <div v-if="signedInRiderApplicant"><dt>{{ t('Service area', 'Zone de service') }}</dt><dd>Lomé</dd></div>
          <div v-else><dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ [reviewed.body.details.neighborhood, reviewed.body.details.city].filter(Boolean).join(', ') }}</dd></div>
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
      <div class="partner-applicant-card">
        <header class="partner-applicant-heading">
          <span class="partner-applicant-icon"><AdminIcon :name="kind === 'RIDER' ? 'person' : queueIcon" :size="22" /></span>
          <h3 ref="focusTarget" tabindex="-1">{{ selected.details.businessName || selected.details.displayName }}</h3>
          <span class="status-pill" :class="{ warning: selected.state === 'PENDING', positive: selected.state === 'APPROVED', negative: selected.state === 'REJECTED' }">
            {{ selected.state === 'PENDING' ? t('Pending review', 'En attente d’examen') : states[selected.state] }}
          </span>
        </header>
        <dl class="operational-facts">
          <div v-if="selected.details.businessName"><dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ selected.details.displayName }}</dd></div>
          <div v-if="applicantEmail"><dt>{{ t('Email', 'E-mail') }}</dt><dd>{{ applicantEmail }}</dd></div>
          <div v-if="selected.details.phoneNumber"><dt>{{ t('Phone', 'Téléphone') }}</dt><dd>{{ selected.details.phoneNumber }}</dd></div>
          <div v-if="signedInRiderApplicant"><dt>{{ t('Service area', 'Zone de service') }}</dt><dd>Lomé</dd></div>
          <template v-else>
            <div v-if="selected.details.city || selected.details.neighborhood">
              <dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ [selected.details.neighborhood, selected.details.city].filter(Boolean).join(', ') }}</dd>
            </div>
            <div v-if="selected.details.landmark"><dt>{{ t('Directions', 'Indications d’accès') }}</dt><dd>{{ selected.details.landmark }}</dd></div>
          </template>
          <div v-if="selected.details.vehicleType"><dt>{{ t('Vehicle', 'Véhicule') }}</dt><dd>{{ vehicleLabel(selected.details.vehicleType) }}</dd></div>
          <div><dt>{{ t('Submitted', 'Date de candidature') }}</dt><dd><time :datetime="selected.submittedAt">{{ formatAdminDateTime(selected.submittedAt) }}</time></dd></div>
        </dl>
      </div>
      <p v-if="selected.reviewReason"><strong>{{ t('Review reason', 'Motif de la décision') }}</strong> {{ selected.reviewReason }}</p>
      <p v-if="kind === 'RIDER' && selected.decisionMessage"><strong>{{ t('Message in Sequo Rider', 'Message dans Sequo Rider') }}</strong> {{ selected.decisionMessage }}</p>
      <button type="button" class="secondary partner-applicant-refresh" :disabled="locked || applicationDetailStatus === 'loading'"
        @click="refreshApplicationDetail">
        <AdminIcon name="refresh" :size="15" />
        {{ t('Refresh application', 'Actualiser la candidature') }}
      </button>
      <p v-if="applicationDetailStatus === 'loading' && !applicationDetailLoaded" role="status" class="subtle">
        {{ t('Loading application details…', 'Chargement du dossier de candidature…') }}
      </p>
      <PartnerApplicationChecks v-if="dialogOpen && kind !== 'RIDER' && applicationDetailLoaded" :key="selected.id" :application="selected"
        :download="downloadEvidence" :request="request" :disabled="locked || !applicationDetailReady"
        :refreshing="applicationDetailStatus === 'loading'" :map-pin-url="applicationPinUrl" :approved-pin-url="approvedPinUrl"
        @working="busy = $event" @unconfirmed="reviewRequestUnconfirmed = $event"
        @saved="applyApplicationReviewAction($event, 'replacement')" @refresh="refreshApplicationDetail" />
      <p v-if="awaitingPartnerDocuments && applicationDetailLoaded" class="subtle">
        {{ t('Approval is available once the required documents are received.',
          'L’approbation est possible une fois les documents requis reçus.') }}
      </p>
      <template v-if="kind === 'RIDER'">
        <div v-if="dialogOpen && applicationDetailLoaded && selected.reviewRequests !== undefined &&
          (signedInRiderApplicant || selected.canRequestInformation || selected.reviewRequests.length)" class="rider-application-evidence">
          <RiderApplicationReview :key="selected.id" ref="riderApplicationReview" compact
            :application="selected" :request="request" :download="downloadEvidence" :visit-code="selectedVisitCode"
            :disabled="locked || !applicationDetailReady" :refreshing="applicationDetailStatus === 'loading'"
            @working="busy = $event" @unconfirmed="reviewRequestUnconfirmed = $event"
            @saved="applyApplicationReviewAction($event, 'information')" @verified="applyApplicationReviewAction($event, 'in-person')"
            @refresh="refreshApplicationDetail" />
        </div>
        <p v-if="awaitingRiderResponse" class="subtle">
          {{ selected.verification?.method === 'IN_PERSON' && !selected.verification.visit?.verifiedAt
            ? t('Record the in-person check before approving this application.', 'Enregistrez la vérification en personne avant d’approuver cette candidature.')
            : t('Approval is available after the applicant responds.', 'L’approbation est possible après la réponse de la personne candidate.') }}
        </p>
      </template>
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
      <footer class="partner-actions" :class="{ 'partner-sheet-decisions': selected.state === 'PENDING' }">
        <template v-if="selected.state === 'PENDING'">
          <button v-if="kind === 'RIDER' && selected.canRequestInformation" type="button" class="secondary" :disabled="decisionUnavailable"
            @click="riderApplicationReview?.openInformationRequest()">
            <AdminIcon name="negotiations" :size="16" />{{ t('Request more information', 'Demander un complément') }}
          </button>
          <button type="button" class="secondary partner-sheet-decline" :disabled="decisionUnavailable" @click="showDecision('DECLINE')">
            {{ t('Decline application', 'Refuser la candidature') }}
          </button>
          <button type="button" class="partner-sheet-approve" :disabled="decisionUnavailable || approvalWaitingForApplicant" @click="showDecision('APPROVE')">
            <AdminIcon name="check" :size="17" />{{ t('Approve application', 'Approuver la candidature') }}
          </button>
        </template>
        <template v-else>
          <button v-if="selected.operation?.entityId" type="button" :disabled="!applicationDetailReady" @click="manage(selected.operation)">{{ t(`Open ${label} settings`, `Ouvrir les paramètres du ${frenchLabel}`) }}</button>
          <button v-if="kind === 'RIDER' && selected.state === 'APPROVED' && selected.operation?.entityId" type="button" class="secondary"
            :disabled="!applicationDetailReady" @click="manage(selected.operation, 'availability')">
            {{ t('Dispatch availability', 'Disponibilité pour les affectations') }}
          </button>
          <button type="button" class="secondary" @click="returnToQueue()">{{ t('Back to applications', 'Retour aux candidatures') }}</button>
        </template>
      </footer>
    </section>

    <form v-else-if="mode === 'APPLICATIONS' && selected && step === 'DECLINE'" @submit.prevent="reviewReject">
      <h3 ref="focusTarget" tabindex="-1">{{ t('Decline', 'Refuser') }} {{ selected.details.businessName || selected.details.displayName }}</h3>
      <template v-if="signedInRiderApplicant">
        <div class="action-field-grid">
          <label>{{ t('Internal review reason', 'Motif interne') }}<textarea v-model="reason" required :maxlength="declineReasonLimit" rows="3" /></label>
          <label>{{ t('Message in Sequo Rider (optional)', 'Message dans Sequo Rider (facultatif)') }}<textarea v-model="decisionMessage" :maxlength="riderReviewMessageLimit" rows="3" /></label>
        </div>
      </template>
      <template v-else>
        <p v-if="applicantEmail"><strong>{{ t('Email recipient', 'Destinataire de l’e-mail') }}</strong> {{ applicantEmail }}{{ t('. The rejection email uses the reason below.', '. Le motif ci-dessous sera inclus dans l’e-mail de refus.') }}</p>
        <p v-else>{{ t('Email unavailable. The reason is still recorded with the application.', 'Aucune adresse e-mail disponible. Le motif sera tout de même enregistré avec la candidature.') }}</p>
        <label>{{ t('Reason shown to the applicant', 'Motif communiqué à la personne candidate') }}<textarea v-model="reason" required :maxlength="declineReasonLimit" rows="3" /></label>
      </template>
      <div class="partner-actions"><button type="submit" :aria-disabled="reviewChanged">{{ t('Review rejection', 'Vérifier le refus') }}</button><button type="button" class="secondary" @click="returnToQueue(true)">{{ t('Review later', 'Examiner plus tard') }}</button></div>
    </form>

    <form v-else @submit.prevent="review">
      <h3 ref="focusTarget" tabindex="-1">
        {{ reviewingApplication ? `${t('Approve', 'Approuver')} ${selected?.details.businessName || selected?.details.displayName}` : t('Contact and profile details', 'Coordonnées et profil') }}
      </h3>

      <fieldset :disabled="locked">
        <div class="action-field-grid">
          <label>
            {{ t('Person’s full name', 'Nom complet') }}
            <input
              v-model="draft.displayName"
              required
              maxlength="160"
              autocomplete="name"
              :readonly="reviewingApplication"
            />
          </label>

          <label>
            {{ t('Email', 'E-mail') }}
            <input
              v-model="draft.email"
              type="email"
              maxlength="254"
              autocomplete="email"
              :readonly="reviewingApplication"
            />
          </label>

          <label>
            {{ t('Phone with country code', 'Téléphone avec indicatif international') }}
            <input
              v-model="draft.phoneNumber"
              type="tel"
              maxlength="32"
              placeholder="+228…"
              autocomplete="tel"
              :readonly="reviewingApplication"
            />
          </label>

          <label v-if="kind !== 'RIDER'">
            {{ kind === 'VENDOR' ? t('Shop name', 'Nom de la boutique') : t('Hub name', 'Nom du point relais') }}
            <input
              v-model="draft.businessName"
              required
              :maxlength="kind === 'HUB' ? 120 : 160"
              :readonly="reviewingApplication"
            />
          </label>

          <dl v-if="signedInRiderApplicant" class="operational-facts partner-service-area">
            <div><dt>{{ t('Service area', 'Zone de service') }}</dt><dd>Lomé</dd></div>
          </dl>
          <template v-else>
            <label>
              {{ t('City', 'Ville') }}
              <input
                v-model="draft.city"
                required
                maxlength="128"
                :readonly="reviewingApplication"
              />
            </label>

            <label>
              {{ t('Neighborhood', 'Quartier') }}
              <input
                v-model="draft.neighborhood"
                required
                maxlength="128"
                :readonly="reviewingApplication"
              />
            </label>

            <label>
              {{ t('Address / directions', 'Adresse ou indications d’accès') }}
              <textarea
                v-model="draft.landmark"
                maxlength="500"
                rows="2"
                :readonly="reviewingApplication"
              ></textarea>
            </label>
          </template>

          <template v-if="kind === 'RIDER'">
            <label>
              {{ t('Vehicle', 'Véhicule') }}
              <select v-model="draft.vehicleType" required>
                <option value="" disabled>{{ t('Choose vehicle', 'Choisir un véhicule') }}</option>
                <option v-for="vehicle in ['Moto', 'Bicycle', 'Car', 'Van']" :key="vehicle" :value="vehicle">
                  {{ vehicleLabel(vehicle) }}
                </option>
              </select>
            </label>

            <label>
              {{ t('Recorded workforce', 'Statut professionnel') }}
              <select v-model="workforce">
                <option value="Freelancer">{{ t('Independent rider', 'Livreur indépendant') }}</option>
                <option value="SequoSalaried">{{ t('SEQUO salaried · confirmed contract', 'Salarié SEQUO · contrat confirmé') }}</option>
              </select>
            </label>
          </template>

          <div v-if="kind === 'HUB'" class="partner-map-pin">
            <label>
              <span>{{ t('Map pin link', 'Lien du repère sur la carte') }}</span>
              <input
                v-model="mapPinLink"
                type="url"
                autocomplete="off"
                maxlength="2048"
                aria-describedby="partner-map-pin-help"
                :placeholder="savedPinUrl ? t('Paste a link to change the location', 'Collez un lien pour modifier l’emplacement') : 'https://www.openstreetmap.org/…'"
              />
            </label>
            <p id="partner-map-pin-help" class="subtle">
              <a href="https://www.openstreetmap.org/" target="_blank" rel="noopener noreferrer">
                {{ t('Open OpenStreetMap', 'Ouvrir OpenStreetMap') }}
              </a>
              {{ t(' and use Share → Include marker. Place the marker on the site and paste the full link.', ' et utilisez Partager → Inclure un marqueur. Placez le repère sur le site et collez le lien complet.') }}
            </p>
            <p v-if="draftPinUrl" role="status">
              {{ mapPinLink.trim() ? t('Map pin ready.', 'Repère prêt.') : t('Location already provided.', 'Emplacement déjà renseigné.') }}
              <a :href="draftPinUrl" target="_blank" rel="noopener noreferrer">
                {{ t('Check on map', 'Vérifier sur la carte') }}
              </a>
            </p>
          </div>

          <label>
            {{ reviewingApplication ? t('Reason for approval', 'Motif de l’approbation') : t('Reason for registration', 'Motif de l’inscription') }}
            <textarea
              v-model="reason"
              required
              maxlength="1000"
              rows="2"
            ></textarea>
          </label>
        </div>
      </fieldset>

      <div class="partner-actions">
        <button type="submit" :disabled="locked" :aria-disabled="reviewChanged">
          {{ busy ? t('Checking…', 'Vérification…') : reviewingApplication ? t('Review approval', 'Vérifier l’approbation') : t(`Review new ${label}`, `Vérifier le nouveau ${frenchLabel}`) }}
        </button>
        <button
          v-if="reviewingApplication"
          type="button"
          class="secondary"
          :disabled="locked"
          @click="returnToQueue(true)"
        >
          {{ t('Review later', 'Examiner plus tard') }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
/* Dialog container */
dialog.partner-onboarding {
  width: min(720px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: 1px solid #e8e6e1;
  border-radius: 20px;
  background: #f8f7f4;
  color: #1a1c1a;
  box-shadow: 0 20px 50px rgba(26, 28, 26, 0.16);
  overflow-y: auto;
}

dialog.partner-onboarding::backdrop {
  background: rgba(26, 28, 26, 0.45);
  backdrop-filter: blur(2px);
}

/* Header & mode switcher */
.partner-header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  background: #f8f7f4;
  border-bottom: 1px solid #e8e6e1;
}

.partner-header h2 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: #1a1c1a;
}

.partner-modes {
  display: flex;
  gap: 8px;
  padding: 12px 20px 0;
}

.partner-modes button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border: 1px solid #e8e6e1;
  border-radius: 999px;
  background: #ffffff;
  color: #6b706c;
  font-weight: 600;
  cursor: pointer;
}

.partner-modes button[aria-pressed='true'] {
  background: #e3f3e8;
  border-color: #214e3a;
  color: #214e3a;
}

.partner-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: #214e3a;
  color: #ffffff;
  font-size: 0.75rem;
}

/* Form wrapper & card */
.partner-onboarding form,
.partner-onboarding .partner-review,
.partner-onboarding .partner-result,
.partner-onboarding .partner-queue {
  padding: 16px 20px 20px;
}

.partner-onboarding fieldset {
  margin: 0;
  padding: 16px;
  border: 1px solid #e8e6e1;
  border-radius: 16px;
  background: #ffffff;
}

.partner-onboarding fieldset:disabled {
  opacity: 0.85;
}

/* Field grid */
.action-field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 14px;
}

.action-field-grid > label,
.action-field-grid > .partner-map-pin {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.875rem;
  font-weight: 600;
  color: #1a1c1a;
}

.action-field-grid > .partner-service-area {
  grid-column: 1 / -1;
}

/* Keep City & Neighborhood side-by-side when paired */
.action-field-grid > label:has(input[maxlength='128']) {
  grid-column: span 1;
}

.action-field-grid input,
.action-field-grid select,
.action-field-grid textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid #d6d3cb;
  border-radius: 12px;
  background: #ffffff;
  color: #1a1c1a;
  font: inherit;
  font-weight: 400;
}

.action-field-grid input:focus,
.action-field-grid select:focus,
.action-field-grid textarea:focus {
  outline: none;
  border-color: #214e3a;
  box-shadow: 0 0 0 3px rgba(33, 78, 58, 0.12);
}

/* Read-only / database-backed fields */
.action-field-grid input:read-only,
.action-field-grid textarea:read-only,
.action-field-grid input:disabled,
.action-field-grid select:disabled,
.action-field-grid textarea:disabled {
  background: #f8f7f4;
  color: #6b706c;
  border-color: #e8e6e1;
  cursor: default;
}

/* Map pin helper */
.partner-map-pin .subtle {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 400;
  color: #6b706c;
}

.partner-map-pin a {
  color: #214e3a;
  font-weight: 600;
}

/* Actions */
.partner-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

.partner-actions button {
  padding: 10px 16px;
  border: 1px solid #214e3a;
  border-radius: 12px;
  background: #214e3a;
  color: #ffffff;
  font-weight: 600;
  cursor: pointer;
}

.partner-actions button.secondary {
  background: #ffffff;
  color: #214e3a;
  border-color: #d6d3cb;
}

.partner-actions button:disabled,
.partner-actions button[aria-disabled='true'] {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Feedback messages */
.partner-onboarding .error-text,
.partner-onboarding .notice-text,
.partner-onboarding .subtle {
  margin: 10px 20px 0;
}

dialog.partner-application-sheet {
  position: fixed;
  inset-block: 0;
  inset-inline: auto 0;
  width: min(100%, 520px);
  max-width: none;
  height: 100dvh;
  max-height: 100dvh;
  margin: 0;
  border: 0;
  border-inline-start: 1px solid var(--line);
  border-radius: 0;
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow);
  overscroll-behavior: contain;
  scroll-padding-block: 72px 118px;
}

dialog.partner-application-sheet[open] {
  display: flex;
  flex-direction: column;
}

dialog.partner-application-sheet::backdrop {
  background: color-mix(in srgb, var(--ink) 24%, transparent);
  backdrop-filter: none;
}

.partner-application-sheet .partner-header {
  justify-content: flex-start;
  flex: none;
  gap: 8px;
  padding: 10px 16px;
  background: var(--surface);
  border-color: var(--line);
}

.partner-application-sheet .partner-header h2 {
  flex: 1;
  font-size: 15px;
  color: var(--ink);
}

.partner-sheet-back .admin-icon { transform: rotate(180deg); }

.partner-application-sheet > :is(.partner-review, .partner-result, form) {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 12px;
  min-inline-size: 0;
  padding: 16px 16px 0;
}

.partner-application-sheet > :is(.partner-review, .partner-result, form) > h3 {
  margin: 0;
  font-size: 17px;
}

.partner-applicant-card {
  display: grid;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface) 72%, var(--surface-soft));
  box-shadow: var(--dispatch-card-shadow);
}

.partner-applicant-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.partner-applicant-icon {
  display: grid;
  place-items: center;
  flex: 0 0 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--mint);
  color: var(--green-ink);
}

.partner-applicant-heading h3 {
  flex: 1;
  min-inline-size: min(100%, 124px);
  margin: 0;
  font-size: 18px;
  overflow-wrap: anywhere;
}

.partner-applicant-card .operational-facts {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
  padding-block-start: 10px;
  border: 0;
  border-block-start: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
}

.partner-applicant-card .operational-facts > div {
  padding: 0;
  background: transparent;
}

.partner-applicant-card .operational-facts > div:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}

.partner-application-sheet .partner-applicant-refresh {
  align-self: flex-start;
  min-height: 31px;
  padding: 4px 8px;
  font-size: 12px;
}

.rider-application-evidence { display: grid; gap: 10px; }
.partner-application-sheet .partner-review :deep(.subtle) { margin: 0; }

.partner-application-sheet > :is(.partner-review, .partner-result, form) > .partner-actions {
  position: sticky;
  inset-block-end: 0;
  z-index: 1;
  gap: 8px;
  margin: auto -16px 0;
  padding: 10px 16px max(10px, env(safe-area-inset-bottom));
  border-block-start: 1px solid var(--line);
  background: var(--surface);
}

.partner-application-sheet .partner-sheet-decisions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.partner-application-sheet .partner-actions button {
  min-height: 36px;
  padding: 7px 10px;
  border-color: var(--green-dark);
  border-radius: 7px;
  background: var(--green-dark);
  font-size: 13px;
  white-space: normal;
}

.partner-application-sheet .partner-actions button.secondary {
  color: var(--ink-soft);
  border-color: var(--line-strong);
  background: var(--surface);
}

.partner-application-sheet .partner-actions button.secondary:hover { background: var(--surface-soft); }
.partner-application-sheet .partner-actions button.partner-sheet-decline {
  color: var(--red);
  border-color: color-mix(in srgb, var(--red) 24%, var(--line));
  background: color-mix(in srgb, var(--red) 5%, var(--surface));
}

.partner-application-sheet .partner-actions button.partner-sheet-decline:hover {
  background: color-mix(in srgb, var(--red) 9%, var(--surface));
}
.partner-sheet-decline:first-child, .partner-sheet-approve { grid-column: 1 / -1; }

@media (max-width: 600px) {
  .action-field-grid {
    grid-template-columns: 1fr;
  }

  .action-field-grid > label:has(input[maxlength='128']) {
    grid-column: 1 / -1;
  }
}
</style>
