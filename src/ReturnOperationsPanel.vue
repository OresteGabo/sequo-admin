<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import CopyableReference from "./CopyableReference.vue";
import { hasAdminRole } from './adminPermissions'
import AdminReferenceInput from './AdminReferenceInput.vue'
import AdminRecordHistory, { type AdminHistoryEntry } from './AdminRecordHistory.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { refundInstructionConfirmed, refundInstructionState } from './refundInstructionState'
import { awaitsReturnInspection, nextReturnAction, returnTimeline, type ReturnAction, type ReturnHistoryEvent } from './returnWorkflow'

type Request = import('./adminControls').AdminControlRequest
type ReturnRecord = {
  id: string; orderId: string; customerId: string; status: string; reason: string
  requestedAt: string; requestedRefundCfa: number; relayPointId: string | null; droppedAt: string | null
  receivedBySequoAt: string | null; receivingOperatorId: string | null; conditionAssessment: string | null
  responsibility: string | null; refundAmountCfa: number | null; updatedAt: string
  collectedBySequoAt?: string | null; collectingOperatorId?: string | null; collectionMetadata?: string | null
  inspectionDecision?: 'ACCEPTED' | 'REJECTED' | null; inspectedAt?: string | null; inspectingOperatorId?: string | null
  refundInstruction?: { id: string; amountCfa: number; currency: string; requestedAt: string; requestedByUserId: string | null; status: string; paymentStatus: string } | null
  refundDeadlineState?: string; refundDueAt?: string | null; refundInstructionState?: string | null; history?: ReturnHistoryEvent[]
  receiptResponsibility?: string | null
}
type Intent = { returnId: string; action: ReturnAction; body: Record<string, string | number>; acknowledged: boolean }
const props = defineProps<{ request: Request; actorId: string; roles: readonly string[]; initialReturnId?: string; initialQueue?: 'inspection' }>()
const storageKey = `sequo_return_pending:${props.actorId}`
const statuses = ['Requested', 'AwaitingRelayDropoff', 'DroppedAtRelay', 'CollectedBySequo', 'ReceivedBySequo', 'RefundPending', 'Rejected']
const filter = ref<string>(props.initialQueue ?? 'ALL')
const loadedFilter = ref<string | null>(null)
const rows = ref<ReturnRecord[]>([])
const selected = ref<ReturnRecord | null>(null)
const lookupId = ref('')
const collectionNote = ref('')
const conditionAssessment = ref('')
const responsibility = ref('')
const inspectionDecision = ref('')
const inspectionAssessment = ref('')
const inspectionResponsibility = ref('')
const refundAmount = ref('')
const busy = ref(false)
const stale = ref(true)
const error = ref<(() => string) | null>(null)
const notice = ref<(() => string) | null>(null)
const failedReturnId = ref('')
const mayRevise = ref(false)
const pending = ref<Intent | null>(restoreIntent())
const canOperate = computed(() => hasAdminRole(props.roles, 'ADMIN'))
const nextAction = computed(() => selected.value ? nextReturnAction(selected.value, canOperate.value) : null)
const actionOpen = ref(false)
const caseHeading = ref<HTMLElement | null>(null)
const queueHeading = ref<HTMLElement | null>(null)
watch(nextAction, () => { actionOpen.value = false })
let refreshQueueAfterLoad = false
watch(() => props.initialQueue, value => {
  filter.value = value ?? 'ALL'
  if (busy.value) refreshQueueAfterLoad = true
  else refresh()
})
let disposed = false
onUnmounted(() => { disposed = true })
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : '—'
const money = (value: number) => `${value.toLocaleString(t('en-US', 'fr-FR'))} CFA`
const returnLabels: Record<string, readonly [string, string]> = {
  Requested: ['Requested', 'Demandé'], REQUESTED: ['Requested', 'Demandé'],
  AwaitingRelayDropoff: ['Awaiting relay drop-off', 'En attente de dépôt au point relais'],
  DroppedAtRelay: ['Dropped off at relay', 'Déposé au point relais'],
  CollectedBySequo: ['Collected by Sequo', 'Collecté par Sequo'], ReceivedBySequo: ['Received by Sequo', 'Reçu par Sequo'],
  RefundPending: ['Refund pending', 'Remboursement en attente'], Rejected: ['Declined', 'Refusé'],
  REJECTED: ['Rejected', 'Refusé'], ACCEPTED: ['Accepted', 'Accepté'],
  Merchant: ['Merchant', 'Commerçant'], Courier: ['Rider', 'Livreur'], Sequo: ['Sequo', 'Sequo'],
  PENDING: ['Pending', 'En attente'], NOT_SUBMITTED: ['Not sent', 'Non transmis'],
  SENT_TO_PROVIDER: ['Sent to provider', 'Transmis au prestataire'],
  UNCONFIRMED: ['Awaiting confirmation', 'En attente de confirmation'], PAID: ['Paid', 'Versé'], CONFIRMED: ['Confirmed', 'Confirmé'], FAILED: ['Failed', 'Échec'],
}
const frenchActions: Record<ReturnAction, string> = { collection: 'de collecte', receipt: 'de réception', inspection: 'd’inspection', refund: 'de remboursement' }
function label(value: string) {
  return Object.hasOwn(returnLabels, value) ? t(...returnLabels[value]!) : t('Unavailable', 'Indisponible')
}
function actionLabel(action: ReturnAction) {
  switch (action) {
    case 'collection': return t('Record collection', 'Enregistrer la collecte')
    case 'receipt': return t('Confirm physical receipt', 'Confirmer la réception physique')
    case 'inspection': return t('Record condition inspection', 'Enregistrer l’inspection')
    case 'refund': return t('Record refund instruction', 'Enregistrer l’instruction de remboursement')
  }
}
function eventLabel(action: string) {
  switch (action) {
    case 'RETURN_REQUESTED': return t('Return requested', 'Demande de retour')
    case 'RELAY_DROPOFF': return t('Dropped off at relay', 'Dépôt au point relais')
    case 'SEQUO_COLLECTION': return t('Collected by SEQUO', 'Collecte par SEQUO')
    case 'PHYSICAL_RECEIPT': return t('Received by SEQUO', 'Réception par SEQUO')
    case 'CONDITION_INSPECTION': return t('Condition inspected', 'État inspecté')
    case 'REFUND_INSTRUCTION': return t('Refund instruction recorded', 'Instruction de remboursement enregistrée')
    default: return label(action)
  }
}
const timeline = computed<AdminHistoryEntry[]>(() => {
  const record = selected.value
  if (!record) return []
  return returnTimeline(record).map((entry, index) => {
    const facts: { label: string; value: string }[] = []
    const dropoff = entry.action === 'RELAY_DROPOFF' && record.relayPointId ? referenceText(record, 'relayPointId', '') : ''
    if (dropoff) facts.push({ label: t('Relay point', 'Point relais'), value: dropoff })
    if (entry.action === 'PHYSICAL_RECEIPT' && record.receiptResponsibility) {
      facts.push({ label: t('Responsible party', 'Responsable'), value: label(record.receiptResponsibility) })
    }
    if (entry.action === 'CONDITION_INSPECTION') {
      if (record.inspectionDecision) facts.push({ label: t('Decision', 'Décision'), value: label(record.inspectionDecision) })
      if (record.responsibility) facts.push({ label: t('Responsible party', 'Responsable'), value: label(record.responsibility) })
    }
    const note = ['SEQUO_COLLECTION', 'PHYSICAL_RECEIPT', 'CONDITION_INSPECTION'].includes(entry.action)
      ? entry.metadata?.trim() : undefined
    return {
      id: `${entry.action}:${entry.createdAt}:${index}`,
      title: eventLabel(entry.action),
      at: entry.createdAt,
      actor: entry.actorUserId ? referenceText(entry, 'actorUserId', '') : '',
      note,
      facts,
    }
  })
})
const encoded = encodeURIComponent

