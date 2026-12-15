<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import AdminRecordHistory, { type AdminHistoryEntry } from './AdminRecordHistory.vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { formatAdminDateTime, t } from './adminLocale'

type Request = import('./adminControls').AdminControlRequest
type HistoryEntry = { action: string; actorUserId: string | null; metadata: string; createdAt: string }
type Cooperative = {
  id: string; code: string; name: string; city: string; status: string
  reviewedByUserId?: string | null; reviewedAt?: string | null; reviewReason?: string | null
  members: { merchantId: string }[]; history?: HistoryEntry[]
}
type Manifest = {
  manifestId: string; orderId: string; customerId: string; status: string; finalPackageId?: string | null
  approvedByUserId?: string | null; cooperativeId?: string | null; history?: HistoryEntry[]
  sellerPackages: { subOrderId: string; merchantId: string; packageCount: number; ready: boolean; collected: boolean }[]
}
type ReceiptMission = {
  orderId: string; merchantSubOrderId?: string | null; destinationType: string; status: string; pickupAt?: string | null
}
type FinalHandoff = {
  missionId: string; courierId?: string | null; assignmentAttempt?: number | null
  missionReference?: string | null; courierReference?: string | null; packageReference?: string | null
  holder: 'SEQUO' | 'RIDER' | 'CUSTOMER'; pickupAt?: string | null
}
type PendingAction = {
  description: () => string; submit: () => Promise<void>; applied: () => boolean; acknowledged: boolean
  canRevise?: () => boolean
}
const props = defineProps<{ request: Request; initialManifestId?: string }>()
const cooperatives = ref<Cooperative[]>([])
const manifests = ref<Manifest[]>([])
const selected = ref<Manifest | null>(null)
const orderId = ref('')
const cooperativeId = ref('')
const reviewReason = ref('')
const receiptNote = ref('')
const readyReceipts = ref(new Set<string>())
const receiptReadFailed = ref(false)
const finalPackageId = ref('')
const finalHandoff = ref<FinalHandoff | null>(null)
const finalHandoffNote = ref('')
const finalHandoffLoadFailed = ref(false)
const busy = ref(false)
const liveRefreshing = ref(false)
const stale = ref(true)
const pending = ref<PendingAction | null>(null)
const mayRevise = ref(false)
const error = ref<(() => string) | null>(null)
const message = ref<(() => string) | null>(null)
let disposed = false
let foregroundVersion = 0
onUnmounted(() => { disposed = true })
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : '—'
const groupingStatuses: Record<string, readonly [string, string]> = {
  AwaitingSellerPackages: ['Awaiting merchant packages', 'En attente des colis commerçants'],
  ReadyForSequoPickup: ['Ready for collection', 'Prêt pour la collecte'],
  InSequoCustody: ['With Sequo', 'Chez Sequo'],
  Consolidated: ['Final package ready', 'Colis final prêt'],
  Dispatched: ['Dispatched', 'Expédié'],
  Cancelled: ['Cancelled', 'Annulé'],
}
const cooperativeStatuses: Record<string, readonly [string, string]> = {
  DRAFT: ['Draft', 'Brouillon'],
  PENDING_REVIEW: ['Awaiting review', 'En attente d’examen'],
  APPROVED: ['Approved', 'Approuvée'],
  REJECTED: ['Declined', 'Refusée'],
  SUSPENDED: ['Suspended', 'Suspendue'],
}
const holders: Record<FinalHandoff['holder'], readonly [string, string]> = {
  SEQUO: ['Sequo', 'Sequo'],
  RIDER: ['Rider', 'Livreur'],
  CUSTOMER: ['Customer', 'Client'],
}
const groupingEvents: Record<string, readonly [string, string]> = {
  APPROVE_GROUP: ['Grouping approved', 'Regroupement approuvé'],
  COURIER_PICKUP: ['Collected from merchant', 'Récupéré chez le commerçant'],
  SEQUO_RECEIPT: ['Received by Sequo', 'Réceptionné par Sequo'],
  FINAL_DISPATCH: ['Final package dispatched', 'Colis final expédié'],
  FINAL_HANDOFF: ['Handed to assigned rider', 'Remis au livreur affecté'],
  SellerPackageReady: ['Merchant package ready', 'Colis commerçant prêt'],
  SequoCollectsAllPackages: ['All packages received', 'Tous les colis reçus'],
  SequoCreatesFinalPackage: ['Final package sealed', 'Colis final scellé'],
  DispatchesFinalPackage: ['Final package dispatched', 'Colis final expédié'],
  Cancel: ['Grouping cancelled', 'Regroupement annulé'],
}
function statusLabel(status: string, labels: Record<string, readonly [string, string]>) {
  return Object.hasOwn(labels, status) ? t(...labels[status]!) : t('Status unavailable', 'Statut indisponible')
}
const groupingHistory = computed<AdminHistoryEntry[]>(() => {
  const manifest = selected.value
  return (manifest?.history ?? []).map((entry, index) => {
    const partAction = entry.action.match(/^(COURIER_PICKUP|SEQUO_RECEIPT):(.+)$/)
    const kind = partAction?.[1] ?? entry.action
    const subOrderId = partAction?.[2]
    const labels = Object.hasOwn(groupingEvents, kind) ? groupingEvents[kind] : undefined
    const part = subOrderId && manifest?.sellerPackages.find(item => item.subOrderId === subOrderId)
    const reference = part ? referenceText(part, 'subOrderId', '') : ''
    return {
      id: `${entry.action}:${entry.createdAt}:${index}`,
      title: labels ? t(...labels) : t('Grouping updated', 'Regroupement mis à jour'),
      at: entry.createdAt,
      actor: referenceText(entry, 'actorUserId', ''),
      facts: reference ? [{ label: t('Merchant order', 'Commande commerçant'), value: reference }] : [],
      note: kind === 'SEQUO_RECEIPT' ? entry.metadata : undefined,
    }
  })
})
function cooperativeHistory(cooperative: Cooperative): AdminHistoryEntry[] {
  return (cooperative.history ?? []).map((entry, index) => ({
    id: `${entry.action}:${entry.createdAt}:${index}`,
    title: statusLabel(entry.action, cooperativeStatuses),
    at: entry.createdAt,
    actor: referenceText(entry, 'actorUserId', ''),
    note: ['APPROVED', 'REJECTED', 'SUSPENDED'].includes(entry.action) ? entry.metadata : undefined,
  }))
}
const approvedGroupingLabel = () => t('Operator-approved grouping without cooperative', 'Regroupement approuvé par un opérateur, sans coopérative')
const encoded = encodeURIComponent
const group = (id: string) => manifests.value.find(item => item.manifestId === id)
const finalHandoffPath = (manifestId: string) => `/api/consolidations/${encoded(manifestId)}/final-package-handoff`
const canHandOffFinalPackage = computed(() => finalHandoff.value?.holder === 'SEQUO' &&
  finalHandoff.value.assignmentAttempt != null && Boolean(finalHandoff.value.courierId))

