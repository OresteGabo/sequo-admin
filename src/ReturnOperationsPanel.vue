<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField, referenceSearchQuery } from "./adminReferences";
import CopyableReference from "./CopyableReference.vue";
import AdminIcon from "./AdminIcon.vue";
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
const mainStages = ['ALL', 'Requested', 'inspection', 'RefundPending'] as const
const moreStages = ['active', 'transit', 'AwaitingRelayDropoff', 'DroppedAtRelay', 'CollectedBySequo', 'ReceivedBySequo', 'Rejected'] as const
type QueueStage = typeof mainStages[number] | typeof moreStages[number]
const filter = ref<QueueStage>(props.initialQueue ?? 'ALL')
const loaded = ref(false)
const loadedAt = ref(0)
const search = ref('')
const relay = ref('')
const dateRange = ref(0)
const page = ref(1)
const pageSize = 10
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
const quietRefreshFailed = ref(false)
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
watch(() => props.initialQueue, value => { filter.value = value ?? 'ALL' })
watch([filter, search, relay, dateRange], () => { page.value = 1 }, { flush: 'sync' })
let disposed = false
onUnmounted(() => { disposed = true })
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : '—'
const queueDateFormat = computed(() => new Intl.DateTimeFormat(t('en-US', 'fr-FR'), { dateStyle: 'medium', timeStyle: 'short' }))
function queueDate(value: string) {
  const instant = Date.parse(value)
  return Number.isFinite(instant) ? queueDateFormat.value.format(instant) : '—'
}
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
function stageLabel(stage: QueueStage) {
  switch (stage) {
    case 'ALL': return t('All returns', 'Tous les retours')
    case 'active': return t('Active returns', 'Retours actifs')
    case 'inspection': return t('Awaiting inspection', 'En attente d’inspection')
    case 'transit': return t('In transit', 'En transit')
    default: return label(stage)
  }
}
function matchesStage(row: ReturnRecord, stage: QueueStage): boolean {
  switch (stage) {
    case 'ALL': return true
    case 'active': return row.status !== 'Rejected' && !['PAID', 'CONFIRMED'].includes(row.refundInstruction?.paymentStatus ?? '')
    case 'inspection': return awaitsReturnInspection(row)
    case 'transit': return row.status === 'DroppedAtRelay' || row.status === 'CollectedBySequo'
    default: return row.status === stage
  }
}
function statusLabel(row: ReturnRecord) {
  return awaitsReturnInspection(row) ? stageLabel('inspection') : label(row.status)
}
function statusTone(row: ReturnRecord) {
  if (row.status === 'Rejected') return 'negative'
  if (row.status === 'RefundPending') return 'refund'
  if (awaitsReturnInspection(row) || row.status === 'Requested') return 'warning'
  if (row.status === 'ReceivedBySequo') return 'positive'
  return matchesStage(row, 'transit') ? 'neutral' : ''
}
const metrics = [
  { stage: 'active', icon: 'assignment_return', description: ['Open cases', 'Dossiers ouverts'] },
  { stage: 'inspection', icon: 'inventory_2', description: ['Physical check needed', 'Contrôle physique à faire'] },
  { stage: 'RefundPending', icon: 'payments', description: ['Cases in the refund stage', 'Dossiers à l’étape du remboursement'] },
  { stage: 'transit', icon: 'local_shipping', description: ['At a relay or collected by Sequo', 'Au relais ou collectés par Sequo'] },
] as const
const queueTotals = computed(() => Object.fromEntries([...mainStages, ...moreStages].map(stage =>
  [stage, rows.value.filter(row => matchesStage(row, stage)).length],
)))
const relayOptions = computed(() => [...new Set(rows.value.filter(row => row.relayPointId).map(row => referenceText(row, 'relayPointId', '')).filter(Boolean))].sort())
const scopedRows = computed(() => {
  const query = referenceSearchQuery(search.value)
  const cutoff = loadedAt.value - dateRange.value * 86_400_000
  return rows.value.filter(row =>
    matchesStage(row, filter.value)
    && (!relay.value || referenceText(row, 'relayPointId', '') === relay.value)
    && (!dateRange.value || Date.parse(row.requestedAt) >= cutoff)
    && (!query || ['id', 'orderId', 'customerId', 'relayPointId'].some(field =>
      referenceText(row, field, '').toLowerCase().includes(query),
    )),
  ).sort((left, right) => Date.parse(right.requestedAt) - Date.parse(left.requestedAt))
})
const pageCount = computed(() => Math.max(1, Math.ceil(scopedRows.value.length / pageSize)))
watch(pageCount, value => { page.value = Math.min(page.value, value) }, { flush: 'sync' })
const firstIndex = computed(() => (page.value - 1) * pageSize)
const displayedRows = computed(() => scopedRows.value.slice(firstIndex.value, firstIndex.value + pageSize))
const filtersApplied = computed(() => !!search.value.trim() || !!relay.value || !!dateRange.value)
const exportRows = computed(() => !selected.value && loaded.value && !busy.value && !stale.value && !quietRefreshFailed.value
  ? scopedRows.value.map(row => ({
      [t('Return reference', 'Référence du retour')]: referenceText(row, 'id', ''),
      [t('Requested at', 'Demandé le')]: timestamp(row.requestedAt),
      [t('Order reference', 'Référence de la commande')]: referenceText(row, 'orderId', ''),
      [t('Customer reference', 'Référence du client')]: referenceText(row, 'customerId', ''),
      [t('Relay point reference', 'Référence du point relais')]: referenceText(row, 'relayPointId', ''),
      [t('Stage', 'Étape')]: statusLabel(row),
      [t('Requested refund (CFA)', 'Remboursement demandé (CFA)')]: row.requestedRefundCfa,
    }))
  : [],
)
const number = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
function resetQueueFilters() {
  filter.value = 'ALL'
  search.value = ''
  relay.value = ''
  dateRange.value = 0
  page.value = 1
}
function rowActionLabel(row: ReturnRecord) {
  switch (nextReturnAction(row, canOperate.value)) {
    case 'collection': return t('Record collection', 'Enregistrer la collecte')
    case 'receipt': return t('Confirm receipt', 'Confirmer la réception')
    case 'inspection': return t('Inspect', 'Inspecter')
    case 'refund': return t('Refund instruction', 'Instruction de remboursement')
    default: return row.status === 'Rejected' ? t('View reason', 'Voir le motif') : t('View details', 'Voir le dossier')
  }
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
    }
  }
}
async function readback(id = selected.value?.id ?? pending.value?.returnId, quiet = false) {
  const version = foregroundVersion
  if (!quiet) failedReturnId.value = id && id !== selected.value?.id ? id : ''
  const [records, detail] = await Promise.all([
    props.request<ReturnRecord[]>('/api/returns'),
    id ? props.request<ReturnRecord>(`/api/returns/${encoded(id)}`) : Promise.resolve(null),
  ])
  if (disposed || (quiet && (version !== foregroundVersion || id !== selected.value?.id || actionOpen.value))) return
  if (detail && detail.id !== id) throw new AdminDisplayError('A different return was loaded. Check the reference.', 'Un autre retour a été chargé. Vérifiez la référence.')
  const changedCase = detail?.id !== selected.value?.id
  if (changedCase) {
    collectionNote.value = ''; conditionAssessment.value = ''; responsibility.value = ''
    inspectionDecision.value = ''; inspectionAssessment.value = ''; inspectionResponsibility.value = ''
    refundAmount.value = ''; actionOpen.value = false
  }
  rows.value = records
  loaded.value = true
  loadedAt.value = Date.now()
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
const showingCase = computed(() => Boolean(selected.value))
defineExpose({ busy, showingCase, exportRows, refresh, refreshQuietly })
function open(id: string, action?: ReturnAction | null) {
  void run(async () => {
    await readback(id)
    if (action && selected.value?.id === id && nextAction.value === action && !pending.value && !stale.value) {
      actionOpen.value = true
    }
  }, true)
}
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
        <template v-else-if="loaded && rows.length">{{ t('Showing the last loaded queue.', 'La dernière file chargée reste affichée.') }}</template>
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
    <div v-if="!selected" class="return-queue">
      <h2 ref="queueHeading" class="sr-only" tabindex="-1">{{ t('Return queue', 'File des retours') }}</h2>
      <div class="return-metrics" role="group" :aria-label="t('Return totals', 'Totaux des retours')">
        <button v-for="metric in metrics" :key="metric.stage" type="button" class="return-metric"
          :aria-pressed="filter === metric.stage" @click="filter = metric.stage">
          <span class="return-metric-label">{{ metric.stage === 'inspection' ? t('Needs inspection', 'À inspecter') : stageLabel(metric.stage) }}</span>
          <AdminIcon :name="metric.icon" :size="17" />
          <strong>{{ loaded ? number(queueTotals[metric.stage] ?? 0) : '—' }}</strong>
          <small>{{ t(metric.description[0], metric.description[1]) }}</small>
        </button>
      </div>
      <div class="return-queue-tabs">
        <div class="record-tablist" role="group" :aria-label="t('Return stages', 'Étapes des retours')">
          <button v-for="stage in mainStages" :key="stage" class="record-tab" type="button"
            :aria-pressed="filter === stage" @click="filter = stage">
            {{ stageLabel(stage) }}
            <span v-if="loaded" class="return-stage-count" :data-stage="stage">{{ number(queueTotals[stage] ?? 0) }}</span>
          </button>
        </div>
        <select class="return-more-stages" :value="moreStages.find(stage => stage === filter) ?? ''"
          :aria-label="t('More stages', 'Autres étapes')"
          @change="filter = ($event.target as HTMLSelectElement).value as QueueStage">
          <option value="" disabled>{{ t('More stages', 'Autres étapes') }}</option>
          <option v-for="stage in moreStages" :key="stage" :value="stage">{{ stageLabel(stage) }}</option>
        </select>
      </div>
      <div class="return-queue-controls">
        <label class="return-search">
          <AdminIcon name="search" :size="16" />
          <input v-model="search" type="search" maxlength="128"
            :aria-label="t('Search returns by reference', 'Rechercher des retours par référence')"
            :placeholder="t('Search return, order, customer or relay reference…', 'Rechercher par référence de retour, commande, client ou relais…')" />
        </label>
        <div class="return-filters">
          <label>{{ t('Relay point', 'Point relais') }}
            <select v-model="relay">
              <option value="">{{ t('All relay points', 'Tous les points relais') }}</option>
              <option v-if="relay && !relayOptions.includes(relay)" :value="relay">{{ relay }}</option>
              <option v-for="reference in relayOptions" :key="reference" :value="reference">{{ reference }}</option>
            </select>
          </label>
          <label>{{ t('Requested date', 'Date de la demande') }}
            <select v-model.number="dateRange">
              <option :value="0">{{ t('All dates', 'Toutes les dates') }}</option>
              <option :value="7">{{ t('Last 7 days', '7 derniers jours') }}</option>
              <option :value="30">{{ t('Last 30 days', '30 derniers jours') }}</option>
              <option :value="90">{{ t('Last 90 days', '90 derniers jours') }}</option>
            </select>
          </label>
          <button v-if="filtersApplied" class="text-button" type="button"
            @click="search = ''; relay = ''; dateRange = 0">{{ t('Clear filters', 'Effacer les filtres') }}</button>
          <details class="return-lookup">
            <summary><AdminIcon name="search" :size="14" />{{ t('Find by reference', 'Rechercher par référence') }}</summary>
            <form class="return-lookup-form" @submit.prevent="open(lookupId.trim())">
              <label>{{ t('Return reference', 'Référence du retour') }}
                <AdminReferenceInput v-model="lookupId" :field="referenceField('returnId', t('Return reference', 'Référence du retour'))" :request="request" :disabled="busy || Boolean(pending)" />
              </label>
              <button class="secondary" type="submit" :disabled="busy || !lookupId.trim() || Boolean(pending)">{{ t('Load return', 'Ouvrir le retour') }}</button>
            </form>
          </details>
        </div>
      </div>
      <div v-if="loaded && displayedRows.length" class="return-results">
        <div class="return-table-wrap" role="region" tabindex="0" :aria-label="t('Return results', 'Résultats des retours')">
          <table class="resource-table return-queue-table" :aria-label="t('Return queue', 'File des retours')">
            <thead>
              <tr>
                <th scope="col">{{ t('Return reference', 'Référence du retour') }}</th>
                <th scope="col">{{ t('Requested at', 'Demandé le') }}</th>
                <th scope="col">{{ t('Order', 'Commande') }}</th>
                <th scope="col">{{ t('Customer', 'Client') }}</th>
                <th scope="col">{{ t('Relay point', 'Point relais') }}</th>
                <th scope="col" class="return-amount">{{ t('Requested refund', 'Remboursement demandé') }}</th>
                <th scope="col">{{ t('Stage', 'Étape') }}</th>
                <th scope="col"><span class="sr-only">{{ t('Action', 'Action') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in displayedRows" :key="row.id">
                <th scope="row">
                  <button class="text-button return-reference-button" type="button" :disabled="busy || Boolean(pending && pending.returnId !== row.id)" @click="open(row.id)">
                    {{ referenceText(row) }}
                  </button>
                </th>
                <td>{{ queueDate(row.requestedAt) }}</td>
                <td><strong>{{ referenceText(row, 'orderId') }}</strong></td>
                <td>{{ referenceText(row, 'customerId') }}</td>
                <td>{{ referenceText(row, 'relayPointId') }}</td>
                <td class="return-amount">{{ money(row.requestedRefundCfa) }}</td>
                <td><span class="status-pill" :class="statusTone(row)">{{ statusLabel(row) }}</span></td>
                <td class="return-row-action">
                  <button class="secondary" type="button" :disabled="busy || Boolean(pending && pending.returnId !== row.id)"
                    @click="open(row.id, nextReturnAction(row, canOperate))">{{ rowActionLabel(row) }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <footer class="return-pagination">
          <span role="status">{{ t(
            `Showing ${number(firstIndex + 1)}–${number(firstIndex + displayedRows.length)} of ${number(scopedRows.length)} returns`,
            `Retours ${number(firstIndex + 1)} à ${number(firstIndex + displayedRows.length)} sur ${number(scopedRows.length)}`,
          ) }}</span>
          <nav v-if="pageCount > 1" :aria-label="t('Return pages', 'Pages de retours')">
            <button type="button" class="secondary" :disabled="page === 1" @click="page--">{{ t('Previous', 'Précédent') }}</button>
            <span>{{ t('Page', 'Page') }} {{ number(page) }} / {{ number(pageCount) }}</span>
            <button type="button" class="secondary" :disabled="page === pageCount" @click="page++">{{ t('Next', 'Suivant') }}</button>
          </nav>
        </footer>
      </div>
      <div v-else-if="loaded && !busy" class="return-queue-empty">
        <AdminIcon name="assignment_return" :size="24" />
        <p role="status">{{ t('No returns in this queue.', 'Aucun retour dans cette file.') }}</p>
        <button v-if="filtersApplied || filter !== 'ALL'" class="secondary" type="button"
          @click="resetQueueFilters">{{ t('Show all returns', 'Afficher tous les retours') }}</button>
      </div>
    </div>
    <article v-if="selected" class="return-card return-case">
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
        <div><dt>{{ t('Requested at', 'Demandé le') }}</dt><dd>{{ timestamp(selected.requestedAt) }}</dd></div>
        <div><dt>{{ t('Requested refund', 'Remboursement demandé') }}</dt><dd>{{ money(selected.requestedRefundCfa) }}</dd></div>
        <div><dt>{{ t('Customer', 'Client') }}</dt><dd>{{ referenceText(selected, 'customerId') }}</dd></div>
        <div><dt>{{ t('Relay point', 'Point relais') }}</dt><dd>{{ referenceText(selected, 'relayPointId') }}</dd></div>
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
.return-queue { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.return-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.return-operations .return-metric {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-content: start;
  gap: 5px 8px;
  min-height: 86px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius);
  background: var(--surface);
  box-shadow: var(--dispatch-card-shadow);
  color: var(--ink);
  text-align: start;
}
.return-operations .return-metric:hover, .return-operations .return-metric[aria-pressed="true"] {
  border-color: var(--line-strong);
  background: var(--dispatch-row-hover);
}
.return-metric-label { color: var(--ink-soft); font-size: 12px; font-weight: 560; }
.return-metric svg { color: var(--muted); }
.return-metric strong {
  grid-column: 1 / -1;
  font-size: 24px;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.return-metric small { grid-column: 1 / -1; color: var(--muted); font-size: 12px; font-weight: 400; }
.return-queue-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
  border-block-end: 1px solid var(--line);
}
.return-queue-tabs .record-tablist { display: flex; flex-wrap: wrap; gap: 3px; }
.return-queue-tabs .record-tab {
  min-height: 37px;
  padding: 5px 9px;
  gap: 4px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
}
.return-queue-tabs .record-tab:hover { background: var(--dispatch-tint); }
.return-queue-tabs .record-tab[aria-pressed="true"] { border-block-end-color: var(--ink); color: var(--ink); font-weight: 700; }
.return-queue-tabs .record-tab:focus-visible { outline-offset: -3px; }
.return-stage-count {
  display: inline-block;
  min-inline-size: 19px;
  margin-inline-start: 4px;
  padding: 1px 5px;
  border-radius: 999px;
  text-align: center;
  background: var(--dispatch-tint);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.return-stage-count[data-stage="inspection"] { background: #faedce; color: #765c26; }
.return-stage-count[data-stage="RefundPending"], .return-queue-table .status-pill.refund { background: #f3edf9; color: #624580; border-color: #e8ddf1; }
.return-queue-tabs .return-more-stages { width: auto; margin-block: 4px; }
.return-queue-controls, .return-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.return-queue-controls .return-search { position: relative; flex-basis: 100%; margin: 0; }
.return-search svg { position: absolute; inset-inline-start: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.return-search input { padding-inline-start: 33px; }
.return-filters { width: 100%; }
.return-filters > label { display: flex; align-items: center; gap: 7px; margin: 0; color: var(--ink-soft); font-size: 12px; }
.return-filters > label select { width: auto; }
.return-lookup { margin-inline-start: auto; position: relative; }
.return-lookup > summary { display: flex; gap: 5px; align-items: center; border: 1px solid var(--line); border-radius: 5px; padding: 6px 9px; font-size: 12px; }
.return-lookup-form {
  position: absolute;
  z-index: 3;
  inset-inline-end: 0;
  top: calc(100% + 5px);
  width: min(330px, 85vw);
  display: grid;
  gap: 8px;
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
  box-shadow: var(--shadow);
}
.return-operations .return-lookup-form, .return-lookup-form label { margin: 0; }
.return-results, .return-queue-empty { background: var(--surface); border: 1px solid var(--line); border-radius: var(--dispatch-card-radius); }
.return-results { box-shadow: var(--dispatch-card-shadow); }
.return-table-wrap { overflow-x: auto; border-radius: var(--dispatch-card-radius) var(--dispatch-card-radius) 0 0; }
.return-queue-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.return-queue-table th { text-align: start; background: var(--dispatch-header-wash); }
.return-queue-table th, .return-queue-table td { border-bottom: 1px solid var(--line); padding: 6px 9px; }
.return-queue-table tbody tr:nth-child(even):not(:hover) { background: var(--dispatch-table-wash); }
.return-queue-table .status-pill { border-radius: 999px; }
.return-queue-table tbody tr:last-child > * { border-bottom: 0; }
.return-queue-table .return-amount { text-align: end; font-variant-numeric: tabular-nums; }
.return-reference-button, .return-row-action button { white-space: nowrap; }
.return-operations .return-reference-button { padding: 2px 0; color: var(--ink); font-weight: 640; }
.return-row-action { text-align: end; }
.return-operations .return-row-action button { min-height: 29px; padding: 3px 8px; font-size: 12px; }
.return-pagination, .return-pagination nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.return-pagination { border-block-start: 1px solid var(--line); padding: 10px; justify-content: space-between; color: var(--muted); font-size: 12px; }
.return-pagination button { padding: 4px 8px; }
.return-queue-empty { display: grid; place-items: center; text-align: center; padding: 24px 12px; gap: 8px; color: var(--muted); }
.return-case { background: var(--surface); }
.return-case h3 { margin-top: 9px; }
.return-case h4 { border-block-start: 1px solid var(--line); padding-block-start: 12px; }
.return-case form { max-width: 580px; }
@media (max-width: 960px) {
  .return-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .return-lookup { margin-inline-start: 0; flex-basis: 100%; }
  .return-lookup-form { position: static; box-shadow: none; width: auto; }
}
.return-next-action { margin-block: 1rem; }
.return-history { border-block-start: 1px solid var(--line, #d7dedb); padding-block-start: .75rem; }
summary { cursor: pointer; font-weight: 600; }
label { display: block; margin: .75rem 0; }
input, select, textarea { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
textarea { min-height: 4rem; }
</style>
