<script setup lang="ts">
import { adminLanguage, formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { onMounted, onUnmounted, ref } from 'vue'
import { canRecordRefundInstruction, refundInstructionConfirmed, refundInstructionState } from './refundInstructionState'

type Request = import('./adminControls').AdminControlRequest
type Action = 'collection' | 'receipt' | 'inspection' | 'refund'
type History = { action: string; actorUserId: string | null; metadata: string | null; createdAt: string }
type ReturnRecord = {
  id: string; orderId: string; customerId: string; status: string; reason: string
  requestedAt: string; requestedRefundCfa: number; relayPointId: string | null; droppedAt: string | null
  receivedBySequoAt: string | null; receivingOperatorId: string | null; conditionAssessment: string | null
  responsibility: string | null; refundAmountCfa: number | null; updatedAt: string
  collectedBySequoAt?: string | null; collectingOperatorId?: string | null; collectionMetadata?: string | null
  inspectionDecision?: 'ACCEPTED' | 'REJECTED' | null; inspectedAt?: string | null; inspectingOperatorId?: string | null
  refundInstruction?: { id: string; amountCfa: number; currency: string; requestedAt: string; requestedByUserId: string | null; status: string; paymentStatus: string } | null
  refundDeadlineState?: string; refundDueAt?: string | null; refundInstructionState?: string | null; history?: History[]
}
type Intent = { returnId: string; action: Action; body: Record<string, string | number>; acknowledged: boolean }
const props = defineProps<{ request: Request; actorId: string; initialReturnId?: string }>()
const storageKey = `sequo_return_pending:${props.actorId}`
const statuses = ['Requested', 'AwaitingRelayDropoff', 'DroppedAtRelay', 'CollectedBySequo', 'ReceivedBySequo', 'RefundPending', 'Rejected']
const filter = ref('ALL')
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
const error = ref('')
const notice = ref('')
const mayRevise = ref(false)
const pending = ref<Intent | null>(restoreIntent())
let disposed = false
onUnmounted(() => { disposed = true })
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : '—'
const money = (value: number) => `${value.toLocaleString(t('en-US', 'fr-FR'))} CFA`
const frenchReturnLabels: Record<string, string> = {
  Requested: 'Demandé', REQUESTED: 'Demandé', AwaitingRelayDropoff: 'En attente de dépôt au point relais',
  DroppedAtRelay: 'Déposé au point relais', CollectedBySequo: 'Collecté par SEQUO', ReceivedBySequo: 'Reçu par SEQUO',
  RefundPending: 'Remboursement en attente', Rejected: 'Refusé', REJECTED: 'Refusé', ACCEPTED: 'Accepté',
  Merchant: 'Commerçant', Courier: 'Livreur', PENDING: 'En attente',
}
const frenchActions: Record<Action, string> = { collection: 'de collecte', receipt: 'de réception', inspection: 'd’inspection', refund: 'de remboursement' }
function label(value: string) {
  const english = value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase().replace(/^./, first => first.toUpperCase())
  return t(english, frenchReturnLabels[value] ?? english)
}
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
function applied(record: ReturnRecord, action: Action, body: Intent['body']) {
  if (action === 'collection') return Boolean(record.collectedBySequoAt)
  if (action === 'receipt') return Boolean(record.receivedBySequoAt)
  if (action === 'inspection') return Boolean(record.inspectionDecision)
  return refundInstructionConfirmed(record, body.amountCfa)
}
async function run(operation: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''; mayRevise.value = false
  try { await operation() }
  catch (caught) {
    if (!disposed) {
      stale.value = true
      const readbackWarning = pending.value?.acknowledged ? t('The action was saved, but readback failed. ', 'L’action a été enregistrée. La vérification auprès du serveur a échoué. ') : ''
      const detail = caught instanceof Error && caught.message !== 'request_failed' ? caught.message : t('Action was not confirmed.', 'L’action reste à confirmer.')
      error.value = `${readbackWarning}${detail} ${t('Refresh the server state or retry the saved action.', 'Actualisez les données du serveur ou relancez l’action enregistrée.')}`
    }
  } finally { if (!disposed) busy.value = false }
}
async function readback(id = selected.value?.id ?? pending.value?.returnId) {
  const [records, detail] = await Promise.all([
    props.request<ReturnRecord[]>(`/api/returns${filter.value === 'ALL' ? '' : `?status=${encoded(filter.value)}`}`),
    id ? props.request<ReturnRecord>(`/api/returns/${encoded(id)}`) : Promise.resolve(null),
  ])
  if (disposed) return
  if (detail?.id !== selected.value?.id) {
    collectionNote.value = ''; conditionAssessment.value = ''; responsibility.value = ''
    inspectionDecision.value = ''; inspectionAssessment.value = ''; inspectionResponsibility.value = ''
    refundAmount.value = ''
  }
  rows.value = records; selected.value = detail; stale.value = false
  if (detail) {
    lookupId.value = detail.id
    if (pending.value?.returnId === detail.id) {
      if (applied(detail, pending.value.action, pending.value.body)) saveIntent(null)
      else mayRevise.value = true
    }
    if (!pending.value) refundAmount.value = String(detail.refundAmountCfa ?? detail.requestedRefundCfa)
  }
  notice.value = t('Server state refreshed.', 'Données du serveur actualisées.')
}
function refresh() { void run(() => readback()) }
function open(id: string) { void run(() => readback(id)) }
async function mutate(action: Action, body?: Record<string, string | number>) {
  const detail = selected.value
  if (!pending.value && (!detail || stale.value || !body)) return
  if (!pending.value && action === 'refund' && (!detail || !canRecordRefundInstruction(detail))) return
  if (!pending.value) {
    const target = `${t('Return', 'Retour')} ${referenceText(detail)} · ${t('Order', 'Commande')} ${referenceText(detail, 'orderId')}`
    const responsibility = adminLanguage.value === 'fr' ? label(String(body?.responsibility)) : body?.responsibility
    const confirmation = action === 'refund'
      ? t(`Record a refund instruction of ${money(Number(body?.amountCfa))}?\n${target}\nThis records an instruction only; no provider transfer is executed.`, `Enregistrer une instruction de remboursement de ${money(Number(body?.amountCfa))} ?\n${target}\nCette action enregistre une instruction sans déclencher de versement.`)
      : action === 'inspection'
        ? t(`Record ${body?.decision} condition inspection?\n${target}\nAssessment: ${body?.conditionAssessment}\nResponsibility: ${responsibility}`, `Enregistrer l’inspection de l’état (${label(String(body?.decision))}) ?\n${target}\nÉvaluation : ${body?.conditionAssessment}\nResponsabilité : ${responsibility}`)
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
  })
}
function requireId(record: ReturnRecord | null): string { if (!record) throw new Error(t('Select a return first.', 'Sélectionnez d’abord un retour.')); return record.id }
function collect() { void mutate('collection', { metadata: collectionNote.value.trim() }) }
function receive() { void mutate('receipt', { conditionAssessment: conditionAssessment.value.trim(), responsibility: responsibility.value }) }
function inspect() { void mutate('inspection', { decision: inspectionDecision.value, conditionAssessment: inspectionAssessment.value.trim(), responsibility: inspectionResponsibility.value }) }
function instructRefund() { void mutate('refund', { amountCfa: Number(refundAmount.value) }) }
function revise() {
  if (!mayRevise.value || stale.value || busy.value) return
  saveIntent(null); mayRevise.value = false; notice.value = t('Review the refreshed return before submitting a revised action.', 'Vérifiez les données actualisées du retour avant de soumettre l’action modifiée.')
}
onMounted(() => { void run(() => readback(pending.value?.returnId ?? props.initialReturnId)) })
</script>