function selectManifest(manifest: Manifest | null) {
  const previous = selected.value
  const changed = manifest?.manifestId !== previous?.manifestId
  const received = manifest?.sellerPackages.some(part => part.collected &&
    previous?.sellerPackages.some(old => old.subOrderId === part.subOrderId && !old.collected))
  if (changed || received) receiptNote.value = ''
  if (changed) {
    readyReceipts.value = new Set()
    receiptReadFailed.value = false
    finalHandoff.value = null
    finalHandoffNote.value = ''
    finalHandoffLoadFailed.value = false
  }
  selected.value = manifest
  if (changed || manifest?.finalPackageId) finalPackageId.value = manifest?.finalPackageId ?? ''
}
async function readReceiptReadiness(manifest: Manifest) {
  if (manifest.status !== 'ReadyForSequoPickup') return new Set<string>()
  const pickedUp = await props.request<ReceiptMission[]>('/api/delivery/missions?status=PICKED_UP_FROM_SELLER')
  return new Set(pickedUp.flatMap(mission =>
    mission.orderId === manifest.orderId && mission.destinationType === 'SEQUO_CONSOLIDATION' &&
    mission.status === 'PICKED_UP_FROM_SELLER' && mission.pickupAt && mission.merchantSubOrderId ? [mission.merchantSubOrderId] : []))
}
async function refreshReceiptReadiness() {
  const manifest = selected.value
  readyReceipts.value = new Set()
  receiptReadFailed.value = false
  if (manifest?.status !== 'ReadyForSequoPickup') return
  try {
    const ready = await readReceiptReadiness(manifest)
    if (disposed || selected.value?.manifestId !== manifest.manifestId) return
    readyReceipts.value = ready
  } catch {
    if (!disposed && selected.value?.manifestId === manifest.manifestId) receiptReadFailed.value = true
  }
}
async function refreshFinalHandoff() {
  const manifest = selected.value
  const previous = finalHandoff.value
  finalHandoff.value = null
  finalHandoffLoadFailed.value = false
  if (manifest?.status !== 'Dispatched') return
  try {
    const saved = await props.request<FinalHandoff>(finalHandoffPath(manifest.manifestId))
    if (disposed || selected.value?.manifestId !== manifest.manifestId) return
    if (saved.pickupAt || previous?.courierId !== saved.courierId || previous?.assignmentAttempt !== saved.assignmentAttempt) {
      finalHandoffNote.value = ''
    }
    finalHandoff.value = saved
  } catch {
    if (!disposed && selected.value?.manifestId === manifest.manifestId) finalHandoffLoadFailed.value = true
  }
}
async function refreshSelectedManifest() {
  await refreshReceiptReadiness()
  await refreshFinalHandoff()
}
async function viewManifest(manifest: Manifest) {
  selectManifest(manifest)
  await run(refreshSelectedManifest)
}
async function run(operation: () => Promise<void>) {
  if (busy.value) return
  foregroundVersion++
  busy.value = true; error.value = null; message.value = null; mayRevise.value = false
  try {
    await operation()
    if (!disposed) message.value = pending.value
      ? () => t('Updated. The action is still awaiting confirmation.', 'Dossier actualisé. L’action reste à confirmer.')
      : () => t('Grouping updated.', 'Regroupement actualisé.')
  }
  catch (caught) {
    if (!disposed) {
      stale.value = true
      const acknowledged = pending.value?.acknowledged
      error.value = () => {
        const warning = acknowledged ? t('Action received. Its result could not be verified. ', 'Action reçue. Son résultat n’a pas pu être vérifié. ') : ''
        const detail = displayAdminError(caught, t('Action was not confirmed.', 'L’action reste à confirmer.'))
        return `${warning}${detail} ${t('Refresh or retry the same action before making another change.', 'Actualisez le dossier ou réessayez la même action avant toute autre modification.')}`
      }
    }
  } finally { if (!disposed) busy.value = false }
}
async function refresh() {
  const [markets, groups] = await Promise.all([
    props.request<Cooperative[]>('/api/admin/cooperatives'), props.request<Manifest[]>('/api/consolidations'),
  ])
  if (disposed) return
  cooperatives.value = markets; manifests.value = groups
  if (selected.value) selectManifest(groups.find(item => item.manifestId === selected.value?.manifestId) ?? null)
  await refreshSelectedManifest()
  if (disposed) return
  stale.value = false
  if (pending.value) {
    if (pending.value.applied()) pending.value = null
    else mayRevise.value = pending.value.canRevise?.() ?? true
  }
}
async function refreshDeliveries() {
  if (disposed || busy.value || pending.value || liveRefreshing.value) return
  const version = foregroundVersion
  const previous = selected.value
  const canApply = () => !disposed && !busy.value && !pending.value && version === foregroundVersion
  liveRefreshing.value = true
  try {
    const groups = await props.request<Manifest[]>('/api/consolidations')
    if (!canApply()) return
    manifests.value = groups
    if (!previous) return
    const manifest = groups.find(item => item.manifestId === previous.manifestId)
    if (!manifest) return
    const [ready, handoff] = await Promise.all([
      readReceiptReadiness(manifest),
      manifest.status === 'Dispatched'
        ? props.request<FinalHandoff>(finalHandoffPath(manifest.manifestId))
        : Promise.resolve(null),
    ])
    if (!canApply()) return
    const previousHandoff = finalHandoff.value
    // Keep an in-progress custody note attached to the rider assignment it was entered for.
    if (finalHandoffNote.value.trim() && (handoff?.pickupAt || handoff?.courierId !== previousHandoff?.courierId ||
      handoff?.assignmentAttempt !== previousHandoff?.assignmentAttempt || handoff?.holder !== previousHandoff?.holder)) return
    selected.value = manifest
    readyReceipts.value = ready
    receiptReadFailed.value = false
    finalHandoff.value = handoff
    finalHandoffLoadFailed.value = false
    if (!finalPackageId.value.trim() || finalPackageId.value === previous.finalPackageId) {
      finalPackageId.value = manifest.finalPackageId ?? ''
    }
  } catch {
    // The operator keeps the last snapshot and their drafts if a background read fails.
  } finally {
    liveRefreshing.value = false
  }
}
async function execute(action: PendingAction) {
  await run(async () => {
    await action.submit()
    if (disposed) return
    action.acknowledged = true
    await refresh()
  })
}
async function start(description: () => string, submit: () => Promise<void>, applied: () => boolean, canRevise?: () => boolean) {
  if (busy.value || stale.value || pending.value || !window.confirm(description())) return
  const action = { description, submit, applied, acknowledged: false, canRevise }
  pending.value = action
  await execute(action)
}
function retry() { if (pending.value) void execute(pending.value) }
function revise() {
  if (!mayRevise.value || stale.value || busy.value) return
  pending.value = null; mayRevise.value = false
  message.value = () => t('Review the refreshed records before submitting a revised action.', 'Examinez les données actualisées avant de soumettre une action modifiée.')
}
async function post(path: string, body: unknown) { await props.request(path, true, 'POST', body) }
async function review(cooperative: Cooperative, status: 'APPROVED' | 'REJECTED') {
  const reason = reviewReason.value.trim()
  if (!reason) { error.value = () => t('Enter a reason for the cooperative decision.', 'Indiquez le motif de la décision concernant la coopérative.'); return }
  const id = cooperative.id
  const body = Object.freeze({ status, reason })
  const action = () => status === 'APPROVED' ? t('Approve cooperative', 'Approuver la coopérative') : t('Reject cooperative', 'Refuser la coopérative')
  await start(() => `${action()} ${cooperative.name} (${referenceText(cooperative)})${t('?', ' ?')}\n${t('Reason:', 'Motif :')} ${reason}`, async () => {
    await post(`/api/admin/cooperatives/${encoded(id)}/review`, body)
  }, () => cooperatives.value.some(item => item.id === id && item.status === status && item.reviewReason === reason))
}
async function loadOrder() {
  const id = orderId.value.trim()
  if (!id || pending.value) return
  await run(async () => {
    await refresh()
    const manifest = await props.request<Manifest>(`/api/consolidations/order/${encoded(id)}`)
    if (!disposed) {
      selectManifest(manifest)
      await refreshSelectedManifest()
    }
  })
}
async function createGrouping() {
  const order = orderId.value.trim()
  const cooperative = cooperativeId.value
  if (!order) return
  const body = Object.freeze({ manifestId: crypto.randomUUID(), orderId: order, ...(cooperative ? { cooperativeId: cooperative } : {}) })
  const cooperativeName = cooperatives.value.find(item => item.id === cooperative)?.name
  await start(() => t(`Validate grouping for the verified order?\nCooperative: ${cooperativeName || approvedGroupingLabel()}.`, `Valider le regroupement pour la commande vérifiée ?\nCoopérative : ${cooperativeName || approvedGroupingLabel()}.`), async () => {
    const accepted = await props.request<Manifest>('/api/consolidations', true, 'POST', body)
    const saved = await props.request<Manifest>(`/api/consolidations/${encoded(accepted.manifestId)}`)
    if (!disposed) selectManifest(saved)
  }, () => {
    const saved = manifests.value.find(item => item.orderId === order && (item.cooperativeId ?? '') === cooperative)
    if (saved) selectManifest(saved)
    return Boolean(saved)
  })
}
async function receive(subOrderId: string) {
  const manifest = selected.value
  const metadata = receiptNote.value.trim()
  if (!manifest || !metadata || !readyReceipts.value.has(subOrderId)) return
  const id = manifest.manifestId
  const body = Object.freeze({ metadata })
  const part = manifest.sellerPackages.find(part => part.subOrderId === subOrderId)
  const packageReference = () => referenceText(part, 'subOrderId')
  const orderReference = () => referenceText(manifest, 'orderId')
  await start(() => t(`Confirm actual SEQUO receipt of ${packageReference()} for order ${orderReference()}?\nReceipt reference: ${metadata}`, `Confirmer la réception physique de ${packageReference()} par SEQUO pour la commande ${orderReference()} ?\nRéférence de réception : ${metadata}`), async () => {
    await post(`/api/consolidations/${encoded(id)}/seller-packages/${encoded(subOrderId)}/collected`, body)
  }, () => group(id)?.sellerPackages.some(item => item.subOrderId === subOrderId && item.collected) === true)
}
async function seal() {
  const manifest = selected.value
  const packageId = finalPackageId.value.trim()
  if (!manifest || !packageId) return
  const id = manifest.manifestId
  const body = Object.freeze({ event: 'SequoCreatesFinalPackage', finalPackageId: packageId })
  const orderReference = () => referenceText(manifest, 'orderId')
  await start(() => t(`Seal the final package for order ${orderReference()}?\nVerify all merchant packages are physically in SEQUO custody.`, `Sceller le colis final de la commande ${orderReference()} ?\nVérifiez que SEQUO détient physiquement tous les colis des commerçants.`), async () => {
    const result = await props.request<{ accepted: boolean }>(`/api/consolidations/${encoded(id)}/transitions`, true, 'POST', body)
    if (!result.accepted) throw new AdminDisplayError('The package could not be sealed. Refresh and verify that all merchant packages were received.', 'Impossible de sceller le colis. Actualisez et vérifiez la réception de tous les colis commerçants.')
  }, () => group(id)?.finalPackageId === packageId && ['Consolidated', 'Dispatched'].includes(group(id)?.status ?? ''))
}
async function dispatch() {
  const manifest = selected.value
  if (!manifest) return
  const id = manifest.manifestId
  const body = Object.freeze({})
  const verify = manifest.status === 'Dispatched'
  const action = () => verify ? t('Verify recorded final package', 'Vérifier l’expédition enregistrée du colis final') : t('Dispatch final package', 'Expédier le colis final')
  const parcel = () => referenceText(manifest, 'finalPackageId')
  const order = () => referenceText(manifest, 'orderId')
  await start(() => `${action()} ${parcel()} ${t(`for order ${order()}?\nThe final package can be dispatched once.`, `pour la commande ${order()} ?\nLe colis final peut être expédié une seule fois.`)}`, async () => {
    await post(`/api/consolidations/${encoded(id)}/dispatch-final-package`, body)
  }, () => group(id)?.status === 'Dispatched')
}
async function handOffFinalPackage() {
  const manifest = selected.value
  const handoff = finalHandoff.value
  const proofMetadata = finalHandoffNote.value.trim()
  if (!manifest || !handoff?.courierId || handoff.assignmentAttempt == null || !canHandOffFinalPackage.value || !proofMetadata) return
  const body = Object.freeze({ courierId: handoff.courierId, assignmentAttempt: handoff.assignmentAttempt, proofMetadata })
  const path = finalHandoffPath(manifest.manifestId)
  const parcel = () => handoff.packageReference || referenceText(manifest, 'finalPackageId')
  const courier = () => referenceText(handoff, 'courierId', t('listed in Dispatch', 'indiqué dans les livraisons'))
  await start(() => t(`Confirm that you checked rider ${courier()} and physically handed them final package ${parcel()}?`, `Confirmer que vous avez vérifié le livreur ${courier()} et lui avez remis physiquement le colis final ${parcel()} ?`), async () => {
    await post(path, body)
  }, () => finalHandoff.value?.missionId === handoff.missionId && Boolean(finalHandoff.value.pickupAt),
  () => !finalHandoffLoadFailed.value)
}
onMounted(() => { void run(async () => {
  await refresh()
  if (props.initialManifestId) {
    selectManifest(group(props.initialManifestId) ?? null)
    await refreshSelectedManifest()
  }
}) })

