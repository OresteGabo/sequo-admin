<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import {
  blankPartnerDraft, draftFromDetails, partnerDetails, partnerRejectionEmailMessage,
  preparePartnerIntent, restorePartnerIntent, sendPartnerIntent, verifyPartnerOperation,
  type PartnerApplication, type PartnerIntent, type PartnerKind, type PartnerOperation, type PartnerPreview,
} from './partnerOnboarding'

const props = defineProps<{ kind: PartnerKind; request: AdminControlRequest; actorId: string; pendingCount?: number }>()
const emit = defineEmits<{ changed: []; manage: [operation: PartnerOperation] }>()
const label = computed(() => ({ VENDOR: 'vendor', RIDER: 'rider', HUB: 'hub' }[props.kind]))
const frenchLabel = computed(() => ({ VENDOR: 'commerçant', RIDER: 'livreur', HUB: 'point relais' }[props.kind]))
const modes = [{ id: 'DIRECT', label: 'New' }, { id: 'APPLICATIONS', label: 'Applications' }] as const
const states = computed(() => ({ PENDING: t('Pending', 'En attente'), APPROVED: t('Approved', 'Approuvée'), REJECTED: t('Declined', 'Refusée') }))
const vehicleLabels: Readonly<Record<string, string>> = { Moto: 'Moto', Bicycle: 'Vélo', Car: 'Voiture', Van: 'Camionnette' }
const actionLabels: Readonly<Record<string, readonly [string, string]>> = {
  SUBMIT: ['Submitted', 'Candidature déposée'],
  APPROVE: ['Approved', 'Candidature approuvée'],
  REJECT: ['Declined', 'Candidature refusée'],
  REGISTER: ['Registered', 'Inscription enregistrée'],
}
const validationMessages: Readonly<Record<string, string>> = {
  'Enter the person’s name, city and neighborhood.': 'Indiquez le nom de la personne, sa ville et son quartier.',
  'Provide an email or international phone number.': 'Indiquez une adresse e-mail ou un numéro de téléphone international.',
  'Check the email address.': 'Vérifiez l’adresse e-mail.',
  'Use an international phone number, for example +228…': 'Utilisez un numéro de téléphone international, par exemple +228…',
  'Enter the shop or hub name.': 'Indiquez le nom de la boutique ou du point relais.',
  'Choose the rider vehicle.': 'Sélectionnez le véhicule du livreur.',
  'Enter both valid coordinates or leave both empty.': 'Saisissez deux coordonnées valides ou laissez les deux champs vides.',
  'Confirm the hub coordinates before approval.': 'Confirmez les coordonnées du point relais avant l’approbation.',
  'Confirm the review reason and workforce.': 'Confirmez le motif de la décision et le statut du livreur.',
  'Refresh this application before reviewing it.': 'Actualisez cette candidature avant de l’examiner.',
}
const declineReasonLimit = 240
const dialog = ref<HTMLDialogElement | null>(null)
const focusTarget = ref<HTMLElement | null>(null)
const mode = ref<'DIRECT' | 'APPLICATIONS'>('DIRECT')
const step = ref<'QUEUE' | 'DETAIL' | 'APPROVE' | 'DECLINE'>('QUEUE')
const state = ref<PartnerApplication['state']>('PENDING')
const rows = ref<PartnerApplication[]>([])
const queuePendingCount = ref<number>()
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
const error = ref('')
const notice = ref('')
const absent = ref(false)
const storageKey = computed(() => `sequo_partner_pending:${props.actorId}:${props.kind}`)
const locked = computed(() => busy.value || pending.value !== null || reviewed.value !== null)
const applicantEmail = computed(() => selected.value?.details.email?.trim() || null)
const reviewingApplication = computed(() => mode.value === 'APPLICATIONS' && selected.value !== null)
let generation = 0
let queueRequest = 0