function restoreIntent(): Intent | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as Intent | null
    if (value && typeof value.returnId === 'string' && ['collection', 'receipt', 'inspection', 'refund'].includes(value.action) &&
      value.body && typeof value.body.idempotencyKey === 'string') return value
  } catch { /* A corrupt local draft must never become an API action. */ }
  return null
}
function saveIntent(intent: Intent | null) {
  pending.value = intent
  if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
  else sessionStorage.removeItem(storageKey)
}
function applied(record: ReturnRecord, action: ReturnAction, body: Intent['body']) {
  if (action === 'collection') return Boolean(record.collectedBySequoAt)
  if (action === 'receipt') return Boolean(record.receivedBySequoAt)
  if (action === 'inspection') return Boolean(record.inspectionDecision)
  return refundInstructionConfirmed(record, body.amountCfa)
}
let foregroundVersion = 0
let quietReading = false
const quietRefreshFailed = ref(false)

async function run(operation: () => Promise<void>, reading = false) {
  if (busy.value) return
  foregroundVersion++
  quietRefreshFailed.value = false
  busy.value = true; error.value = null; notice.value = null; mayRevise.value = false
  try { await operation() }
  catch (caught) {
    if (!disposed) {
      stale.value = true
      const retrySavedAction = Boolean(pending.value)
      const acknowledged = pending.value?.acknowledged
      error.value = () => {
        const warning = acknowledged ? t('Action received. Its result could not be verified. ', 'Action reçue. Son résultat n’a pas pu être vérifié. ') : ''
        const detail = displayAdminError(caught, reading
          ? t('Return records could not be loaded.', 'Impossible de charger les données des retours.')
          : t('Action was not confirmed.', 'L’action reste à confirmer.'))
        const next = retrySavedAction ? t('Refresh the return or retry the same action.', 'Actualisez le retour ou réessayez la même action.') : ''
        return `${warning}${detail} ${next}`.trim()
      }
    }
  } finally {
    if (!disposed) {
      busy.value = false
      if (refreshQueueAfterLoad) {
        refreshQueueAfterLoad = false
        if (loadedFilter.value !== filter.value) refresh()
      }
    }
  }
}
async function readback(id = selected.value?.id ?? pending.value?.returnId, quiet = false) {
  const queue = filter.value
  const version = foregroundVersion
  const status = queue === 'inspection' ? 'ReceivedBySequo' : queue
  if (!quiet) failedReturnId.value = id && id !== selected.value?.id ? id : ''
  const [records, detail] = await Promise.all([
    props.request<ReturnRecord[]>(`/api/returns${status === 'ALL' ? '' : `?status=${encoded(status)}`}`),
    id ? props.request<ReturnRecord>(`/api/returns/${encoded(id)}`) : Promise.resolve(null),
  ])
  if (disposed || (quiet && (version !== foregroundVersion || queue !== filter.value || id !== selected.value?.id || actionOpen.value))) return
  if (detail && detail.id !== id) throw new AdminDisplayError('A different return was loaded. Check the reference.', 'Un autre retour a été chargé. Vérifiez la référence.')
  const changedCase = detail?.id !== selected.value?.id
  if (changedCase) {
    collectionNote.value = ''; conditionAssessment.value = ''; responsibility.value = ''
    inspectionDecision.value = ''; inspectionAssessment.value = ''; inspectionResponsibility.value = ''
    refundAmount.value = ''; actionOpen.value = false
  }
  rows.value = queue === 'inspection' ? records.filter(awaitsReturnInspection) : records
  loadedFilter.value = queue
  failedReturnId.value = ''
  selected.value = detail; stale.value = false
  if (detail) {
    if (!quiet) lookupId.value = detail.id
    if (pending.value?.returnId === detail.id) {
      if (applied(detail, pending.value.action, pending.value.body)) saveIntent(null)
      else mayRevise.value = true
    }
    if (!pending.value && !quiet) refundAmount.value = String(detail.refundAmountCfa ?? detail.requestedRefundCfa)
  }
  if (changedCase && detail) void nextTick(() => caseHeading.value?.focus())
}
function refresh() { void run(async () => { await readback(); notice.value = () => t('Return records updated.', 'Dossiers de retour actualisés.') }, true) }
async function refreshQuietly() {
  if (busy.value || quietReading || pending.value || actionOpen.value) return
  const version = foregroundVersion
  quietReading = true
  try {
    await readback(undefined, true)
    if (!disposed && version === foregroundVersion) quietRefreshFailed.value = false
  } catch {
    if (!disposed && version === foregroundVersion) quietRefreshFailed.value = true
  } finally {
    quietReading = false
  }
}
defineExpose({ refreshQuietly })
function open(id: string) { void run(() => readback(id), true) }
function closeCase() {
  if (busy.value || pending.value) return
  foregroundVersion++
  selected.value = null
  actionOpen.value = false
  lookupId.value = ''
  void nextTick(() => queueHeading.value?.focus())
}
async function mutate(action: ReturnAction, body?: Record<string, string | number>) {
  if (!canOperate.value || busy.value) return
  const detail = selected.value
  if (!pending.value && (!detail || stale.value || !body || nextAction.value !== action)) return
  if (!pending.value) {
    const target = `${t('Return', 'Retour')} ${referenceText(detail)} · ${t('Order', 'Commande')} ${referenceText(detail, 'orderId')}`
    const responsibility = label(String(body?.responsibility))
    const confirmation = action === 'refund'
      ? t(`Record a refund instruction of ${money(Number(body?.amountCfa))}?\n${target}\nThis records an instruction only; no provider transfer is executed.`, `Enregistrer une instruction de remboursement de ${money(Number(body?.amountCfa))} ?\n${target}\nCette action enregistre une instruction sans déclencher de versement.`)
      : action === 'inspection'
        ? t(`Record inspection result: ${label(String(body?.decision))}?\n${target}\nAssessment: ${body?.conditionAssessment}\nResponsibility: ${responsibility}`, `Enregistrer l’inspection de l’état (${label(String(body?.decision))}) ?\n${target}\nÉvaluation : ${body?.conditionAssessment}\nResponsabilité : ${responsibility}`)
        : action === 'receipt'
          ? t(`Confirm actual SEQUO physical receipt?\n${target}\nReceipt note: ${body?.conditionAssessment}\nResponsibility: ${responsibility}`, `Confirmer la réception physique par SEQUO ?\n${target}\nNote de réception : ${body?.conditionAssessment}\nResponsabilité : ${responsibility}`)
          : t(`Confirm actual SEQUO collection?\n${target}\nCollection note: ${body?.metadata}`, `Confirmer la collecte par SEQUO ?\n${target}\nNote de collecte : ${body?.metadata}`)
    if (!window.confirm(confirmation)) return
  }
  const intent = pending.value ?? { returnId: requireId(detail), action, body: Object.freeze({ ...body, idempotencyKey: crypto.randomUUID() }), acknowledged: false }
  saveIntent(intent)
  await run(async () => {
    const suffix = { collection: 'collection', receipt: 'physical-receipt', inspection: 'inspection', refund: 'refund' }[intent.action]
    await props.request(`/api/returns/${encoded(intent.returnId)}/${suffix}`, true, 'POST', intent.body)
    if (disposed) return
    saveIntent({ ...intent, acknowledged: true })
    await readback(intent.returnId)
    if (!pending.value) notice.value = () => t('Return updated.', 'Retour mis à jour.')
  })
}
function requireId(record: ReturnRecord | null): string { if (!record) throw new AdminDisplayError('Select a return first.', 'Sélectionnez d’abord un retour.'); return record.id }
function collect() { void mutate('collection', { metadata: collectionNote.value.trim() }) }
function receive() { void mutate('receipt', { conditionAssessment: conditionAssessment.value.trim(), responsibility: responsibility.value }) }
function inspect() { void mutate('inspection', { decision: inspectionDecision.value, conditionAssessment: inspectionAssessment.value.trim(), responsibility: inspectionResponsibility.value }) }
function instructRefund() { void mutate('refund', { amountCfa: Number(refundAmount.value) }) }
function revise() {
  if (!mayRevise.value || stale.value || busy.value) return
  saveIntent(null); mayRevise.value = false; notice.value = () => t('Review the refreshed return before submitting a revised action.', 'Vérifiez les données actualisées du retour avant de soumettre l’action modifiée.')
}
onMounted(() => { void run(() => readback(pending.value?.returnId ?? props.initialReturnId), true) })
</script>