defineExpose({ busy, refreshDeliveries })
</script>

<template>
  <section class="consolidation-operations" :aria-label="t('Consolidation and cooperative approval', 'Regroupement et approbation des coopératives')">
    <div class="panel-heading"><h3>{{ t('Grouping and cooperative approval', 'Regroupement et approbation des coopératives') }}</h3><button class="secondary" type="button" :disabled="busy" @click="run(refresh)">{{ t('Refresh grouping', 'Actualiser le regroupement') }}</button></div>
    <p>{{ t('Validate the actual merchants and packed packages before grouping. Receipt confirmation records physical custody; it does not replace courier pickup.', 'Vérifiez les commerçants concernés et les colis préparés avant le regroupement. La confirmation enregistre la réception physique, après le retrait par le livreur.') }}</p>
    <p v-if="busy" role="status">{{ t('Loading operation…', 'Chargement de l’opération…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="message" role="status">{{ message() }}</p>
    <p v-if="stale" role="status">{{ t('Refresh the grouping before taking another action.', 'Actualisez le regroupement avant toute autre action.') }}</p>
    <aside v-if="pending" class="consolidation-card">
      <strong>{{ t('Unconfirmed action:', 'Action à confirmer :') }} {{ pending.description() }}</strong>
      <p>{{ t('Retry uses the same details. Refresh first to make changes.', 'La relance reprend les mêmes informations. Actualisez d’abord le dossier pour les modifier.') }}</p>
      <button type="button" :disabled="busy" @click="retry">{{ t('Retry saved grouping action', 'Réessayer l’action de regroupement enregistrée') }}</button>
      <button v-if="mayRevise" class="secondary" type="button" :disabled="busy || stale" @click="revise">{{ t('Edit after refreshing', 'Modifier après actualisation') }}</button>
    </aside>
    <h4>{{ t('Cooperatives', 'Coopératives') }}</h4>
    <p v-if="!busy && !cooperatives.length">{{ t('No cooperatives to review.', 'Aucune coopérative à examiner.') }}</p>
    <label>{{ t('Decision reason', 'Motif de la décision') }}<input v-model="reviewReason" :disabled="busy || Boolean(pending)" maxlength="2000" autocomplete="off" /></label>
    <article v-for="cooperative in cooperatives" :key="cooperative.id" class="consolidation-card">
      <h5>{{ cooperative.name }}</h5>
      <dl class="operational-facts">
        <div><dt>{{ t('Status', 'État') }}</dt><dd>{{ statusLabel(cooperative.status, cooperativeStatuses) }}</dd></div>
        <div v-if="cooperative.city"><dt>{{ t('City', 'Ville') }}</dt><dd>{{ cooperative.city }}</dd></div>
        <div><dt>{{ t('Member shops', 'Boutiques membres') }}</dt><dd>{{ cooperative.members.length }}</dd></div>
        <div v-if="cooperative.reviewedAt"><dt>{{ t('Last reviewed', 'Dernier examen') }}</dt><dd>{{ timestamp(cooperative.reviewedAt) }}</dd></div>
      </dl>
      <p v-if="cooperative.reviewReason"><strong>{{ t('Decision reason', 'Motif de la décision') }}</strong> {{ cooperative.reviewReason }}</p>
      <details v-if="cooperative.members.length">
        <summary>{{ t('Member references', 'Références des membres') }}</summary>
        <ul><li v-for="member in cooperative.members" :key="member.merchantId">{{ referenceText(member, 'merchantId') }}</li></ul>
      </details>
      <button type="button" :disabled="busy || stale || Boolean(pending) || !reviewReason.trim() || cooperative.status === 'APPROVED'" @click="review(cooperative, 'APPROVED')">{{ t('Approve cooperative', 'Approuver la coopérative') }}</button>
      <button class="secondary" type="button" :disabled="busy || stale || Boolean(pending) || !reviewReason.trim() || cooperative.status === 'REJECTED'" @click="review(cooperative, 'REJECTED')">{{ t('Reject cooperative', 'Refuser la coopérative') }}</button>
      <details v-if="cooperative.history?.length">
        <summary>{{ t('Review history', 'Historique des décisions') }}</summary>
        <AdminRecordHistory :entries="cooperativeHistory(cooperative)" />
      </details>
    </article>
    <h4>{{ t('Order grouping', 'Regroupement de commandes') }}</h4>
    <form class="filter-row" @submit.prevent="createGrouping">
      <label>{{ t('Paid order reference', 'Référence de la commande payée') }}<AdminReferenceInput v-model="orderId" :field="referenceField('orderId', t('Paid order reference', 'Référence de la commande payée'))" :request="request" :disabled="busy || Boolean(pending)" /></label>
      <label>{{ t('Approved cooperative (optional)', 'Coopérative approuvée (facultatif)') }}<select v-model="cooperativeId" :disabled="busy || Boolean(pending)"><option value="">{{ approvedGroupingLabel() }}</option><option v-for="cooperative in cooperatives.filter(item => item.status === 'APPROVED')" :key="cooperative.id" :value="cooperative.id">{{ cooperative.name }}</option></select></label>
      <button type="submit" :disabled="busy || stale || Boolean(pending) || !orderId.trim()">{{ t('Validate grouping', 'Valider le regroupement') }}</button>
      <button class="secondary" type="button" :disabled="busy || Boolean(pending) || !orderId.trim()" @click="loadOrder">{{ t('Open grouping record', 'Ouvrir le dossier de regroupement') }}</button>
    </form>
    <p v-if="!busy && !manifests.length">{{ t('No grouped orders.', 'Aucune commande groupée.') }}</p>
    <ul><li v-for="manifest in manifests" :key="manifest.manifestId"><button class="secondary" type="button" :disabled="busy || stale || Boolean(pending)" @click="viewManifest(manifest)">{{ referenceText(manifest, 'orderId') }} · {{ statusLabel(manifest.status, groupingStatuses) }}</button></li></ul>
    <article v-if="selected" class="consolidation-card">
      <h4>{{ referenceText(selected, 'manifestId') }} · {{ statusLabel(selected.status, groupingStatuses) }}</h4>
      <dl class="operational-facts">
        <div><dt>{{ t('Order', 'Commande') }}</dt><dd>{{ referenceText(selected, 'orderId') }}</dd></div>
        <div v-if="selected.cooperativeId"><dt>{{ t('Cooperative', 'Coopérative') }}</dt><dd>{{ referenceText(selected, 'cooperativeId') }}</dd></div>
      </dl>
      <p v-if="receiptReadFailed" role="status">{{ t('Pickup status could not be verified. Refresh grouping before confirming receipt.', 'Le statut du retrait reste à vérifier. Actualisez le regroupement avant de confirmer la réception.') }}</p>
      <label>{{ t('Physical receipt reference', 'Référence de la réception physique') }}<input v-model="receiptNote" :disabled="busy || Boolean(pending) || !readyReceipts.size" maxlength="2000" autocomplete="off" /></label>
      <div v-if="selected.sellerPackages.length" class="resource-table-wrap">
        <table class="resource-table">
          <thead><tr>
            <th scope="col">{{ t('Merchant order', 'Commande commerçant') }}</th>
            <th scope="col">{{ t('Parcels', 'Colis') }}</th>
            <th scope="col">{{ t('Status', 'État') }}</th>
            <th scope="col"><span class="sr-only">{{ t('Actions', 'Actions') }}</span></th>
          </tr></thead>
          <tbody>
            <tr v-for="part in selected.sellerPackages" :key="part.subOrderId">
              <td>{{ referenceText(part, 'subOrderId') }}<small>{{ referenceText(part, 'merchantId', '') }}</small></td>
              <td>{{ part.packageCount }}</td>
              <td>{{ part.collected ? t('Received by SEQUO', 'Réceptionné par SEQUO') : readyReceipts.has(part.subOrderId) ? t('Awaiting SEQUO receipt', 'En attente de réception par SEQUO') : part.ready ? t('Awaiting rider pickup', 'En attente de retrait par le livreur') : t('Awaiting preparation', 'En attente de préparation') }}</td>
              <td><button class="secondary" type="button" :disabled="busy || stale || Boolean(pending) || part.collected || !part.ready || !receiptNote.trim() || !readyReceipts.has(part.subOrderId)" @click="receive(part.subOrderId)">
                {{ t('Confirm SEQUO receipt', 'Confirmer la réception par SEQUO') }}
              </button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <form class="filter-row" @submit.prevent="seal"><label>{{ t('Final package label', 'Étiquette du colis final') }}<input v-model="finalPackageId" :disabled="busy || Boolean(pending)" required maxlength="128" autocomplete="off" /></label><button type="submit" :disabled="busy || stale || Boolean(pending) || selected.status !== 'InSequoCustody' || !finalPackageId.trim() ">{{ t('Seal final package', 'Sceller le colis final') }}</button></form>
      <button type="button" :disabled="busy || stale || Boolean(pending) || !['Consolidated', 'Dispatched'].includes(selected.status)" @click="dispatch">{{ selected.status === 'Dispatched' ? t('Verify final dispatch', 'Vérifier l’expédition finale') : t('Dispatch final package', 'Expédier le colis final') }}</button>
      <section v-if="selected.status === 'Dispatched'" :aria-label="t('Final package pickup', 'Retrait du colis final')">
        <h4>{{ t('Final package pickup', 'Retrait du colis final') }}</h4>
        <p v-if="finalHandoffLoadFailed" role="status">{{ t('The pickup assignment could not be verified. Refresh grouping to retry.', 'L’affectation du retrait reste à vérifier. Actualisez le regroupement pour réessayer.') }}</p>
        <template v-else-if="finalHandoff">
          <dl class="operational-facts">
            <div><dt>{{ t('Package', 'Colis') }}</dt><dd>{{ finalHandoff.packageReference || referenceText(selected, 'finalPackageId') }}</dd></div>
            <div><dt>{{ t('Delivery', 'Livraison') }}</dt><dd>{{ referenceText(finalHandoff, 'missionId') }}</dd></div>
            <div><dt>{{ t('Package held by', 'Colis détenu par') }}</dt><dd>{{ statusLabel(finalHandoff.holder, holders) }}</dd></div>
          </dl>
          <p v-if="finalHandoff.pickupAt" role="status">{{ t('Pickup recorded at', 'Retrait enregistré le') }} {{ timestamp(finalHandoff.pickupAt) }}.</p>
          <form v-else-if="canHandOffFinalPackage" class="filter-row" @submit.prevent="handOffFinalPackage">
            <p>{{ t('Assigned rider', 'Livreur affecté') }} {{ referenceText(finalHandoff, 'courierId', t('listed in Dispatch', 'indiqué dans les livraisons')) }}</p>
            <label>{{ t('Rider handoff note', 'Note de remise au livreur') }}<textarea v-model="finalHandoffNote" :disabled="busy || Boolean(pending)" maxlength="2000" required autocomplete="off" /></label>
            <button type="submit" :disabled="busy || stale || Boolean(pending) || !finalHandoffNote.trim()">{{ t('Confirm final package handoff', 'Confirmer la remise du colis final') }}</button>
          </form>
          <p v-else>{{ t('Use Dispatch to assign and offer the final mission. Handoff opens after the rider accepts.', 'Affectez et proposez la mission finale depuis les livraisons. La remise devient disponible après l’acceptation du livreur.') }}</p>
        </template>
      </section>
      <details v-if="groupingHistory.length">
        <summary>{{ t('Grouping history', 'Historique du regroupement') }}</summary>
        <AdminRecordHistory :entries="groupingHistory" />
      </details>
    </article>
  </section>
</template>

<style scoped>
.consolidation-operations { border-top: 1px solid var(--line, #d7dedb); margin-top: 1rem; padding-top: 1rem; }
.consolidation-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
label { display: block; margin: .5rem 0; }
input, select, textarea { display: block; max-width: 100%; }
button { margin: .2rem; }
li { overflow-wrap: anywhere; margin: .5rem 0; }
details { margin-block: .75rem; }
summary { cursor: pointer; }
</style>
