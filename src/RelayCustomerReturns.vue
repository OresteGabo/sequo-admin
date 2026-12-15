<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import AdminReferenceInput from './AdminReferenceInput.vue'
import { AdminDisplayError, AdminRequestError, appendRequestId, displayAdminError, isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { referenceField, referenceText } from './adminReferences'
import CopyableReference from './CopyableReference.vue'
import type { AdminControlRequest } from './adminControls'

const props = defineProps<{ siteId: string; siteName: string; request: AdminControlRequest; disabled?: boolean }>()
const emit = defineEmits<{ changed: []; working: [active: boolean] }>()

type ReturnRecord = {
  id: string
  status: string
  relayPointId: string | null
  droppedAt: string | null
  publicReference?: string
  orderId?: string
  orderReference?: string
}
type Receipt = {
  returnId: string
  body: Readonly<{ relayPointId: string; rawReturnPin: string; idempotencyKey: string; metadata?: string }>
}
type Feedback = () => string

const statuses: Record<string, readonly [string, string]> = {
  Requested: ['Return requested', 'Retour demandé'],
  AwaitingRelayDropoff: ['Awaiting drop-off', 'En attente de dépôt'],
  DroppedAtRelay: ['Received at this relay point', 'Reçu à ce point relais'],
  CollectedBySequo: ['Collected by Sequo', 'Collecté par Sequo'],
  ReceivedBySequo: ['Received by Sequo', 'Reçu par Sequo'],
  RefundPending: ['Refund pending', 'Remboursement en attente'],
  Rejected: ['Return declined', 'Retour refusé'],
}
const receivedStatuses = new Set(['DroppedAtRelay', 'CollectedBySequo', 'ReceivedBySequo', 'RefundPending', 'Rejected'])
const label = (status: string) => Object.hasOwn(statuses, status) ? t(...statuses[status]!) : t('Status unavailable', 'Statut indisponible')
const returnField = computed(() => referenceField('returnId', t('Return reference', 'Référence du retour')))

const lookupId = ref('')
const selected = shallowRef<ReturnRecord | null>(null)
const pin = ref('')
const note = ref('')
const physicalReceipt = ref(false)
const pending = shallowRef<Receipt | null>(null)
const busy = ref(false)
const listBusy = ref(false)
const received = shallowRef<ReturnRecord[]>([])
const listError = shallowRef<Feedback | null>(null)
const error = shallowRef<Feedback | null>(null)
const notice = shallowRef<Feedback | null>(null)
const intakeReady = computed(() => selected.value !== null && selected.value.id === lookupId.value && canReceive(selected.value, props.siteId))
let generation = 0
let listRequest = 0
let working = false

const encoded = encodeURIComponent
const returnPath = (id: string) => `/api/returns/${encoded(id)}`
const validId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id)
const validPin = (value: string) => /^[0-9]{6}$/.test(value)

function returnRecord(data: unknown): ReturnRecord | null {
  if (!data || typeof data !== 'object') return null
  const { id, status, relayPointId, droppedAt, publicReference, orderId, orderReference } = data as Partial<ReturnRecord>
  if (typeof id !== 'string' || !validId(id) || typeof status !== 'string' ||
      (relayPointId !== null && typeof relayPointId !== 'string') ||
      (droppedAt !== null && (typeof droppedAt !== 'string' || !Number.isFinite(Date.parse(droppedAt))))) return null
  return { id, status, relayPointId, droppedAt,
    publicReference: typeof publicReference === 'string' ? publicReference : undefined,
    orderId: typeof orderId === 'string' ? orderId : undefined,
    orderReference: typeof orderReference === 'string' ? orderReference : undefined,
  }
}

function canReceive(record: ReturnRecord, siteId: string) {
  return record.status === 'AwaitingRelayDropoff' && record.droppedAt === null &&
    (record.relayPointId === null || record.relayPointId === siteId)
}

function hasReceipt(record: ReturnRecord, siteId: string) {
  return record.relayPointId === siteId && record.droppedAt !== null && receivedStatuses.has(record.status)
}

function resetProof() {
  pin.value = ''
  note.value = ''
  physicalReceipt.value = false
}