<template>
  <section class="return-operations" :aria-label="t('Return operations', 'Gestion des retours')">
    <p v-if="busy" role="status">{{ t('Loading return operation…', 'Chargement du retour…') }}</p>
    <p v-if="quietRefreshFailed" class="subtle" role="status">
      {{ t('Couldn’t refresh returns. Showing the last loaded data.', 'Actualisation des retours impossible. Les dernières données chargées restent affichées.') }}
    </p>
    <div v-if="error">
      <p class="error-text" role="alert">
        {{ error() }}
        <template v-if="selected">{{ t('Showing the last loaded case.', 'Le dernier dossier chargé reste affiché.') }}</template>
        <template v-else-if="loadedFilter === filter && rows.length">{{ t('Showing the last loaded queue.', 'La dernière file chargée reste affichée.') }}</template>
      </p>
      <button v-if="failedReturnId && !pending" type="button" class="secondary" :disabled="busy" @click="open(failedReturnId)">
        {{ t('Retry loading the case', 'Réessayer d’ouvrir le dossier') }}
      </button>
    </div>
    <p v-if="notice" role="status">{{ notice() }}</p>
    <aside v-if="pending" class="return-card">
      <strong>{{ t(`Unconfirmed ${pending.action} action for`, `Action ${frenchActions[pending.action]} à confirmer pour`) }} {{ selected ? referenceText(selected) : t('Saved return', 'Retour enregistré') }}</strong>
      <p>{{ t('Check the return before editing. A retry uses the same details.', 'Vérifiez le retour avant de le modifier. La relance reprend les mêmes informations.') }}</p>
      <button v-if="canOperate" type="button" :disabled="busy" @click="mutate(pending.action)">{{ t('Retry saved action', 'Relancer l’action enregistrée') }}</button>
      <button v-if="canOperate && mayRevise" class="secondary" type="button" :disabled="busy || stale" @click="revise">{{ t('Edit after refreshing', 'Modifier après actualisation') }}</button>
    </aside>
    <div v-if="!selected">
      <div class="panel-heading">
        <h3 ref="queueHeading" tabindex="-1">{{ t('Return queue', 'File des retours') }}</h3>
        <button class="secondary" type="button" :disabled="busy" @click="refresh">{{ t('Refresh returns', 'Actualiser les retours') }}</button>
      </div>
      <div class="return-queue-controls">
        <label>{{ t('Return stage', 'Étape du retour') }}
          <select v-model="filter" :disabled="busy" @change="refresh">
            <option value="ALL">{{ t('All returns', 'Tous les retours') }}</option>
            <option value="inspection">{{ t('Awaiting inspection', 'En attente d’inspection') }}</option>
            <option v-for="status in statuses" :key="status" :value="status">{{ label(status) }}</option>
          </select>
        </label>
        <details>
          <summary>{{ t('Find by reference', 'Rechercher par référence') }}</summary>
          <form class="filter-row" @submit.prevent="open(lookupId.trim())">
            <label>{{ t('Return reference', 'Référence du retour') }}
              <AdminReferenceInput v-model="lookupId" :field="referenceField('returnId', t('Return reference', 'Référence du retour'))" :request="request" :disabled="busy || Boolean(pending)" />
            </label>
            <button class="secondary" type="submit" :disabled="busy || !lookupId.trim() || Boolean(pending)">{{ t('Load return', 'Ouvrir le retour') }}</button>
          </form>
        </details>
      </div>
      <p v-if="loadedFilter === filter && !busy && !rows.length && !error" role="status">{{ t('No returns in this queue.', 'Aucun retour dans cette file.') }}</p>
      <div v-if="loadedFilter === filter && rows.length" class="table" role="table" :aria-label="t('Return queue', 'File des retours')">
        <div class="table-row table-head" role="row">
          <span role="columnheader">{{ t('Return / order', 'Retour / commande') }}</span>
          <span role="columnheader">{{ t('Stage', 'Étape') }}</span>
          <span role="columnheader">{{ t('Requested refund', 'Remboursement demandé') }}</span>
        </div>
        <div v-for="row in rows" :key="row.id" class="table-row" role="row">
          <span role="cell">
            <button class="secondary" type="button" :disabled="busy || Boolean(pending && pending.returnId !== row.id)" @click="open(row.id)">{{ referenceText(row) }}</button>
            <small>{{ t('Order', 'Commande') }} {{ referenceText(row, 'orderId') }}</small>
          </span>
          <span role="cell">{{ label(row.status) }}</span>
          <span role="cell">{{ money(row.requestedRefundCfa) }}</span>
        </div>
      </div>
    </div>
    <article v-if="selected" class="return-card">
      <div class="panel-heading">
        <div>
          <button class="secondary" type="button" :disabled="busy || Boolean(pending)" @click="closeCase">{{ t('Back to return queue', 'Retour à la file des retours') }}</button>
          <h3 ref="caseHeading" tabindex="-1">
            <CopyableReference :reference="referenceText(selected, 'id', '')" :label="t('Copy return reference', 'Copier la référence du retour')" plain>
              <template #empty>{{ referenceText(selected) }}</template>
            </CopyableReference>
            · {{ label(selected.status) }}
          </h3>
        </div>
        <button class="secondary" type="button" :disabled="busy" @click="refresh">{{ t('Refresh case', 'Actualiser le dossier') }}</button>
      </div>
      <dl class="operational-facts">
        <div>
          <dt>{{ t('Order', 'Commande') }}</dt>
          <dd>
            <CopyableReference :reference="referenceText(selected, 'orderId', '')" :label="t('Copy order reference', 'Copier la référence de la commande')" plain>
              <template #empty>{{ referenceText(selected, 'orderId') }}</template>
            </CopyableReference>
          </dd>
        </div>
        <div><dt>{{ t('Requested refund', 'Remboursement demandé') }}</dt><dd>{{ money(selected.requestedRefundCfa) }}</dd></div>
      </dl>
      <p v-if="selected.reason"><strong>{{ t('Return reason', 'Motif du retour') }}</strong> {{ selected.reason }}</p>
      <div v-if="nextAction && !pending" class="return-next-action">
        <button type="button" :aria-expanded="actionOpen" :disabled="busy || stale" @click="actionOpen = !actionOpen">
          {{ actionOpen ? t('Close action', 'Fermer l’action') : actionLabel(nextAction) }}
        </button>
      </div>
      <form v-if="actionOpen && !pending && nextAction === 'collection'" @submit.prevent="collect">
        <label>{{ t('Collection receipt note', 'Note de collecte') }}<textarea v-model="collectionNote" required maxlength="1000" :disabled="busy || stale" /></label>
        <button type="submit" :disabled="busy || stale || !collectionNote.trim()">{{ t('Record SEQUO collection', 'Enregistrer la collecte par SEQUO') }}</button>
      </form>
      <form v-else-if="actionOpen && !pending && nextAction === 'receipt'" @submit.prevent="receive">
        <label>{{ t('Physical receipt note', 'Note de réception physique') }}<textarea v-model="conditionAssessment" required maxlength="1000" :disabled="busy || Boolean(pending)" /></label>
        <label>{{ t('Responsibility', 'Responsabilité') }}<select v-model="responsibility" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select responsibility', 'Indiquez le responsable') }}</option><option value="Merchant">{{ t('Merchant', 'Commerçant') }}</option><option>Sequo</option><option value="Courier">{{ t('Courier', 'Livreur') }}</option></select></label>
        <button type="submit" :disabled="busy || stale || !conditionAssessment.trim() || !responsibility">{{ t('Confirm physical receipt', 'Confirmer la réception physique') }}</button>
      </form>
      <form v-else-if="actionOpen && !pending && nextAction === 'inspection'" @submit.prevent="inspect">
        <label>{{ t('Condition inspection decision', 'Décision après inspection') }}<select v-model="inspectionDecision" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select decision', 'Choisissez une décision') }}</option><option value="ACCEPTED">{{ t('Accept return condition', 'Accepter l’état du retour') }}</option><option value="REJECTED">{{ t('Reject return condition', 'Refuser l’état du retour') }}</option></select></label>
        <label>{{ t('Condition inspection assessment', 'Évaluation de l’état') }}<textarea v-model="inspectionAssessment" required maxlength="1000" :disabled="busy || Boolean(pending)" /></label>
        <label>{{ t('Inspected responsibility', 'Responsable après inspection') }}<select v-model="inspectionResponsibility" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select responsibility', 'Indiquez le responsable') }}</option><option value="Merchant">{{ t('Merchant', 'Commerçant') }}</option><option>Sequo</option><option value="Courier">{{ t('Courier', 'Livreur') }}</option></select></label>
        <button type="submit" :disabled="busy || stale || !inspectionDecision || !inspectionAssessment.trim() || !inspectionResponsibility">{{ t('Record condition decision', 'Enregistrer la décision sur l’état') }}</button>
      </form>
      <form v-else-if="actionOpen && !pending && nextAction === 'refund'" @submit.prevent="instructRefund">
        <p>{{ t('This records a refund instruction. Provider payment is tracked separately.', 'Cette action enregistre une instruction de remboursement. Le versement du prestataire est suivi séparément.') }}</p>
        <label>{{ t('Refund instruction amount (CFA)', 'Montant de l’instruction de remboursement (CFA)') }}<input v-model="refundAmount" type="number" required min="1" :max="selected.requestedRefundCfa" step="1" :disabled="busy || Boolean(pending)" /></label>
        <button type="submit" :disabled="busy || stale || !Number.isSafeInteger(Number(refundAmount)) || Number(refundAmount) <= 0 || Number(refundAmount) > selected.requestedRefundCfa">{{ t('Record refund instruction', 'Enregistrer l’instruction de remboursement') }}</button>
      </form>
      <h4>{{ t('Case timeline', 'Chronologie du dossier') }}</h4>
      <AdminRecordHistory class="return-timeline" :entries="timeline" />
      <details class="return-history">
        <summary>{{ t('Refund history and deadline', 'Historique et échéance du remboursement') }}</summary>
        <dl v-if="refundInstructionState(selected) === 'REQUESTED' && selected.refundInstruction" class="operational-facts">
          <div><dt>{{ t('Instruction status', 'État de l’instruction') }}</dt><dd>{{ label(selected.refundInstruction.status) }}</dd></div>
          <div><dt>{{ t('Amount requested', 'Montant demandé') }}</dt><dd>{{ money(selected.refundInstruction.amountCfa) }}</dd></div>
          <div><dt>{{ t('Requested on', 'Date de la demande') }}</dt><dd>{{ timestamp(selected.refundInstruction.requestedAt) }}</dd></div>
          <div><dt>{{ t('Provider status', 'Statut du prestataire') }}</dt><dd>{{ label(selected.refundInstruction.paymentStatus) }}</dd></div>
        </dl>
        <p v-else-if="refundInstructionState(selected) === 'REQUESTED'">{{ t('Instruction recorded. Refresh to check the provider status.', 'Instruction enregistrée. Actualisez pour vérifier le statut du prestataire.') }}</p>
        <p v-else-if="refundInstructionState(selected) === 'LEGACY_REVIEW_REQUIRED'">{{ t('An operator must review the legacy refund before any further instruction.', 'Un opérateur doit vérifier cet ancien remboursement avant toute nouvelle instruction.') }}</p>
        <p v-else-if="refundInstructionState(selected) === 'NOT_INSTRUCTED'">{{ t('No refund instruction recorded.', 'Aucune instruction de remboursement enregistrée.') }}</p>
        <p v-else>{{ t('Refresh to check the refund instruction status.', 'Actualisez pour vérifier le statut de l’instruction de remboursement.') }}</p>
        <dl class="operational-facts">
          <div><dt>{{ t('Refund deadline', 'Date limite de remboursement') }}</dt>
            <dd>{{ selected.refundDueAt ? timestamp(selected.refundDueAt) : t('No deadline recorded', 'Aucune échéance enregistrée') }}</dd></div>
        </dl>
      </details>
    </article>
  </section>
</template>

<style scoped>
.return-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: 1rem; margin: .75rem 0; }
.return-queue-controls { display: flex; flex-wrap: wrap; align-items: flex-start; gap: .75rem 1.5rem; }
.return-queue-controls details { margin-top: .75rem; }
.return-next-action { margin-block: 1rem; }
.return-history { border-block-start: 1px solid var(--line, #d7dedb); padding-block-start: .75rem; }
summary { cursor: pointer; font-weight: 600; }
label { display: block; margin: .75rem 0; }
input, select, textarea { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
textarea { min-height: 4rem; }
</style>
