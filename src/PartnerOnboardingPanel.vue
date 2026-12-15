<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import AdminRecordHistory from './AdminRecordHistory.vue'
import CopyableReference from './CopyableReference.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { formatAdminDateTime, t } from './adminLocale'
import {
  blankPartnerDraft, draftFromDetails, partnerDetails, partnerRejectionEmailMessage as rejectionEmailMessage,
  preparePartnerIntent, restorePartnerIntent, sendPartnerIntent, verifyPartnerOperation,
  type PartnerApplication, type PartnerIntent, type PartnerKind, type PartnerOperation, type PartnerPreview,
} from './partnerOnboarding'

const props = defineProps<{ kind: PartnerKind; request: AdminControlRequest; actorId: string; pendingCount?: number }>()
const emit = defineEmits<{ changed: [operation: PartnerOperation]; manage: [operation: PartnerOperation] }>()
const label = computed(() => ({ VENDOR: 'vendor', RIDER: 'rider', HUB: 'hub' }[props.kind]))
const frenchLabel = computed(() => ({ VENDOR: 'commerçant', RIDER: 'livreur', HUB: 'point relais' }[props.kind]))
const modes = ['DIRECT', 'APPLICATIONS'] as const
const states = computed(() => ({ PENDING: t('Pending', 'En attente'), APPROVED: t('Approved', 'Approuvée'), REJECTED: t('Declined', 'Refusée') }))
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
const reason = ref('')
const workforce = ref('Freelancer')
const preview = ref<PartnerPreview | null>(null)
const reviewed = ref<PartnerIntent | null>(null)
const pending = ref<PartnerIntent | null>(null)
const result = ref<PartnerOperation | null>(null)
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
function actionLabel(action: string) {
  return Object.hasOwn(actionLabels, action) ? t(...actionLabels[action]!) : t('Action unavailable', 'Action indisponible')
}
function clearDraft() {
  Object.assign(draft, blankPartnerDraft())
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
      if (quiet) refreshFailed.value = true
      else {
        rows.value = []
        error.value = () => message(failure)
      }
    }
  } finally {
    if (current === generation && requestId === queueRequest) loading.value = false
  }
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
    state.value = 'PENDING'
    void loadQueue()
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
    const details = partnerDetails(props.kind, draft)
    if (!reason.value.trim()) throw new AdminDisplayError('Add the reason for this registration or approval.', 'Indiquez le motif de cette inscription ou approbation.')
    const data = await props.request<PartnerPreview>('/api/admin/web/onboarding/preview', true, 'POST', { kind: props.kind, details })
    if (current !== generation) return
    preview.value = data
    reviewed.value = preparePartnerIntent(props.actorId, props.kind, data, reason.value, crypto.randomUUID(), workforce.value, selected.value)
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = () => message(failure)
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
  notice.value = () => recovered ? t('Action confirmed in the history.', 'Action confirmée dans l’historique.') : operation.action === 'REJECT'
    ? t('Application rejected. The review was recorded.', 'Candidature refusée. La décision a été enregistrée.')
    : t('Registration recorded. The person can sign in through their own app to obtain the approved access.', 'Inscription enregistrée. La personne peut se connecter à son application pour accéder aux fonctions approuvées.')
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
      <h2 id="partner-onboarding-title">{{ t(`Add a ${label}`, `Ajouter un ${frenchLabel}`) }}</h2>
      <button type="button" class="secondary" :disabled="busy" @click="close">{{ t('Close', 'Fermer') }}</button>
    </header>
    <nav class="partner-modes" :aria-label="t('Onboarding view', 'Inscription des partenaires')">
      <button
        v-for="item in modes" :key="item" type="button" class="secondary"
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

    <section v-if="result" class="partner-result">
      <h3 ref="focusTarget" tabindex="-1">{{ result.action === 'REJECT' ? t('Review recorded', 'Décision enregistrée') : t(`${label[0]!.toUpperCase() + label.slice(1)} profile ready`, `Profil du ${frenchLabel} prêt`) }}</h3>
      <p v-if="result.entityReference || result.userReference">{{ result.entityReference }}<span v-if="result.userReference"> · {{ t('Account', 'Compte') }} {{ result.userReference }}</span></p>
      <p>{{ result.details.displayName }}<span v-if="result.details.businessName"> · {{ result.details.businessName }}</span></p>
      <p>{{ t('Recorded by', 'Enregistré par') }} {{ result.actorReference || t('Applicant', 'Personne candidate') }} · {{ formatAdminDateTime(result.createdAt) }}</p>
      <p>{{ result.reason }}</p>
      <details v-if="!result.entityReference && result.applicationId">
        <summary>{{ t('Support details', 'Détails pour l’assistance') }}</summary>
        <p>
          {{ t('Application identifier', 'Identifiant de la candidature') }}
          <CopyableReference :reference="result.applicationId" :label="copyApplicationLabel" />
        </p>
      </details>
      <p v-if="rejectionEmailMessage(result)">{{ rejectionEmailMessage(result) }}</p>
      <div class="partner-actions">
        <button v-if="result.entityId" type="button" @click="manage(result)">{{ t(`Open ${label} settings`, `Ouvrir les paramètres du ${frenchLabel}`) }}</button>
        <button type="button" class="secondary" @click="chooseMode(mode === 'DIRECT' ? 'DIRECT' : 'APPLICATIONS')">{{ mode === 'DIRECT' ? t(`Add another ${label}`, `Ajouter un autre ${frenchLabel}`) : t('Back to applications', 'Retour aux candidatures') }}</button>
      </div>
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
        <p><strong>{{ t('Reason', 'Motif') }}</strong> {{ reviewed.body.reason }}</p>
      </template>
      <div class="partner-actions">
        <button type="button" class="secondary" @click="editReview">{{ reviewed.action === 'REJECT' ? t('Edit reason', 'Modifier le motif') : t('Back to details', 'Retour aux détails') }}</button>
        <button type="button" :aria-disabled="reviewChanged" @click="confirm">{{ reviewed.action === 'REJECT' ? t('Reject application', 'Refuser la candidature') : t('Confirm and register', 'Confirmer et inscrire') }}</button>
        <button v-if="selected" type="button" class="secondary" @click="deferReview">{{ t('Review later', 'Examiner plus tard') }}</button>
      </div>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && step === 'QUEUE'" class="partner-queue">
      <div class="partner-queue-tools">
        <h3 ref="focusTarget" tabindex="-1">{{ t('Partner applications', 'Candidatures de partenaires') }}</h3>
        <label>{{ t('Status', 'Statut') }}<select v-model="state" @change="loadQueue()"><option v-for="(text, key) in states" :key="key" :value="key">{{ text }}</option></select></label>
        <button type="button" class="secondary" :disabled="loading" @click="loadQueue()">{{ t('Refresh applications', 'Actualiser les candidatures') }}</button>
      </div>
      <p v-if="loading" role="status">{{ t('Loading applications…', 'Chargement des candidatures…') }}</p>
      <p v-else-if="!error && !rows.length" class="subtle">{{ emptyQueueText }}</p>
      <ul v-else-if="rows.length" class="partner-application-list">
        <li v-for="row in rows" :key="row.id">
          <div>
            <strong>{{ row.details.businessName || row.details.displayName }}</strong>
            <p>{{ row.details.displayName }} · {{ row.details.phoneNumber || row.details.email }} · {{ row.details.city }}, {{ row.details.neighborhood }}</p>
            <small>{{ formatAdminDateTime(row.submittedAt) }} · {{ states[row.state] }}</small>
          </div>
          <button type="button" class="secondary" @click="reviewApplication(row)">{{ row.state === 'PENDING' ? t('Review application', 'Examiner la candidature') : t('View review', 'Voir la décision') }}</button>
        </li>
      </ul>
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
      <details v-if="selected.details.latitude != null && selected.details.longitude != null">
        <summary>{{ t('Exact location', 'Emplacement exact') }}</summary>
        <dl class="operational-facts">
          <div><dt>{{ t('Latitude', 'Latitude') }}</dt><dd>{{ selected.details.latitude }}</dd></div>
          <div><dt>{{ t('Longitude', 'Longitude') }}</dt><dd>{{ selected.details.longitude }}</dd></div>
        </dl>
      </details>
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
          <template v-else>
            <label>Latitude{{ kind === 'HUB' ? '' : t(' (optional)', ' (facultative)') }}<input v-model="draft.latitude" type="number" step="any" min="-90" max="90" :required="kind === 'HUB'" /></label>
            <label>Longitude{{ kind === 'HUB' ? '' : t(' (optional)', ' (facultative)') }}<input v-model="draft.longitude" type="number" step="any" min="-180" max="180" :required="kind === 'HUB'" /></label>
          </template>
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
  width: min(720px, calc(100vw - 28px));
  max-width: none;
  max-height: calc(100dvh - 28px);
  margin: auto;
  border: 1px solid var(--line);
}
.partner-onboarding::backdrop { background: #28282170; }
.partner-onboarding > .error-text { color: var(--red); }
.partner-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.partner-modes, .partner-actions, .partner-queue-tools { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; }
.partner-modes { padding: 10px 0; border-bottom: 1px solid var(--line); margin-bottom: 14px; }
.partner-modes [aria-pressed='true'] { background: var(--surface-soft); border-color: var(--green); }
.partner-count { font-weight: 700; }
.partner-onboarding fieldset { border: 0; padding: 0; min-width: 0; }
.partner-onboarding form { display: grid; gap: 13px; }
.partner-review, .partner-result { display: grid; gap: 9px; overflow-wrap: anywhere; }
.partner-review details > summary, .partner-result details > summary { cursor: pointer; }
.partner-application-list { list-style: none; padding: 0; border-top: 1px solid var(--line); }
.partner-application-list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px solid var(--line); }
.partner-application-list p { margin: 5px 0; }
.partner-application-list small { color: var(--muted); }
@media (max-width: 550px) {
  .partner-application-list li { display: grid; }
}
</style>