function clearCase() {
  lookupId.value = ''
  selected.value = null
  resetProof()
  error.value = null
  notice.value = null
}

async function refreshList(force = false) {
  const siteId = props.siteId
  if ((!force && listBusy.value) || !validId(siteId)) return
  const version = generation
  const requestId = ++listRequest
  listBusy.value = true
  listError.value = null
  try {
    const data = await props.request<unknown>(`/api/returns/relay?relayPointId=${encoded(siteId)}`)
    if (version !== generation || requestId !== listRequest) return
    if (!Array.isArray(data)) throw new Error()
    const rows = data.map(returnRecord)
    if (rows.some(record => !record || record.relayPointId !== siteId)) throw new Error()
    received.value = rows.filter((record): record is ReturnRecord => record !== null && hasReceipt(record, siteId))
  } catch (failure) {
    if (version === generation && requestId === listRequest) listError.value = () => displayAdminError(failure,
      t('Could not load received returns.', 'Impossible de charger les retours reçus.'))
  } finally {
    if (version === generation && requestId === listRequest) listBusy.value = false
  }
}

async function readReturn(id: string) {
  const record = returnRecord(await props.request<unknown>(returnPath(id)))
  if (!record || record.id !== id) throw new AdminDisplayError(
    'Could not verify this return. Check the reference.', 'Impossible de vérifier ce retour. Vérifiez la référence.')
  return record
}

function showReturn(record: ReturnRecord, siteId: string) {
  if (record.relayPointId !== null && record.relayPointId !== siteId) {
    selected.value = null
    error.value = () => t('This return belongs to another relay point.', 'Ce retour est rattaché à un autre point relais.')
    return
  }
  selected.value = record
}

async function findReturn() {
  const id = lookupId.value
  if (!validId(id) || !validId(props.siteId) || busy.value || pending.value || props.disabled) return
  const version = generation
  busy.value = true
  resetProof()
  selected.value = null
  error.value = null
  notice.value = null
  try {
    const record = await readReturn(id)
    if (version === generation) showReturn(record, props.siteId)
  } catch (failure) {
    if (version === generation) error.value = () => displayAdminError(failure,
      t('Could not load the return. Check the reference and try again.', 'Impossible de charger le retour. Vérifiez la référence et réessayez.'))
  } finally {
    if (version === generation) busy.value = false
  }
}

function confirmReceipt(record: ReturnRecord, changed: boolean) {
  selected.value = record
  pending.value = null
  resetProof()
  error.value = null
  notice.value = () => changed
    ? t('Return received at this relay point.', 'Retour reçu à ce point relais.')
    : t('This return already has a receipt at this relay point.', 'La réception de ce retour est déjà enregistrée à ce point relais.')
  if (!changed) return
  if (!received.value.some(row => row.id === record.id)) received.value = [record, ...received.value]
  void refreshList(true)
  emit('changed')
}

function receiptUnconfirmed() {
  error.value = () => t('Receipt could not be confirmed. Check the return before retrying.',
    'La réception reste à confirmer. Vérifiez le retour avant de réessayer.')
}

