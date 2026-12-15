<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import { AdminDisplayError, AdminRequestError, appendRequestId, displayAdminError, isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { referenceSearchQuery, referenceText } from './adminReferences'
import type { AdminControlRequest } from './adminControls'
import CopyableReference from './CopyableReference.vue'

type Mode = 'pickup' | 'seller-return'
type Parcel = {
  id: string
  relayPointId: string
  orderId?: string | null
  status: string
  pickedUpAt?: string | null
  collectedAt?: string | null
  custody?: { reviewDue?: boolean; reviewDueAt?: string } | null
  riderPickup?: { customerReleaseBlocked?: boolean } | null
  history?: { id?: string | null; type: string }[]
}
type MutationKeys = { eventId: string; idempotencyKey: string }
type PendingAction = { parcelId: string; siteId: string } & (
  { mode: 'pickup'; body: MutationKeys & { relayPointId: string; rawNumericCode: string | null; rawQrNonce: string | null; identityDocumentMatched: true } }
  | { mode: 'seller-return'; body: MutationKeys & { metadata: string } }
)

const props = defineProps<{
  siteId: string
  siteName: string
  canReturnToSeller: boolean
  request: AdminControlRequest
  mode: Mode
  disabled?: boolean
}>()
const emit = defineEmits<{ changed: []; working: [busy: boolean] }>()
const headingId = useId()
const methodName = useId()
const detailHeading = ref<HTMLElement>()
const rows = shallowRef<Parcel[]>([])
const selected = shallowRef<Parcel>()
const selectedOrderReference = computed(() => referenceText(selected.value, 'orderId', ''))
const pending = shallowRef<PendingAction>()
const readBusy = ref(false)
const writeBusy = ref(false)
const loaded = ref(false)
const failureText = shallowRef<() => string>()
const notice = ref<'pickup' | 'seller-return'>()
const credentialExpiry = ref('')
const search = ref('')
const method = ref<'numeric' | 'qr'>('numeric')
const pickupCode = ref('')
const qrProof = ref('')
const identityMatched = ref(false)
const returnNote = ref('')
const returnConfirmed = ref(false)
let context = 0

const parcelStatuses: Readonly<Record<string, readonly [string, string]>> = {
  Created: ['Awaiting deposit', 'En attente de dépôt'],
  Deposited: ['At relay point', 'Au point relais'],
  PickedUp: ['Picked up by customer', 'Retiré par le client'],
  CollectedBySequo: ['Collected by Sequo', 'Collecté par Sequo'],
  CollectedByCourier: ['Handed to rider', 'Remis au livreur'],
  Delayed: ['Overdue', 'En retard'],
  ReturnToSellerReview: ['Return due for review', 'Retour à examiner'],
  ReturnedToSeller: ['Returned to merchant', 'Retourné au commerçant'],
  Problem: ['Problem reported', 'Incident signalé'],
}
const actionErrors: Readonly<Record<string, readonly [string, string]>> = {
  invalid_pickup_credential: ['The pickup code or QR did not match. Ask the customer to check the code in their app.', 'Le code ou le QR ne correspond pas. Demandez au client de vérifier le code dans son application.'],
  pickup_code_expired: ['This pickup code has expired. Prepare a new code and ask the customer to refresh their app.', 'Ce code de retrait a expiré. Préparez un nouveau code et demandez au client d’actualiser son application.'],
  pickup_code_not_found: ['No pickup code is available. Prepare one for the customer.', 'Aucun code de retrait n’est disponible. Préparez-en un pour le client.'],
  pickup_code_already_used: ['This pickup code has already been used. Refresh the parcel status.', 'Ce code de retrait a déjà été utilisé. Actualisez le statut du colis.'],
  pickup_code_parcel_mismatch: ['The code belongs to a different parcel. Check the parcel reference.', 'Le code correspond à un autre colis. Vérifiez la référence du colis.'],
  pickup_attempts_exhausted: ['The code is locked after several attempts. Prepare a new code for the customer.', 'Le code est bloqué après plusieurs tentatives. Préparez un nouveau code pour le client.'],
  identity_check_failed: ['Confirm the recipient’s identity before handing over the parcel.', 'Vérifiez l’identité du destinataire avant de remettre le colis.'],
  parcel_not_releasable: ['This parcel is no longer available for pickup. Refresh its status.', 'Ce colis n’est plus disponible pour le retrait. Actualisez son statut.'],
  return_review_required: ['This parcel is not due for return. Refresh its status.', 'Ce colis n’est pas encore à retourner. Actualisez son statut.'],
  parcel_reserved_for_rider: ['This parcel is reserved for a rider. Refresh its status.', 'Ce colis est réservé à un livreur. Actualisez son statut.'],
  relay_retry_conflict: ['The saved action differs from this attempt. Refresh the parcel and check its status.', 'L’action enregistrée diffère de cette tentative. Actualisez le colis et vérifiez son statut.'],
}

const busy = computed(() => readBusy.value || writeBusy.value)
const controlsDisabled = computed(() => Boolean(props.disabled) || busy.value)
const pickupReady = computed(() => canHandOff(selected.value))
const sellerReturnReady = computed(() => props.canReturnToSeller && canHandOff(selected.value) && selected.value?.custody?.reviewDue === true)
const validProof = computed(() => method.value === 'numeric'
  ? /^\d{6}$/.test(pickupCode.value.trim())
  : qrProof.value.trim().length >= 16 && qrProof.value.trim().length <= 256 && !hasControlCharacters(qrProof.value.trim()))
const validNote = computed(() => {
  const value = returnNote.value.trim()
  return value.length > 0 && value.length <= 2000 && !hasControlCharacters(value)
})
const visibleParcels = computed(() => {
  const query = referenceSearchQuery(search.value)
  return rows.value.filter(parcel =>
    (awaitingPickup(parcel) || parcel.id === selected.value?.id) &&
    (!query || [parcelReference(parcel), referenceText(parcel, 'orderId')]
      .some(reference => referenceSearchQuery(reference).includes(query))),
  )
})

function hasControlCharacters(value: string) {
  return /[\x00-\x1f\x7f-\x9f]/.test(value)
}
function awaitingPickup(parcel: Parcel) {
  return ['Deposited', 'Delayed', 'ReturnToSellerReview'].includes(parcel.status)
    && !parcel.pickedUpAt && !parcel.collectedAt
}
function canHandOff(parcel?: Parcel) {
  return Boolean(parcel && awaitingPickup(parcel) && parcel.riderPickup?.customerReleaseBlocked !== true)
}
function parcelReference(parcel: Parcel) {
  return referenceText(parcel, 'parcelId', t('Parcel reference unavailable', 'Référence du colis indisponible'))
}
function statusLabel(status: string) {
  return Object.hasOwn(parcelStatuses, status) ? t(...parcelStatuses[status]!) : t('Status unavailable', 'Statut indisponible')
}
function date(value: string | undefined) {
  return value && Number.isFinite(Date.parse(value)) ? formatAdminDateTime(value) : '—'
}
function current(version: number) {
  return version === context
}
function readMessage(cause: unknown) {
  return displayAdminError(cause, t('Could not load parcels for this relay point. Try again.', 'Impossible de charger les colis de ce point relais. Réessayez.'))
}
function writeMessage(cause: unknown) {
  const key = cause instanceof AdminRequestError ? cause.code : undefined
  if (key && Object.hasOwn(actionErrors, key)) return appendRequestId(t(...actionErrors[key]!), cause)
  return displayAdminError(cause, t('The action could not be confirmed. Refresh the parcel before trying again.', 'Impossible de confirmer l’action. Actualisez le colis avant de réessayer.'))
}
function matchesParcel(value: unknown, siteId: string): value is Parcel {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<Parcel>
  return typeof row.id === 'string' && row.id.trim().length > 0 && row.relayPointId === siteId && typeof row.status === 'string'
}
function scopeError() {
  return new AdminDisplayError('The parcel records did not match this relay point. Refresh before continuing.', 'Les colis reçus ne correspondent pas à ce point relais. Actualisez avant de continuer.')
}
function parcelPath(id: string) {
  return `/api/relay/parcels/${encodeURIComponent(id)}`
}
function clearProof() {
  pickupCode.value = ''
  qrProof.value = ''
  identityMatched.value = false
  returnNote.value = ''
  returnConfirmed.value = false
}
function clearFeedback() {
  failureText.value = undefined
  notice.value = undefined
}
function setSelected(parcel: Parcel) {
  selected.value = parcel
  rows.value = rows.value.map(row => row.id === parcel.id ? parcel : row)
  if (!canHandOff(parcel)) credentialExpiry.value = ''
}
function confirmed(action: PendingAction, parcel: Parcel) {
  const status = action.mode === 'pickup' ? 'PickedUp' : 'ReturnedToSeller'
  const event = action.mode === 'pickup' ? 'RelayRelease' : 'ReturnDropoff'
  return parcel.status === status && Array.isArray(parcel.history)
    && parcel.history.some(entry => entry?.id === action.body.eventId && entry.type === event)
}
function complete(action: PendingAction, parcel: Parcel) {
  setSelected(parcel)
  pending.value = undefined
  clearProof()
  failureText.value = undefined
  notice.value = action.mode
  emit('changed')
}
function reconcile(parcel: Parcel) {
  const action = pending.value
  if (action && confirmed(action, parcel)) {
    complete(action, parcel)
    return
  }
  setSelected(parcel)
  if (action && (!canHandOff(parcel) || (action.mode === 'seller-return' && parcel.custody?.reviewDue !== true))) {
    pending.value = undefined
    clearProof()
    failureText.value = () => t('The parcel is no longer available for this handoff. Check the current status.', 'Ce colis n’est plus disponible pour cette remise. Vérifiez son statut actuel.')
  }
}
async function readParcel(id: string, siteId: string) {
  const data = await props.request<unknown>(`${parcelPath(id)}?relayPointId=${encodeURIComponent(siteId)}`)
  if (!matchesParcel(data, siteId) || data.id !== id) throw scopeError()
  return data
}
async function refresh() {
  if (!props.siteId || controlsDisabled.value) return
  const siteId = props.siteId
  const version = context
  const selectedId = selected.value?.id
  readBusy.value = true
  clearFeedback()
  try {
    const data = await props.request<unknown>(`/api/relay/parcels?relayPointId=${encodeURIComponent(siteId)}`)
    if (!current(version)) return
    if (!Array.isArray(data) || !data.every(row => matchesParcel(row, siteId))
      || new Set(data.map(row => row.id)).size !== data.length) throw scopeError()
    rows.value = data
    loaded.value = true
    if (!selectedId) return
    const parcel = await readParcel(selectedId, siteId)
    if (!current(version)) return
    reconcile(parcel)
  } catch (cause) {
    if (!current(version)) return
    failureText.value = () => readMessage(cause)
    if (!pending.value) {
      selected.value = undefined
      clearProof()
      credentialExpiry.value = ''
    }
  } finally {
    if (current(version)) readBusy.value = false
  }
}
async function openParcel(id: string) {
  if (controlsDisabled.value || pending.value) return
  const version = context
  readBusy.value = true
  selected.value = undefined
  clearFeedback()
  clearProof()
  credentialExpiry.value = ''
  try {
    const parcel = await readParcel(id, props.siteId)
    if (!current(version)) return
    setSelected(parcel)
    void nextTick(() => detailHeading.value?.focus())
  } catch (cause) {
    if (current(version)) failureText.value = () => readMessage(cause)
  } finally {
    if (current(version)) readBusy.value = false
  }
}
function beginWrite() {
  writeBusy.value = true
  clearFeedback()
  emit('working', true)
}
function finishWrite(version: number) {
  if (!current(version)) return
  writeBusy.value = false
  emit('working', false)
}
async function preparePickup() {
  const parcel = selected.value
  if (!parcel || !pickupReady.value || !parcel.orderId || controlsDisabled.value || pending.value) return
  const version = context
  beginWrite()
  credentialExpiry.value = ''
  try {
    const response = await props.request<{ expiresAt?: string }>(`${parcelPath(parcel.id)}/pickup-credential`, true, 'POST', {})
    if (!current(version)) return
    if (typeof response?.expiresAt !== 'string' || !Number.isFinite(Date.parse(response.expiresAt))) {
      throw new AdminDisplayError('Could not confirm when the pickup code expires. Check the customer app.', 'Impossible de confirmer la date d’expiration du code. Vérifiez l’application du client.')
    }
    credentialExpiry.value = response.expiresAt
    clearProof()
  } catch (cause) {
    if (current(version)) failureText.value = () => writeMessage(cause)
  } finally {
    finishWrite(version)
  }
}
function startHandoff() {
  const parcel = selected.value
  if (!parcel || controlsDisabled.value || pending.value) return
  const mode = props.mode
  const keys = { eventId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() }
  const scope = { parcelId: parcel.id, siteId: props.siteId }
  if (mode === 'pickup') {
    if (!pickupReady.value || !identityMatched.value || !validProof.value) return
    pending.value = {
      ...scope, mode,
      body: {
        ...keys, relayPointId: scope.siteId, identityDocumentMatched: true,
        rawNumericCode: method.value === 'numeric' ? pickupCode.value.trim() : null,
        rawQrNonce: method.value === 'qr' ? qrProof.value.trim() : null,
      },
    }
  } else {
    if (!sellerReturnReady.value || !returnConfirmed.value || !validNote.value) return
    pending.value = { ...scope, mode, body: { ...keys, metadata: returnNote.value.trim() } }
  }
  clearProof()
  void submitPending()
}
async function submitPending() {
  const action = pending.value
  if (!action || action.siteId !== props.siteId || action.mode !== props.mode || controlsDisabled.value) return
  const version = context
  const endpoint = action.mode === 'pickup' ? 'release' : 'return-to-seller'
  const status = action.mode === 'pickup' ? 'PickedUp' : 'ReturnedToSeller'
  beginWrite()
  try {
    const response = await props.request<{ parcel?: unknown; eventId?: unknown }>(
      `${parcelPath(action.parcelId)}/${endpoint}`, true, 'POST', action.body,
    )
    if (!current(version)) return
    const parcel = response?.parcel
    if (response?.eventId === action.body.eventId && matchesParcel(parcel, action.siteId)
      && parcel.id === action.parcelId && parcel.status === status) {
      complete(action, parcel)
    } else {
      const currentParcel = await readParcel(action.parcelId, action.siteId)
      if (!current(version)) return
      reconcile(currentParcel)
      if (pending.value) failureText.value = () => t('The handoff is not confirmed. Refresh the parcel or retry the same action.', 'La remise n’est pas confirmée. Actualisez le colis ou réessayez la même action.')
    }
  } catch (cause) {
    if (!current(version)) return
    // A definitive rejection lets the operator correct the proof. A failed
    // confirmation or network call keeps the exact intent until read back or retried.
    if (cause instanceof AdminRequestError && !isTemporaryAdminFailure(cause)) pending.value = undefined
    failureText.value = () => writeMessage(cause)
  } finally {
    finishWrite(version)
  }
}
watch(method, () => {
  pickupCode.value = ''
  qrProof.value = ''
  identityMatched.value = false
})
watch(() => [props.siteId, props.mode], () => {
  context++
  if (writeBusy.value) emit('working', false)
  readBusy.value = false
  writeBusy.value = false
  rows.value = []
  selected.value = undefined
  pending.value = undefined
  loaded.value = false
  credentialExpiry.value = ''
  search.value = ''
  clearProof()
  clearFeedback()
  void refresh()
}, { immediate: true })
watch(() => props.disabled, disabled => {
  if (!disabled && !loaded.value && !failureText.value) void refresh()
})
onUnmounted(() => {
  context++
  if (writeBusy.value) emit('working', false)
  pending.value = undefined
  clearProof()
})
</script>

<template>
  <section class="relay-parcel-handoff panel" :aria-labelledby="headingId">
    <div class="panel-heading">
      <div>
        <h2 :id="headingId">{{ mode === 'pickup' ? t('Customer pickup', 'Retrait client') : t('Return to merchant', 'Retour au commerçant') }}</h2>
        <p>{{ siteName }}</p>
      </div>
      <button class="secondary" type="button" :disabled="controlsDisabled" @click="refresh">
        {{ t('Refresh parcels', 'Actualiser les colis') }}
      </button>
    </div>

    <p v-if="readBusy" role="status">{{ t('Loading parcels…', 'Chargement des colis…') }}</p>
    <p v-if="writeBusy" role="status">{{ t('Recording the action…', 'Enregistrement de l’action…') }}</p>
    <p v-if="failureText" class="error-text" role="alert">{{ failureText() }}</p>
    <p v-if="notice" role="status">
      {{ notice === 'pickup' ? t('Customer pickup recorded.', 'Retrait client enregistré.') : t('Return to the merchant recorded.', 'Retour au commerçant enregistré.') }}
    </p>

    <div v-if="visibleParcels.length || search" class="handoff-directory">
      <label>{{ t('Search by parcel or order reference', 'Rechercher par référence de colis ou de commande') }}
        <input v-model="search" type="search" :disabled="Boolean(pending)" />
      </label>
      <div v-if="visibleParcels.length" class="resource-table-wrap">
        <table class="resource-table" :aria-label="t('Parcels at this relay point', 'Colis de ce point relais')">
          <thead><tr>
            <th scope="col">{{ t('Parcel', 'Colis') }}</th>
            <th scope="col">{{ t('Order', 'Commande') }}</th>
            <th scope="col">{{ t('Status', 'Statut') }}</th>
            <th scope="col"><span class="sr-only">{{ t('Actions', 'Actions') }}</span></th>
          </tr></thead>
          <tbody>
            <tr v-for="parcel in visibleParcels" :key="parcel.id" :class="{ 'row-selected': selected?.id === parcel.id }">
              <th scope="row">{{ parcelReference(parcel) }}</th>
              <td>{{ referenceText(parcel, 'orderId') }}</td>
              <td>
                {{ statusLabel(parcel.status) }}
                <small v-if="parcel.riderPickup?.customerReleaseBlocked">{{ t('Reserved for a rider', 'Réservé à un livreur') }}</small>
              </td>
              <td>
                <button class="text-button" type="button" :disabled="controlsDisabled || Boolean(pending)"
                  :aria-label="t(`Open parcel ${parcelReference(parcel)}`, `Ouvrir le colis ${parcelReference(parcel)}`)"
                  :aria-current="selected?.id === parcel.id ? 'true' : undefined" @click="openParcel(parcel.id)">
                  {{ t('Open parcel', 'Ouvrir le colis') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p v-if="loaded && !readBusy && !visibleParcels.length" role="status">
      {{ search ? t('No parcels match this reference.', 'Aucun colis ne correspond à cette référence.') : t('No parcels are awaiting handoff at this relay point.', 'Aucun colis n’est en attente de remise à ce point relais.') }}
    </p>

    <section v-if="selected" class="handoff-detail">
      <h3 ref="detailHeading" tabindex="-1">
        <CopyableReference :reference="referenceText(selected, 'parcelId', '')" :label="t('Copy parcel reference', 'Copier la référence du colis')" plain>
          <template #empty>{{ parcelReference(selected) }}</template>
        </CopyableReference>
        · {{ statusLabel(selected.status) }}
      </h3>
      <p v-if="selectedOrderReference && selectedOrderReference !== '—'">
        {{ t('Order', 'Commande') }}
        <CopyableReference :reference="selectedOrderReference" :label="t('Copy order reference', 'Copier la référence de la commande')" plain />
      </p>
      <p v-if="selected.riderPickup?.customerReleaseBlocked">{{ t('This parcel is reserved for an assigned rider.', 'Ce colis est réservé à un livreur affecté.') }}</p>

      <div v-if="pending" class="handoff-retry">
        <p>{{ t('Check the parcel status before changing the proof. A retry sends the same action.', 'Vérifiez le statut du colis avant de changer le justificatif. La relance envoie la même action.') }}</p>
        <button type="button" :disabled="controlsDisabled || (mode === 'seller-return' && !canReturnToSeller)" @click="submitPending">
          {{ t('Retry same action', 'Réessayer la même action') }}
        </button>
      </div>

      <template v-else-if="mode === 'pickup' && pickupReady">
        <div v-if="selected.orderId" class="credential-prepare">
          <button class="secondary" type="button" :disabled="controlsDisabled" @click="preparePickup">
            {{ t('Prepare pickup code', 'Préparer le code de retrait') }}
          </button>
          <p v-if="credentialExpiry" role="status">
            {{ t('The code is available in the customer app. Expires', 'Le code est disponible dans l’application du client. Date d’expiration') }} {{ date(credentialExpiry) }}.
          </p>
        </div>

        <form class="relay-pickup-form" @submit.prevent="startHandoff">
          <fieldset :disabled="controlsDisabled">
            <legend>{{ t('Pickup proof', 'Justificatif de retrait') }}</legend>
            <div class="handoff-methods">
              <label><input v-model="method" type="radio" :name="methodName" value="numeric" /> {{ t('Numeric code', 'Code numérique') }}</label>
              <label><input v-model="method" type="radio" :name="methodName" value="qr" /> {{ t('QR code', 'Code QR') }}</label>
            </div>
            <label v-if="method === 'numeric'" class="handoff-field">
              {{ t('Six-digit pickup code', 'Code de retrait à six chiffres') }}
              <input v-model="pickupCode" name="pickupCode" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required />
            </label>
            <label v-else class="handoff-field">
              {{ t('Scan or paste the decoded QR text', 'Scannez ou collez le texte décodé du QR') }}
              <input v-model="qrProof" name="qrProof" type="password" maxlength="256" autocomplete="off" required @keydown.enter.prevent />
            </label>
            <label class="handoff-check"><input v-model="identityMatched" name="identityMatched" type="checkbox" required />
              {{ t('I checked that the recipient’s identity document matches.', 'J’ai vérifié que la pièce d’identité correspond au destinataire.') }}
            </label>
            <button type="submit" :disabled="controlsDisabled || !identityMatched || !validProof">
              {{ t('Confirm customer pickup', 'Confirmer le retrait client') }}
            </button>
          </fieldset>
        </form>
      </template>

      <template v-else-if="mode === 'seller-return' && pickupReady">
        <p v-if="!canReturnToSeller">{{ t('Your account cannot record returns to the merchant.', 'Votre compte ne permet pas d’enregistrer un retour au commerçant.') }}</p>
        <p v-else-if="!selected.custody?.reviewDue">
          {{ t('This parcel is not yet due for return review.', 'Le délai d’examen pour le retour de ce colis n’est pas encore atteint.') }}
          <template v-if="selected.custody?.reviewDueAt">{{ date(selected.custody.reviewDueAt) }}</template>
        </p>
        <form v-else class="relay-seller-return-form" @submit.prevent="startHandoff">
          <fieldset :disabled="controlsDisabled">
            <legend>{{ t('Physical handoff to the merchant', 'Remise physique au commerçant') }}</legend>
            <label class="handoff-field">{{ t('Handoff note', 'Note de remise') }}
              <textarea v-model="returnNote" name="returnNote" rows="2" maxlength="2000" required />
            </label>
            <label class="handoff-check"><input v-model="returnConfirmed" name="returnConfirmed" type="checkbox" required />
              {{ t('I handed the parcel to the merchant.', 'J’ai remis le colis au commerçant.') }}
            </label>
            <button type="submit" :disabled="controlsDisabled || !sellerReturnReady || !returnConfirmed || !validNote">
              {{ t('Confirm return to merchant', 'Confirmer le retour au commerçant') }}
            </button>
          </fieldset>
        </form>
      </template>
    </section>
  </section>
</template>

<style scoped>
.handoff-directory { display: grid; gap: .75rem; }
.handoff-directory > label { max-width: 24rem; }
.handoff-detail { margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--line); }
.handoff-methods { display: flex; flex-wrap: wrap; gap: .5rem 1rem; }
.handoff-check, .handoff-methods label { display: flex; align-items: flex-start; gap: .5rem; }
.handoff-field { display: grid; gap: .25rem; max-width: 28rem; }
.handoff-detail fieldset { display: grid; justify-items: start; gap: .75rem; border: 0; padding: 0; margin: .75rem 0 0; }
.handoff-detail legend { font-weight: 600; margin-bottom: .5rem; }
.credential-prepare { margin-bottom: .75rem; }
</style>