function message(error: unknown) {
  const safe = displayAdminError(error, t('The partner action could not be confirmed.', 'L’action concernant le partenaire n’a pas pu être confirmée.'))
  if (safe === 'The saved partner review is invalid. Inspect server history before clearing it.') {
    return t('The saved decision could not be reopened. Check the application history before discarding it.', 'Impossible de rouvrir la décision. Vérifiez l’historique de la candidature avant de l’abandonner.')
  }
  if (safe === 'The server did not confirm the reviewed partner operation. Retry the saved intent.') {
    return t('The decision is awaiting confirmation. Retry the same action.', 'La décision reste à confirmer. Relancez la même action.')
  }
  return t(safe, Object.hasOwn(validationMessages, safe) ? validationMessages[safe]! : safe)
}
function vehicleLabel(vehicle: string | null | undefined) {
  return vehicle && Object.hasOwn(vehicleLabels, vehicle) ? t(vehicle, vehicleLabels[vehicle]!) : vehicle
}
function actionLabel(action: string) {
  return Object.hasOwn(actionLabels, action) ? t(...actionLabels[action]!) : t('Action unavailable', 'Action indisponible')
}
function rejectionEmailMessage(operation: PartnerOperation): string | null {
  if (adminLanguage.value === 'en') return partnerRejectionEmailMessage(operation)
  if (operation.action !== 'REJECT') return null
  const recipient = operation.details?.email?.trim()
  switch (operation.rejectionEmailStatus) {
    case 'QUEUED': return recipient ? `E-mail mis en file d’attente pour ${recipient}.` : 'E-mail de refus mis en file d’attente.'
    case 'SENT': return recipient ? `Le prestataire de messagerie a accepté le message destiné à ${recipient}.` : 'Le prestataire de messagerie a accepté le message.'
    case 'FAILED': return 'L’e-mail de refus n’a pas pu être envoyé.'
    case 'NO_EMAIL': return 'Aucune adresse e-mail n’a été fournie dans la candidature.'
    case 'NOT_QUEUED': return 'Aucun e-mail de refus n’a été mis en file d’attente.'
    default: return null
  }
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
async function loadQueue() {
  const current = generation
  const requestId = ++queueRequest
  const filter = state.value
  loading.value = true
  error.value = ''
  try {
    const data = await props.request<PartnerApplication[]>(`/api/admin/web/partner-applications?kind=${props.kind}&state=${filter}`)
    if (current !== generation || requestId !== queueRequest) return
    rows.value = data
    if (filter === 'PENDING') queuePendingCount.value = data.length
  } catch (failure) {
    if (current === generation && requestId === queueRequest) {
      rows.value = []
      error.value = message(failure)
    }
  } finally {
    if (current === generation && requestId === queueRequest) loading.value = false
  }
}
function chooseMode(next: typeof mode.value) {
  if (locked.value) return
  mode.value = next
  step.value = 'QUEUE'
  selected.value = null
  result.value = null
  notice.value = ''
  error.value = ''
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
  notice.value = ''
  error.value = ''
  clearDraft()
  void focusView()
}
function showDecision(next: 'APPROVE' | 'DECLINE') {
  if (locked.value || selected.value?.state !== 'PENDING') return
  error.value = ''
  reason.value = ''
  if (next === 'APPROVE') Object.assign(draft, draftFromDetails(selected.value.details))
  step.value = next
  void focusView()
}
function returnToQueue(later = false) {
  if (locked.value) return
  selected.value = null
  step.value = 'QUEUE'
  error.value = ''
  clearDraft()
  notice.value = later ? t('No decision recorded. The application stays pending.', 'Aucune décision enregistrée. La candidature reste en attente.') : ''
  void focusView()
}
async function review() {
  if (locked.value) return
  error.value = ''
  notice.value = ''
  const current = generation
  busy.value = true
  try {
    const details = partnerDetails(props.kind, draft)
    if (!reason.value.trim()) throw new AdminDisplayError(t('Add the reason for this registration or approval.', 'Indiquez le motif de cette inscription ou approbation.'))
    const data = await props.request<PartnerPreview>('/api/admin/web/onboarding/preview', true, 'POST', { kind: props.kind, details })
    if (current !== generation) return
    preview.value = data
    reviewed.value = preparePartnerIntent(props.actorId, props.kind, data, reason.value, crypto.randomUUID(), workforce.value, selected.value)
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = message(failure)
  } finally {
    if (current === generation) busy.value = false
  }
}
function reviewReject() {
  if (locked.value || selected.value?.state !== 'PENDING') return
  const applicantReason = reason.value.trim()
  if (!applicantReason || applicantReason.length > declineReasonLimit) {
    error.value = t(`Enter an applicant-facing reason of up to ${declineReasonLimit} characters.`, `Indiquez un motif destiné à la personne candidate, en ${declineReasonLimit} caractères maximum.`)
    return
  }
  error.value = ''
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
  error.value = ''
  void focusView()
}
function deferReview() {
  if (busy.value || pending.value) return
  reviewed.value = null
  returnToQueue(true)
}
async function applyResult(operation: PartnerOperation, recovered = false) {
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
  notice.value = recovered ? t('Action confirmed in the history.', 'Action confirmée dans l’historique.') : operation.action === 'REJECT'
    ? t('Application rejected. The review was recorded.', 'Candidature refusée. La décision a été enregistrée.')
    : t('Registration recorded. The person can sign in through their own app to obtain the approved access.', 'Inscription enregistrée. La personne peut se connecter à son application pour accéder aux fonctions approuvées.')
  emit('changed')
  if (mode.value === 'APPLICATIONS') await loadQueue()
  void focusView()
}
async function confirm() {
  const intent = pending.value ?? reviewed.value
  if (!intent || busy.value) return
  try {
    sessionStorage.setItem(storageKey.value, JSON.stringify(intent))
  } catch {
    error.value = t('The reviewed action could not be saved for retry. No request was sent.', 'L’action examinée n’a pas pu être enregistrée pour un nouvel essai. Aucune requête n’a été envoyée.')
    return
  }
  pending.value = intent
  reviewed.value = null
  absent.value = false
  busy.value = true
  error.value = ''
  const current = generation
  try {
    const operation = await sendPartnerIntent(props.request, intent)
    if (current === generation) await applyResult(operation)
  } catch (failure) {
    if (current === generation) error.value = `${message(failure)} ${t('The exact reviewed action is retained for recovery.', 'L’action examinée a été conservée à l’identique pour permettre sa reprise.')}`
  } finally {
    if (current === generation) busy.value = false
  }
}
async function checkPending() {
  const intent = pending.value
  if (!intent || busy.value) return
  const current = generation
  busy.value = true
  error.value = ''
  absent.value = false
  try {
    const data = await props.request<{ operation: PartnerOperation | null }>(`/api/admin/web/onboarding/operations/${encodeURIComponent(intent.body.idempotencyKey)}`)
    if (current !== generation) return
    if (data.operation) {
      await applyResult(verifyPartnerOperation(data.operation, intent), true)
    } else {
      absent.value = true
      notice.value = t('No saved action found. Retry the same action or reopen the application before editing.', 'Aucune action enregistrée. Relancez la même action ou rouvrez la candidature avant de la modifier.')
    }
  } catch (failure) {
    if (current === generation) error.value = message(failure)
  } finally {
    if (current === generation) busy.value = false
  }
}
async function editUnrecorded() {
  const intent = pending.value
  if (!intent || !absent.value || busy.value) return
  const current = generation
  busy.value = true
  error.value = ''
  try {
    if (intent.action !== 'REGISTER') {
      const currentApplications = await props.request<PartnerApplication[]>(`/api/admin/web/partner-applications?kind=${props.kind}&state=PENDING`)
      if (current !== generation) return
      const application = currentApplications.find(row => row.id === intent.applicationId)
      if (!application) throw new AdminDisplayError(t('The saved application is no longer pending in this queue. Check its server history before retrying.', 'La candidature enregistrée n’est plus en attente. Consultez son historique sur le serveur avant de réessayer.'))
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
    notice.value = ''
    clearDraft()
    if (intent.body.details) Object.assign(draft, draftFromDetails(intent.body.details))
    reason.value = intent.body.reason
    workforce.value = intent.body.workforceType || 'Freelancer'
    void focusView()
  } catch (failure) {
    if (current === generation) error.value = message(failure)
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
  notice.value = ''
  error.value = ''
  busy.value = false
  loading.value = false
  absent.value = false
  clearDraft()
  try {
    const saved = sessionStorage.getItem(storageKey.value)
    if (saved) {
      pending.value = restorePartnerIntent(saved, props.actorId, props.kind)
      notice.value = t('A reviewed action is saved. Check its result or retry the same details.', 'Une action examinée est enregistrée. Vérifiez le résultat ou réessayez avec les mêmes informations.')
    }
  } catch (failure) { error.value = message(failure) }
}, { immediate: true })
onBeforeUnmount(() => { generation++; dialog.value?.close() })
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog partner-onboarding" aria-labelledby="partner-onboarding-title" @cancel.prevent="close" @keydown.stop>
    <header class="partner-header">
      <h2 id="partner-onboarding-title">{{ t(`Add a ${label}`, `Ajouter un ${frenchLabel}`) }}</h2>
      <button type="button" class="secondary" :disabled="busy" @click="close">{{ t('Close', 'Fermer') }}</button>
    </header>
    <nav class="partner-modes" :aria-label="t('Onboarding view', 'Inscription des partenaires')">
      <button
        v-for="item in modes" :key="item.id" type="button" class="secondary"
        :aria-pressed="mode === item.id" :disabled="locked"
        :aria-describedby="item.id === 'APPLICATIONS' && countDescription ? 'partner-onboarding-pending-count' : undefined"
        @click="chooseMode(item.id)"
      >{{ item.id === 'DIRECT' ? t(item.label, 'Nouvelle inscription') : t(item.label, 'Candidatures') }}<span v-if="item.id === 'APPLICATIONS' && count" class="partner-count" aria-hidden="true">{{ count }}</span></button>
      <span v-if="countDescription" id="partner-onboarding-pending-count" hidden>{{ countDescription }}</span>
    </nav>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice-text" role="status">{{ notice }}</p>

    <section v-if="result" class="partner-result">
      <h3 ref="focusTarget" tabindex="-1">{{ result.action === 'REJECT' ? t('Review recorded', 'Décision enregistrée') : t(`${label[0]!.toUpperCase() + label.slice(1)} profile ready`, `Profil du ${frenchLabel} prêt`) }}</h3>
      <p v-if="result.entityReference || result.userReference">{{ result.entityReference }}<span v-if="result.userReference"> · {{ t('Account', 'Compte') }} {{ result.userReference }}</span></p>
      <p>{{ result.details.displayName }}<span v-if="result.details.businessName"> · {{ result.details.businessName }}</span></p>
      <p>{{ t('Recorded by', 'Enregistré par') }} {{ result.actorReference || t('Applicant', 'Personne candidate') }} · {{ formatAdminDateTime(result.createdAt) }}</p>
      <p>{{ result.reason }}</p>
      <details v-if="!result.entityReference && result.applicationId">
        <summary>{{ t('Application reference', 'Référence de la candidature') }}</summary>
        <p>{{ result.applicationId }}</p>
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
        <summary>{{ t('Application reference', 'Référence de la candidature') }}</summary>
        <p>{{ pending.applicationId }}</p>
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
        <p>{{ reviewed.body.details?.displayName }} · {{ reviewed.body.details?.email || t('No email', 'Sans e-mail') }} · {{ reviewed.body.details?.phoneNumber || t('No phone', 'Sans téléphone') }}</p>
        <p>{{ reviewed.body.details?.businessName }} · {{ reviewed.body.details?.city }}, {{ reviewed.body.details?.neighborhood }}<span v-if="kind === 'RIDER'"> · {{ vehicleLabel(reviewed.body.details?.vehicleType) }} · {{ reviewed.body.workforceType === 'SequoSalaried' ? t('SEQUO salaried', 'Salarié SEQUO') : t('Independent rider', 'Livreur indépendant') }}</span></p>
        <p>{{ reviewed.body.reason }}</p>
      </template>
      <div class="partner-actions">
        <button type="button" class="secondary" @click="editReview">{{ reviewed.action === 'REJECT' ? t('Edit reason', 'Modifier le motif') : t('Back to details', 'Retour aux détails') }}</button>
        <button type="button" @click="confirm">{{ reviewed.action === 'REJECT' ? t('Reject application', 'Refuser la candidature') : t('Confirm and register', 'Confirmer et inscrire') }}</button>
        <button v-if="selected" type="button" class="secondary" @click="deferReview">{{ t('Review later', 'Examiner plus tard') }}</button>
      </div>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && step === 'QUEUE'" class="partner-queue">
      <div class="partner-queue-tools">
        <h3 ref="focusTarget" tabindex="-1">{{ t('Partner applications', 'Candidatures de partenaires') }}</h3>
        <label>{{ t('Status', 'Statut') }}<select v-model="state" @change="loadQueue"><option v-for="(text, key) in states" :key="key" :value="key">{{ text }}</option></select></label>
        <button type="button" class="secondary" :disabled="loading" @click="loadQueue">{{ t('Refresh applications', 'Actualiser les candidatures') }}</button>
      </div>
      <p v-if="loading" role="status">{{ t('Loading applications…', 'Chargement des candidatures…') }}</p>
      <p v-else-if="!error && !rows.length" class="subtle">{{ t(`No ${states[state].toLowerCase()} applications.`, `Aucune candidature ${states[state].toLowerCase()}.`) }}</p>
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
      <dl class="partner-summary">
        <dt>{{ t('Applicant', 'Personne candidate') }}</dt><dd>{{ selected.details.displayName }}</dd>
        <dt>{{ t('Email', 'E-mail') }}</dt><dd>{{ applicantEmail || '—' }}</dd>
        <dt>{{ t('Phone', 'Téléphone') }}</dt><dd>{{ selected.details.phoneNumber || '—' }}</dd>
        <dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ selected.details.city }}, {{ selected.details.neighborhood }}</dd>
        <template v-if="selected.details.landmark"><dt>{{ t('Directions', 'Indications d’accès') }}</dt><dd>{{ selected.details.landmark }}</dd></template>
        <template v-if="selected.details.vehicleType"><dt>{{ t('Vehicle', 'Véhicule') }}</dt><dd>{{ vehicleLabel(selected.details.vehicleType) }}</dd></template>
        <template v-if="selected.details.latitude !== null && selected.details.longitude !== null"><dt>{{ t('Coordinates', 'Coordonnées') }}</dt><dd>{{ selected.details.latitude }}, {{ selected.details.longitude }}</dd></template>
      </dl>
      <details>
        <summary>{{ t('Application reference', 'Référence de la candidature') }}</summary>
        <p>{{ selected.id }}</p>
      </details>
      <p v-if="selected.reviewReason"><strong>{{ t('Review reason', 'Motif de la décision') }}</strong> {{ selected.reviewReason }}</p>
      <p v-if="selected.operation && rejectionEmailMessage(selected.operation)">{{ rejectionEmailMessage(selected.operation) }}</p>
      <details v-if="selected.history.length">
        <summary>{{ t('Application history', 'Historique de la candidature') }}</summary>
        <ul><li v-for="entry in selected.history" :key="entry.id">{{ actionLabel(entry.action) }} · {{ entry.actorReference || t('Applicant submission', 'Dépôt par la personne candidate') }} · {{ formatAdminDateTime(entry.createdAt) }}<p>{{ entry.reason }}</p></li></ul>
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
      <div class="partner-actions"><button type="submit">{{ t('Review rejection', 'Vérifier le refus') }}</button><button type="button" class="secondary" @click="returnToQueue(true)">{{ t('Review later', 'Examiner plus tard') }}</button></div>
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
        <button type="submit" :disabled="locked">{{ busy ? t('Checking…', 'Vérification…') : reviewingApplication ? t('Review approval', 'Vérifier l’approbation') : t(`Review new ${label}`, `Vérifier le nouveau ${frenchLabel}`) }}</button>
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
.partner-summary { display: grid; grid-template-columns: minmax(88px, 130px) minmax(0, 1fr); gap: 7px; }
.partner-summary dd { margin: 0; overflow-wrap: anywhere; }
.partner-application-list { list-style: none; padding: 0; border-top: 1px solid var(--line); }
.partner-application-list li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px solid var(--line); }
.partner-application-list p { margin: 5px 0; }
.partner-application-list small { color: var(--muted); }
@media (max-width: 550px) {
  .partner-application-list li { display: grid; }
}
</style>