async function completeReceipt(intent: Receipt, mode: 'submit' | 'retry' | 'verify') {
  if (props.disabled || busy.value || intent.body.relayPointId !== props.siteId) return
  const version = generation
  const siteId = intent.body.relayPointId
  busy.value = true
  working = true
  emit('working', true)
  error.value = null
  notice.value = null
  try {
    const current = await readReturn(intent.returnId)
    if (version !== generation || props.disabled) return
    if (hasReceipt(current, siteId)) { confirmReceipt(current, mode !== 'submit'); return }
    showReturn(current, siteId)
    if (!canReceive(current, siteId)) {
      pending.value = null
      resetProof()
      return
    }
    if (mode === 'verify') {
      notice.value = () => t('Receipt is not recorded yet. Retry the same receipt when ready.',
        'La réception n’est pas encore enregistrée. Réessayez avec les mêmes informations.')
      return
    }

    pending.value = intent
    resetProof()
    try {
      await props.request<unknown>(`${returnPath(intent.returnId)}/relay-dropoff`, true, 'POST', intent.body)
    } catch (failure) {
      if (version !== generation) return
      if (failure instanceof AdminRequestError && failure.code === 'invalid_return_pin') {
        pending.value = null
        error.value = () => appendRequestId(t('The return PIN is incorrect. Check the code with the customer.',
          'Le code du retour est incorrect. Vérifiez-le avec le client.'), failure)
        return
      }
      if (failure instanceof AdminRequestError && failure.status !== undefined && failure.status >= 400 &&
          failure.status < 500 && !isTemporaryAdminFailure(failure)) {
        pending.value = null
        error.value = () => displayAdminError(failure,
          t('Receipt was refused. Check the return and relay point before trying again.',
            'La réception a été refusée. Vérifiez le retour et le point relais avant de réessayer.'))
        return
      }
      // A lost response can follow a committed receipt. Check the exact return before allowing a retry.
    }
    const recorded = await readReturn(intent.returnId)
    if (version !== generation) return
    if (hasReceipt(recorded, siteId)) { confirmReceipt(recorded, true); return }
    showReturn(recorded, siteId)
    if (canReceive(recorded, siteId)) receiptUnconfirmed()
    else pending.value = null
  } catch (failure) {
    if (version !== generation) return
    if (pending.value) receiptUnconfirmed()
    else error.value = () => displayAdminError(failure,
      t('Could not verify the return before recording receipt.', 'Impossible de vérifier le retour avant d’enregistrer la réception.'))
  } finally {
    if (version === generation) {
      busy.value = false
      working = false
      emit('working', false)
    }
  }
}

function submitReceipt() {
  if (busy.value || props.disabled || !intakeReady.value || !selected.value || pending.value || !physicalReceipt.value || !validPin(pin.value)) return
  const metadata = note.value.trim()
  if (metadata.includes(pin.value)) {
    error.value = () => t('Remove the return PIN from the receipt note.', 'Retirez le code du retour de la note de réception.')
    return
  }
  if (metadata.length > 1000) {
    error.value = () => t('Limit the note to 1,000 characters.', 'Limitez la note à 1 000 caractères.')
    return
  }
  const body = Object.freeze({ relayPointId: props.siteId, rawReturnPin: pin.value,
    idempotencyKey: crypto.randomUUID(), ...(metadata ? { metadata } : {}) })
  void completeReceipt({ returnId: selected.value.id, body }, 'submit')
}

function handlePending(mode: 'retry' | 'verify') {
  if (pending.value) void completeReceipt(pending.value, mode)
}

watch(lookupId, id => {
  if (id !== selected.value?.id) {
    selected.value = null
    resetProof()
    error.value = null
    notice.value = null
  }
})
watch(() => props.siteId, () => {
  generation++
  if (working) emit('working', false)
  working = false
  busy.value = false
  listBusy.value = false
  pending.value = null
  received.value = []
  listError.value = null
  clearCase()
  void refreshList()
}, { immediate: true })
onBeforeUnmount(() => {
  generation++
  pending.value = null
  resetProof()
  if (working) emit('working', false)
})
</script>