<template>
  <section class="return-operations" :aria-label="t('Return operations', 'Gestion des retours')">
    <div class="panel-heading"><h3>{{ t('Return collection, receipt, inspection and refund instruction', 'Collecte, réception, inspection et instruction de remboursement') }}</h3><button class="secondary" type="button" :disabled="busy" @click="refresh">{{ t('Refresh returns', 'Actualiser les retours') }}</button></div>
    <p>{{ t('Record collection, physical receipt and an explicit condition decision before instructing a refund. A refund instruction does not confirm a provider payment.', 'Enregistrez la collecte, la réception physique et la décision sur l’état de l’article avant d’ordonner un remboursement. Une instruction ne confirme pas le versement du prestataire de paiement.') }}</p>
    <p>{{ t('Processing deadline pending written clarification of the contract’s “3” unit. No automatic deadline is applied.', 'Le délai de traitement reste à définir après clarification écrite de l’unité associée au chiffre « 3 » dans le contrat. Aucun délai automatique ne s’applique.') }}</p>
    <p v-if="busy" role="status">{{ t('Loading return operation…', 'Chargement du retour…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <aside v-if="pending" class="return-card">
      <strong>{{ t(`Unconfirmed ${pending.action} action for`, `Action ${frenchActions[pending.action]} à confirmer pour`) }} {{ selected ? referenceText(selected) : t('Saved return', 'Retour enregistré') }}</strong>
      <p>{{ t('The saved action and its retry key are retained until server readback. Inputs remain unchanged on retry.', 'L’action enregistrée et sa clé de relance sont conservées jusqu’à la vérification auprès du serveur. Les données saisies sont réutilisées lors de la relance.') }}</p>
      <button type="button" :disabled="busy" @click="mutate(pending.action)">{{ t('Retry saved action', 'Relancer l’action enregistrée') }}</button>
      <button v-if="mayRevise" class="secondary" type="button" :disabled="busy || stale" @click="revise">{{ t('Revise after server refresh', 'Modifier après actualisation') }}</button>
    </aside>
    <label>{{ t('Return queue', 'File des retours') }}<select v-model="filter" :disabled="busy" @change="refresh"><option value="ALL">{{ t('All returns', 'Tous les retours') }}</option><option v-for="status in statuses" :key="status" :value="status">{{ label(status) }}</option></select></label>
    <form @submit.prevent="open(lookupId.trim())"><label>{{ t('Return reference', 'Référence du retour') }}<AdminReferenceInput v-model="lookupId" :field="referenceField('returnId', t('Return reference', 'Référence du retour'))" :request="request" :disabled="busy || Boolean(pending)" /></label><button class="secondary" type="submit" :disabled="busy || !lookupId.trim() || Boolean(pending)">{{ t('Load return', 'Ouvrir le retour') }}</button></form>
    <p v-if="!busy && !rows.length">{{ t('No returns in this queue.', 'Aucun retour dans cette file.') }}</p>
    <ul><li v-for="row in rows" :key="row.id"><button class="secondary" type="button" :disabled="busy || Boolean(pending && pending.returnId !== row.id)" @click="open(row.id)">{{ referenceText(row) }} {{ t('· Order', '· Commande') }} {{ referenceText(row, 'orderId') }} · {{ label(row.status) }} · {{ money(row.requestedRefundCfa) }}</button></li></ul>
    <article v-if="selected" class="return-card">
      <h4>{{ referenceText(selected) }} · {{ label(selected.status) }}</h4>
      <p>{{ t('Order', 'Commande') }} {{ referenceText(selected, 'orderId') }} · {{ selected.reason }}</p>
      <dl>
        <dt>{{ t('Requested', 'Demandé le') }}</dt><dd>{{ timestamp(selected.requestedAt) }}</dd>
        <dt>{{ t('Relay drop-off', 'Dépôt au point relais') }}</dt><dd>{{ referenceText(selected, 'relayPointId') }} · {{ timestamp(selected.droppedAt) }}</dd>
        <dt>{{ t('SEQUO collection', 'Collecte par SEQUO') }}</dt><dd>{{ timestamp(selected.collectedBySequoAt) }} · {{ referenceText(selected, 'collectingOperatorId') }}<span v-if="selected.collectionMetadata"> · {{ selected.collectionMetadata }}</span></dd>
        <dt>{{ t('Physical receipt', 'Réception physique') }}</dt><dd>{{ timestamp(selected.receivedBySequoAt) }} · {{ referenceText(selected, 'receivingOperatorId') }}</dd>
        <dt>{{ t('Condition decision', 'Décision sur l’état') }}</dt><dd>{{ selected.inspectionDecision ? label(selected.inspectionDecision) : t('Inspection pending', 'Inspection en attente') }} · {{ timestamp(selected.inspectedAt) }} · {{ referenceText(selected, 'inspectingOperatorId') }} · {{ selected.conditionAssessment ?? t('Not assessed', 'Non évalué') }} · {{ selected.responsibility ? t(selected.responsibility, frenchReturnLabels[selected.responsibility] ?? selected.responsibility) : t('Responsibility not recorded', 'Responsabilité non renseignée') }}</dd>
        <dt>{{ t('Refund instruction', 'Instruction de remboursement') }}</dt>
        <dd v-if="refundInstructionState(selected) === 'REQUESTED' && selected.refundInstruction">{{ label(selected.refundInstruction.status) }} · {{ money(selected.refundInstruction.amountCfa) }} · {{ timestamp(selected.refundInstruction.requestedAt) }} · {{ referenceText(selected.refundInstruction, 'requestedByUserId') }} {{ t('· Provider:', '· Prestataire de paiement :') }} {{ label(selected.refundInstruction.paymentStatus) }}</dd>
        <dd v-else-if="refundInstructionState(selected) === 'REQUESTED'">{{ t('Instruction recorded; audit details unavailable. Refresh before further action. Provider payment unconfirmed.', 'Instruction enregistrée. Les détails d’audit sont indisponibles. Actualisez avant de poursuivre. Le versement du prestataire reste à confirmer.') }}</dd>
        <dd v-else-if="refundInstructionState(selected) === 'LEGACY_REVIEW_REQUIRED'">{{ t('Legacy refund requires operator review. No new instruction can be recorded. Provider payment unconfirmed.', 'Cet ancien remboursement doit être vérifié par un opérateur. Aucune nouvelle instruction ne peut être enregistrée. Le versement du prestataire reste à confirmer.') }}</dd>
        <dd v-else-if="refundInstructionState(selected) === 'NOT_INSTRUCTED'">{{ t('Not instructed. Provider payment unconfirmed.', 'Aucune instruction enregistrée. Le versement du prestataire reste à confirmer.') }}</dd>
        <dd v-else>{{ t('Refund instruction state unavailable. Refresh before further action.', 'Statut de l’instruction de remboursement indisponible. Actualisez avant de poursuivre.') }}</dd>
        <dt>{{ t('Refund deadline', 'Date limite de remboursement') }}</dt><dd>{{ selected.refundDueAt ? timestamp(selected.refundDueAt) : t('Pending written clarification; deadline unconfigured', 'Date limite à définir après clarification écrite') }}</dd>
      </dl>
      <form v-show="selected.status === 'DroppedAtRelay' && !selected.collectedBySequoAt" @submit.prevent="collect"><label>{{ t('Collection receipt note', 'Note de collecte') }}<textarea v-model="collectionNote" required maxlength="1000" :disabled="busy || Boolean(pending)" /></label><button type="submit" :disabled="busy || stale || Boolean(pending) || selected.status !== 'DroppedAtRelay' || Boolean(selected.collectedBySequoAt) || !collectionNote.trim()">{{ t('Record SEQUO collection', 'Enregistrer la collecte par SEQUO') }}</button></form>
      <form v-show="selected.status === 'CollectedBySequo'" @submit.prevent="receive">
        <label>{{ t('Physical receipt note', 'Note de réception physique') }}<textarea v-model="conditionAssessment" required maxlength="1000" :disabled="busy || Boolean(pending)" /></label>
        <label>{{ t('Responsibility', 'Responsabilité') }}<select v-model="responsibility" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select responsibility', 'Indiquez le responsable') }}</option><option value="Merchant">{{ t('Merchant', 'Commerçant') }}</option><option>Sequo</option><option value="Courier">{{ t('Courier', 'Livreur') }}</option></select></label>
        <button type="submit" :disabled="busy || stale || Boolean(pending) || selected.status !== 'CollectedBySequo' || !selected.collectedBySequoAt || !conditionAssessment.trim() || !responsibility">{{ t('Confirm physical receipt', 'Confirmer la réception physique') }}</button>
      </form>
      <form v-show="selected.status === 'ReceivedBySequo' && !selected.inspectionDecision" @submit.prevent="inspect">
        <label>{{ t('Condition inspection decision', 'Décision après inspection') }}<select v-model="inspectionDecision" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select decision', 'Choisissez une décision') }}</option><option value="ACCEPTED">{{ t('Accept return condition', 'Accepter l’état du retour') }}</option><option value="REJECTED">{{ t('Reject return condition', 'Refuser l’état du retour') }}</option></select></label>
        <label>{{ t('Condition inspection assessment', 'Évaluation de l’état') }}<textarea v-model="inspectionAssessment" required maxlength="1000" :disabled="busy || Boolean(pending)" /></label>
        <label>{{ t('Inspected responsibility', 'Responsable après inspection') }}<select v-model="inspectionResponsibility" :disabled="busy || Boolean(pending)"><option value="" disabled>{{ t('Select responsibility', 'Indiquez le responsable') }}</option><option value="Merchant">{{ t('Merchant', 'Commerçant') }}</option><option>Sequo</option><option value="Courier">{{ t('Courier', 'Livreur') }}</option></select></label>
        <button type="submit" :disabled="busy || stale || Boolean(pending) || selected.status !== 'ReceivedBySequo' || Boolean(selected.inspectionDecision) || !inspectionDecision || !inspectionAssessment.trim() || !inspectionResponsibility">{{ t('Record condition decision', 'Enregistrer la décision sur l’état') }}</button>
      </form>
      <form v-show="selected.status === 'ReceivedBySequo' && selected.inspectionDecision === 'ACCEPTED' && canRecordRefundInstruction(selected)" @submit.prevent="instructRefund">
        <label>{{ t('Refund instruction amount (CFA)', 'Montant de l’instruction de remboursement (CFA)') }}<input v-model="refundAmount" type="number" required min="1" :max="selected.requestedRefundCfa" step="1" :disabled="busy || Boolean(pending)" /></label>
        <button type="submit" :disabled="busy || stale || Boolean(pending) || !canRecordRefundInstruction(selected) || selected.status !== 'ReceivedBySequo' || !selected.receivedBySequoAt || selected.inspectionDecision !== 'ACCEPTED' || !selected.conditionAssessment || !selected.responsibility || !Number.isSafeInteger(Number(refundAmount)) || Number(refundAmount) <= 0 || Number(refundAmount) > selected.requestedRefundCfa">{{ t('Record refund instruction', 'Enregistrer l’instruction de remboursement') }}</button>
      </form>
      <h4>{{ t('Server actor history', 'Historique des interventions') }}</h4><p v-if="!selected.history?.length">{{ t('No actor history available for this legacy record.', 'Aucun historique des interventions pour cet ancien enregistrement.') }}</p>
      <ul><li v-for="(entry, index) in selected.history ?? []" :key="index">{{ label(entry.action) }} · {{ referenceText(entry, 'actorUserId') }} · {{ timestamp(entry.createdAt) }} · {{ entry.metadata }}</li></ul>
    </article>
  </section>
</template>

<style scoped>
.return-operations { margin-top: 1rem; }
.return-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
label { display: block; margin: .75rem 0; }
input, select, textarea { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
textarea { min-height: 4rem; }
button { margin: .2rem; }
li, dd { overflow-wrap: anywhere; }
dt { font-weight: 600; margin-top: .5rem; }
dd { margin-left: 0; }
</style>
