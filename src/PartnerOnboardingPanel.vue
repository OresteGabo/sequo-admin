<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import {
  blankPartnerDraft, draftFromDetails, partnerDetails, partnerRejectionEmailMessage,
  preparePartnerIntent, restorePartnerIntent, sendPartnerIntent, verifyPartnerOperation,
  type PartnerApplication, type PartnerIntent, type PartnerKind, type PartnerOperation, type PartnerPreview,
} from './partnerOnboarding'

const props = defineProps<{ kind: PartnerKind; request: AdminControlRequest; actorId: string; pendingCount?: number }>()
const emit = defineEmits<{ changed: []; manage: [operation: PartnerOperation] }>()
const label = computed(() => ({ VENDOR: 'vendor', RIDER: 'rider', HUB: 'hub' }[props.kind]))
const modes = [{ id: 'DIRECT', label: 'New' }, { id: 'APPLICATIONS', label: 'Applications' }] as const
const states = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Declined' } as const
const declineReasonLimit = 240
const dialog = ref<HTMLDialogElement | null>(null)
const focusTarget = ref<HTMLElement | null>(null)
const mode = ref<'DIRECT' | 'APPLICATIONS'>('DIRECT')
const step = ref<'QUEUE' | 'DETAIL' | 'APPROVE' | 'DECLINE'>('QUEUE')
const state = ref<PartnerApplication['state']>('PENDING')
const rows = ref<PartnerApplication[]>([])
const queuePendingCount = ref<number>()
const count = computed(() => props.pendingCount ?? queuePendingCount.value)
const countDescription = computed(() => count.value === undefined ? '' : `${count.value} pending application${count.value === 1 ? '' : 's'}`)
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
  return error instanceof Error ? error.message : 'The partner action could not be confirmed.'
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
  notice.value = later ? 'No decision recorded. The application stays pending.' : ''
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
    if (!reason.value.trim()) throw Error('Add the reason for this registration or approval.')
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
    error.value = `Enter an applicant-facing reason of up to ${declineReasonLimit} characters.`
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
  notice.value = recovered ? 'The saved action is confirmed in server history.' : operation.action === 'REJECT'
    ? 'Application rejected. The review was recorded.'
    : 'Registration recorded. The person can sign in through their own app to obtain the approved access.'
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
    error.value = 'The reviewed action could not be saved for retry. No request was sent.'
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
    if (current === generation) error.value = `${message(failure)} The exact reviewed action is retained for recovery.`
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
      notice.value = 'No committed operation was found. Retry the same action, or return to the current record before editing.'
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
      if (!application) throw Error('The saved application is no longer pending in this queue. Check its server history before retrying.')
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
      notice.value = 'A reviewed action is saved. Check its result or retry the same details.'
    }
  } catch (failure) { error.value = message(failure) }
}, { immediate: true })
onBeforeUnmount(() => { generation++; dialog.value?.close() })
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog partner-onboarding" aria-labelledby="partner-onboarding-title" @cancel.prevent="close" @keydown.stop>
    <header class="partner-header">
      <h2 id="partner-onboarding-title">Add a {{ label }}</h2>
      <button type="button" class="secondary" :disabled="busy" @click="close">Close</button>
    </header>
    <nav class="partner-modes" aria-label="Onboarding view">
      <button
        v-for="item in modes" :key="item.id" type="button" class="secondary"
        :aria-pressed="mode === item.id" :disabled="locked"
        :aria-describedby="item.id === 'APPLICATIONS' && countDescription ? 'partner-onboarding-pending-count' : undefined"
        @click="chooseMode(item.id)"
      >{{ item.label }}<span v-if="item.id === 'APPLICATIONS' && count" class="partner-count" aria-hidden="true">{{ count }}</span></button>
      <span v-if="countDescription" id="partner-onboarding-pending-count" hidden>{{ countDescription }}</span>
    </nav>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice-text" role="status">{{ notice }}</p>

    <section v-if="result" class="partner-result">
      <h3 ref="focusTarget" tabindex="-1">{{ result.action === 'REJECT' ? 'Review recorded' : `${label[0]!.toUpperCase() + label.slice(1)} profile ready` }}</h3>
      <p>{{ result.entityReference || result.applicationId }}<span v-if="result.userReference"> · Account {{ result.userReference }}</span></p>
      <p>{{ result.details.displayName }}<span v-if="result.details.businessName"> · {{ result.details.businessName }}</span></p>
      <p>Recorded by {{ result.actorReference || 'Applicant' }} · {{ new Date(result.createdAt).toLocaleString() }}</p>
      <p>{{ result.reason }}</p>
      <p v-if="partnerRejectionEmailMessage(result)">{{ partnerRejectionEmailMessage(result) }}</p>
      <div class="partner-actions">
        <button v-if="result.entityId" type="button" @click="manage(result)">Open {{ label }} settings</button>
        <button type="button" class="secondary" @click="chooseMode(mode === 'DIRECT' ? 'DIRECT' : 'APPLICATIONS')">{{ mode === 'DIRECT' ? `Add another ${label}` : 'Back to applications' }}</button>
      </div>
    </section>

    <section v-else-if="pending" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">Saved action awaiting confirmation</h3>
      <p>{{ pending.body.details?.displayName || pending.applicationId }} · {{ pending.body.details?.businessName || pending.body.details?.email || pending.action }}</p>
      <p>{{ pending.body.reason }}</p>
      <p>Check server history before changing these reviewed details.</p>
      <div class="partner-actions">
        <button type="button" class="secondary" :disabled="busy" @click="checkPending">Check saved result</button>
        <button type="button" :disabled="busy" @click="confirm">Retry exact action</button>
        <button v-if="absent" type="button" class="secondary" :disabled="busy" @click="editUnrecorded">Return to details after checking</button>
      </div>
    </section>

    <section v-else-if="reviewed" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">{{ reviewed.action === 'REJECT' ? 'Reject this application?' : `Confirm ${label} ${selected ? 'approval' : 'registration'}` }}</h3>
      <template v-if="reviewed.action === 'REJECT'">
        <p>{{ selected?.details.displayName }}</p>
        <p v-if="applicantEmail"><strong>Email recipient</strong> {{ applicantEmail }}</p>
        <p v-else>Email unavailable. The application can still be rejected.</p>
        <p><strong>Applicant-facing reason</strong> {{ reviewed.body.reason }}</p>
      </template>
      <template v-else>
        <p v-if="preview?.existingAccount"><strong>Existing account matched</strong> {{ preview.existingAccount.displayName || preview.existingAccount.email || preview.existingAccount.phoneNumber }} · {{ preview.existingAccount.publicReference }}. Its identity details are retained.</p>
        <p v-else>A new account will be created with the reviewed contact details.</p>
        <p>{{ reviewed.body.details?.displayName }} · {{ reviewed.body.details?.email || 'No email' }} · {{ reviewed.body.details?.phoneNumber || 'No phone' }}</p>
        <p>{{ reviewed.body.details?.businessName }} · {{ reviewed.body.details?.city }}, {{ reviewed.body.details?.neighborhood }}<span v-if="kind === 'RIDER'"> · {{ reviewed.body.details?.vehicleType }} · {{ reviewed.body.workforceType === 'SequoSalaried' ? 'SEQUO salaried' : 'Independent rider' }}</span></p>
        <p>{{ reviewed.body.reason }}</p>
      </template>
      <div class="partner-actions">
        <button type="button" class="secondary" @click="editReview">{{ reviewed.action === 'REJECT' ? 'Edit reason' : 'Back to details' }}</button>
        <button type="button" @click="confirm">{{ reviewed.action === 'REJECT' ? 'Reject application' : 'Confirm and register' }}</button>
        <button v-if="selected" type="button" class="secondary" @click="deferReview">Review later</button>
      </div>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && step === 'QUEUE'" class="partner-queue">
      <div class="partner-queue-tools">
        <h3 ref="focusTarget" tabindex="-1">Partner applications</h3>
        <label>Status<select v-model="state" @change="loadQueue"><option v-for="(text, key) in states" :key="key" :value="key">{{ text }}</option></select></label>
        <button type="button" class="secondary" :disabled="loading" @click="loadQueue">Refresh applications</button>
      </div>
      <p v-if="loading" role="status">Loading applications…</p>
      <p v-else-if="!error && !rows.length" class="subtle">No {{ states[state].toLowerCase() }} applications.</p>
      <ul v-else-if="rows.length" class="partner-application-list">
        <li v-for="row in rows" :key="row.id">
          <div>
            <strong>{{ row.details.businessName || row.details.displayName }}</strong>
            <p>{{ row.details.displayName }} · {{ row.details.phoneNumber || row.details.email }} · {{ row.details.city }}, {{ row.details.neighborhood }}</p>
            <small>{{ new Date(row.submittedAt).toLocaleString() }} · {{ states[row.state] }}</small>
          </div>
          <button type="button" class="secondary" @click="reviewApplication(row)">{{ row.state === 'PENDING' ? 'Review application' : 'View review' }}</button>
        </li>
      </ul>
    </section>

    <section v-else-if="mode === 'APPLICATIONS' && selected && step === 'DETAIL'" class="partner-review">
      <h3 ref="focusTarget" tabindex="-1">{{ selected.details.businessName || selected.details.displayName }} · {{ states[selected.state] }}</h3>
      <dl class="partner-summary">
        <dt>Application</dt><dd>{{ selected.id }}</dd>
        <dt>Applicant</dt><dd>{{ selected.details.displayName }}</dd>
        <dt>Email</dt><dd>{{ applicantEmail || '—' }}</dd>
        <dt>Phone</dt><dd>{{ selected.details.phoneNumber || '—' }}</dd>
        <dt>Location</dt><dd>{{ selected.details.city }}, {{ selected.details.neighborhood }}</dd>
        <template v-if="selected.details.landmark"><dt>Directions</dt><dd>{{ selected.details.landmark }}</dd></template>
        <template v-if="selected.details.vehicleType"><dt>Vehicle</dt><dd>{{ selected.details.vehicleType }}</dd></template>
        <template v-if="selected.details.latitude !== null && selected.details.longitude !== null"><dt>Coordinates</dt><dd>{{ selected.details.latitude }}, {{ selected.details.longitude }}</dd></template>
      </dl>
      <p v-if="selected.reviewReason"><strong>Review reason</strong> {{ selected.reviewReason }}</p>
      <p v-if="selected.operation && partnerRejectionEmailMessage(selected.operation)">{{ partnerRejectionEmailMessage(selected.operation) }}</p>
      <details v-if="selected.history.length">
        <summary>Application history</summary>
        <ul><li v-for="entry in selected.history" :key="entry.id">{{ entry.action }} · {{ entry.actorReference || 'Applicant submission' }} · {{ new Date(entry.createdAt).toLocaleString() }}<p>{{ entry.reason }}</p></li></ul>
      </details>
      <div class="partner-actions">
        <template v-if="selected.state === 'PENDING'">
          <button type="button" @click="showDecision('APPROVE')">Approve application</button>
          <button type="button" class="secondary" @click="showDecision('DECLINE')">Decline application</button>
          <button type="button" class="secondary" @click="returnToQueue(true)">Review later</button>
        </template>
        <template v-else>
          <button v-if="selected.operation?.entityId" type="button" @click="manage(selected.operation)">Open {{ label }} settings</button>
          <button type="button" class="secondary" @click="returnToQueue()">Back to applications</button>
        </template>
      </div>
    </section>

    <form v-else-if="mode === 'APPLICATIONS' && selected && step === 'DECLINE'" @submit.prevent="reviewReject">
      <h3 ref="focusTarget" tabindex="-1">Decline {{ selected.details.businessName || selected.details.displayName }}</h3>
      <p v-if="applicantEmail"><strong>Email recipient</strong> {{ applicantEmail }}. The rejection email uses the reason below.</p>
      <p v-else>Email unavailable. The reason is still recorded with the application.</p>
      <label>Reason shown to the applicant<textarea v-model="reason" required :maxlength="declineReasonLimit" rows="3" /></label>
      <div class="partner-actions"><button type="submit">Review rejection</button><button type="button" class="secondary" @click="returnToQueue(true)">Review later</button></div>
    </form>

    <form v-else @submit.prevent="review">
      <h3 ref="focusTarget" tabindex="-1">{{ reviewingApplication ? `Approve ${selected?.details.businessName || selected?.details.displayName}` : 'Contact and profile details' }}</h3>
      <fieldset :disabled="locked">
        <div class="action-field-grid">
          <label>Person’s full name<input v-model="draft.displayName" required maxlength="160" autocomplete="name" /></label>
          <label>Email<input v-model="draft.email" type="email" maxlength="254" autocomplete="email" /></label>
          <label>Phone with country code<input v-model="draft.phoneNumber" type="tel" maxlength="32" placeholder="+228…" autocomplete="tel" /></label>
          <label v-if="kind !== 'RIDER'">{{ kind === 'VENDOR' ? 'Shop' : 'Hub' }} name<input v-model="draft.businessName" required :maxlength="kind === 'HUB' ? 120 : 160" /></label>
          <label>City<input v-model="draft.city" required maxlength="128" /></label>
          <label>Neighborhood<input v-model="draft.neighborhood" required maxlength="128" /></label>
          <label>Address / directions<textarea v-model="draft.landmark" maxlength="500" rows="2" /></label>
          <template v-if="kind === 'RIDER'">
            <label>Vehicle<select v-model="draft.vehicleType" required><option value="" disabled>Choose vehicle</option><option v-for="vehicle in ['Moto', 'Bicycle', 'Car', 'Van']" :key="vehicle">{{ vehicle }}</option></select></label>
            <label>Recorded workforce<select v-model="workforce"><option value="Freelancer">Independent rider</option><option value="SequoSalaried">SEQUO salaried · confirmed contract</option></select></label>
          </template>
          <template v-else>
            <label>Latitude{{ kind === 'HUB' ? '' : ' (optional)' }}<input v-model="draft.latitude" type="number" step="any" min="-90" max="90" :required="kind === 'HUB'" /></label>
            <label>Longitude{{ kind === 'HUB' ? '' : ' (optional)' }}<input v-model="draft.longitude" type="number" step="any" min="-180" max="180" :required="kind === 'HUB'" /></label>
          </template>
          <label>Reason for {{ reviewingApplication ? 'approval' : 'registration' }}<textarea v-model="reason" required maxlength="1000" rows="2" /></label>
        </div>
      </fieldset>
      <div class="partner-actions">
        <button type="submit" :disabled="locked">{{ busy ? 'Checking…' : reviewingApplication ? 'Review approval' : `Review new ${label}` }}</button>
        <button v-if="reviewingApplication" type="button" class="secondary" :disabled="locked" @click="returnToQueue(true)">Review later</button>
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