<template>
  <section class="relay-customer-returns" :aria-label="t('Customer returns', 'Retours clients')">
    <article class="panel">
      <h3>{{ t('Receive a customer return', 'Réceptionner un retour client') }}</h3>
      <p>{{ siteName }}</p>
      <form class="return-lookup" @submit.prevent="findReturn">
        <div>
          <label for="relay-return-reference">{{ t('Return reference', 'Référence du retour') }}</label>
          <AdminReferenceInput v-model="lookupId" input-id="relay-return-reference" :field="returnField" :request="request" :load-choices="false" :disabled="disabled || busy || !!pending" />
        </div>
        <button type="submit" class="secondary" :disabled="disabled || busy || !!pending || !lookupId">{{ t('Find return', 'Rechercher le retour') }}</button>
      </form>
      <p v-if="busy" role="status">{{ t('Checking the return…', 'Vérification du retour…') }}</p>
      <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
      <p v-if="notice" role="status">{{ notice() }}</p>
      <div v-if="selected" class="return-preview">
        <strong>
          <CopyableReference :reference="referenceText(selected, 'id', '')" :label="t('Copy return reference', 'Copier la référence du retour')" plain>
            <template #empty>{{ referenceText(selected) }}</template>
          </CopyableReference>
          · {{ label(selected.status) }}
        </strong>
        <p v-if="selected.orderId">
          {{ t('Order', 'Commande') }}
          <CopyableReference :reference="referenceText(selected, 'orderId', '')" :label="t('Copy order reference', 'Copier la référence de la commande')" plain>
            <template #empty>{{ referenceText(selected, 'orderId') }}</template>
          </CopyableReference>
        </p>
      </div>
      <div v-if="pending" class="return-pending">
        <button class="secondary" type="button" :disabled="disabled || busy" @click="handlePending('verify')">{{ t('Check receipt', 'Vérifier la réception') }}</button>
        <button class="secondary" type="button" :disabled="disabled || busy" @click="handlePending('retry')">{{ t('Retry receipt', 'Réessayer la réception') }}</button>
      </div>
      <form v-else-if="intakeReady" class="return-proof" @submit.prevent="submitReceipt">
        <label>{{ t('Return PIN', 'Code du retour') }}
          <input v-model="pin" name="returnPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required
            autocomplete="off" :disabled="disabled || busy" />
        </label>
        <label>{{ t('Receipt note (optional)', 'Note de réception (facultative)') }}
          <textarea v-model="note" name="receiptNote" maxlength="1000" rows="2" autocomplete="off" :disabled="disabled || busy" />
        </label>
        <label class="return-check">
          <input v-model="physicalReceipt" name="physicalReceipt" type="checkbox" required :disabled="disabled || busy" />
          {{ t('I have received the package at this relay point', 'J’ai reçu le colis à ce point relais') }}
        </label>
        <button type="submit" :disabled="disabled || busy || !physicalReceipt || !validPin(pin)">{{ t('Record return receipt', 'Enregistrer la réception du retour') }}</button>
      </form>
    </article>
    <article class="panel">
      <div class="panel-heading">
        <h3>{{ t('Returns received here', 'Retours reçus à ce point relais') }}</h3>
        <button class="secondary" type="button" :disabled="listBusy" @click="refreshList()">{{ t('Refresh returns', 'Actualiser les retours') }}</button>
      </div>
      <p v-if="listBusy && !received.length" role="status">{{ t('Loading received returns…', 'Chargement des retours reçus…') }}</p>
      <p v-if="listError" class="error-text" role="alert">{{ listError() }}</p>
      <p v-if="!received.length && !listBusy && !listError" role="status">{{ t('No customer returns received here yet.', 'Aucun retour client reçu à ce point relais.') }}</p>
      <ul v-if="received.length" class="received-returns">
        <li v-for="record in received" :key="record.id">
          <strong>{{ referenceText(record) }}</strong>
          <span>{{ label(record.status) }}</span>
          <time v-if="record.droppedAt" :datetime="record.droppedAt">{{ formatAdminDateTime(record.droppedAt) }}</time>
        </li>
      </ul>
    </article>
  </section>
</template>

<style scoped>
.relay-customer-returns, .return-proof {
  display: grid;
  gap: 1rem;
}
.return-lookup, .return-pending {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: flex-start;
}
.return-lookup > div {
  inline-size: min(100%, 22rem);
}
.return-lookup > button {
  margin-block-start: 1.4rem;
}
.return-proof {
  margin-block-start: 0.75rem;
  max-inline-size: 30rem;
}
.return-proof label {
  display: grid;
  gap: 0.375rem;
}
.return-proof .return-check {
  display: flex;
  align-items: center;
}
.return-check input {
  inline-size: auto;
  min-block-size: auto;
}
.return-proof button {
  justify-self: start;
}
.return-preview {
  margin-block: 0.75rem;
}
.return-preview p {
  margin-block: 0.25rem;
}
.received-returns {
  list-style: none;
  padding: 0;
  margin: 0;
}
.received-returns li {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  border-top: 1px solid var(--line);
  padding-block: 0.75rem;
}
.received-returns time {
  color: var(--muted);
}
</style>
