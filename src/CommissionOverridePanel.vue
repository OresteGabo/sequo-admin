<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { onMounted, onUnmounted, ref } from 'vue'
import { commissionIntentRecorded, commissionWritesSupported, createCommissionIntent, readCommission, validMerchantId, writeCommissionIntent, type CommissionIntent, type CommissionRead, type CommissionRequest } from './commissionOverrides'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest; actorId: string }>()
const emit = defineEmits<{ changed: [] }>()
const storageKey = `sequo_commission_pending:${props.actorId}`
const merchantId = ref(''); const percent = ref(''); const reason = ref('')
const current = ref<CommissionRead | null>(null); const stale = ref(true); const busy = ref(false)
const error = ref(''); const notice = ref(''); const preview = ref<CommissionIntent | null>(null)
const pending = ref<CommissionIntent | null>(restore())
let disposed = false
onUnmounted(() => { disposed = true })
const rate = (bps: number | undefined) => typeof bps === 'number' ? `${(bps / 100).toFixed(2)}%` : t("Unavailable", "Indisponible")
const timestamp = formatAdminDateTime
function restore(): CommissionIntent | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as CommissionIntent | null
    if (saved?.actorId === props.actorId && typeof saved.merchantId === 'string' && validMerchantId(saved.merchantId) && ['SET', 'RESET'].includes(saved.action) &&
      Number.isSafeInteger(saved.beforeRateBps) && Number.isSafeInteger(saved.afterRateBps) && saved.body &&
      typeof saved.body.reason === 'string' && Boolean(saved.body.reason.trim()) && saved.body.reason.length <= 255 &&
      typeof saved.body.expectedRevision === 'string' && Boolean(saved.body.expectedRevision) &&
      typeof saved.body.idempotencyKey === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(saved.body.idempotencyKey) &&
      (saved.action !== 'SET' || saved.body.commissionRateBps === saved.afterRateBps)) return { ...saved, acknowledged: saved.acknowledged === true, body: Object.freeze(saved.body) }
  } catch { /* Invalid local drafts cannot become commission writes. */ }
  return null
}
function save(intent: CommissionIntent | null) {
  pending.value = intent
  if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent)); else sessionStorage.removeItem(storageKey)
}
function showRead(read: CommissionRead) {
  current.value = read; merchantId.value = read.merchantId; percent.value = (read.commissionRateBps / 100).toFixed(2); stale.value = false
}
async function refresh() {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''; current.value = null; stale.value = true; preview.value = null
  try {
    const read = await readCommission(pending.value?.merchantId ?? merchantId.value, props.request)
    if (disposed) return
    showRead(read)
    if (pending.value && commissionIntentRecorded(read, pending.value)) { save(null); reason.value = ''; emit('changed'); notice.value = t("The server audit confirms your saved change. Current effective terms are shown below.", "L’historique du serveur confirme la modification enregistrée. Les conditions actuelles sont affichées ci-dessous.") }
    else notice.value = pending.value ? t("Server state refreshed. The saved intent remains unconfirmed; review history before retrying or revising.", "Données serveur actualisées. La demande enregistrée reste à confirmer. Consultez l’historique avant de la relancer ou de la modifier.") : t("Current effective terms read from the server.", "Les conditions actuelles ont été lues sur le serveur.")
  } catch (caught) { if (!disposed) error.value = displayAdminError(caught, t("Commission terms could not be read.", "Impossible de lire les conditions de commission.")) }
  finally { if (!disposed) busy.value = false }
}
function prepare(action: 'SET' | 'RESET') {
  if (busy.value || stale.value || pending.value || !current.value) return
  error.value = ''; notice.value = ''
  try { preview.value = createCommissionIntent(current.value, props.actorId, action, percent.value, reason.value, crypto.randomUUID()) }
  catch (caught) { error.value = displayAdminError(caught, t("Review the proposed change.", "Vérifiez la modification proposée.")) }
}
async function submit() {
  if (busy.value) return
  const intent = pending.value ?? preview.value
  if (!intent) return
  save(intent); preview.value = null; busy.value = true; error.value = ''; notice.value = ''; current.value = null; stale.value = true
  try {
    const read = await writeCommissionIntent(intent, props.request, () => { if (!disposed) save({ ...intent, acknowledged: true }) })
    if (disposed) return
    showRead(read); save(null); reason.value = ''; emit('changed'); notice.value = t("Change confirmed by server audit and readback. Current effective terms are shown below.", "L’historique et la vérification serveur confirment la modification. Les conditions actuelles sont affichées ci-dessous.")
  } catch (caught) {
    if (!disposed) error.value = `${pending.value?.acknowledged ? t("Write response received, but readback is unconfirmed. ", "Le serveur a répondu à l’enregistrement. La vérification reste à confirmer. ") : ''}${displayAdminError(caught, t("The change was not confirmed.", "La modification reste à confirmer."))} ${t("Refresh before revising; retries keep the same saved request.", "Actualisez avant de modifier. Les relances conservent la même demande.")}`
  } finally { if (!disposed) busy.value = false }
}
function revise() {
  if (busy.value || stale.value || !current.value) return
  save(null); preview.value = null; reason.value = ''; notice.value = t("Local saved intent discarded after server refresh. Review the current terms before preparing another change.", "La demande enregistrée dans ce navigateur a été abandonnée après actualisation du serveur. Vérifiez les conditions en vigueur avant une nouvelle modification.")
}
onMounted(() => { if (pending.value) { merchantId.value = pending.value.merchantId; void refresh() } })

defineExpose({ busy })
</script>

<template>
  <section class="commission-override" :aria-label="t('Merchant commission editor', 'Éditeur de commission commerçant')">
    <h3>{{ t('Merchant commission editor', 'Éditeur de commission commerçant') }}</h3>
    <p>{{ t('Changes affect future commission calculations. Existing order and settlement snapshots retain their recorded rates. Category commission rules are not configured here.', 'Les modifications s’appliquent aux futurs calculs de commission. Les commandes et règlements existants conservent leurs taux enregistrés. Les règles par catégorie se configurent séparément.') }}</p>
    <form class="filter-row" @submit.prevent="refresh"><label>{{ t('Merchant reference', 'Référence du commerçant') }}<AdminReferenceInput v-model="merchantId" :field="referenceField('merchantId', 'Merchant reference')" :request="request" :disabled="busy || Boolean(pending) || Boolean(preview)" /></label><button class="secondary" type="submit" :disabled="busy || !merchantId.trim() || Boolean(preview)">{{ busy ? t('Reading or saving…', 'Lecture ou enregistrement…') : t('Read current commission', 'Lire la commission actuelle') }}</button></form>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <aside v-if="pending" class="commission-card">
      <h4>{{ pending.action === 'SET' ? t('Saved override intent for', 'Dérogation proposée enregistrée pour') : t('Saved reset intent for', 'Rétablissement proposé enregistré pour') }} {{ current ? referenceText(current, 'merchantId') : t('Saved merchant', 'Commerçant enregistré') }}</h4>
      <p>{{ rate(pending.beforeRateBps) }} → {{ rate(pending.afterRateBps) }} · {{ pending.body.reason }}</p>
      <p>{{ t('The saved request and retry key remain unchanged until the server audit confirms this operation.', 'La demande enregistrée et la clé de relance restent identiques jusqu’à confirmation dans l’historique serveur.') }}</p>
      <button type="button" :disabled="busy" @click="submit">{{ t('Retry saved commission change', 'Relancer la modification de commission enregistrée') }}</button>
      <button v-if="current && !stale" class="secondary" type="button" :disabled="busy" @click="revise">{{ t('Discard saved intent after review', 'Abandonner la demande enregistrée après examen') }}</button>
    </aside>
    <article v-if="current" class="commission-card">
      <h4>{{ referenceText(current, 'merchantId') }} · {{ t('Effective', 'En vigueur') }} {{ rate(current.commissionRateBps) }}</h4>
      <p>{{ t('Source:', 'Source :') }} {{ current.override ? t('Merchant override', 'Dérogation commerçant') : t('Server default', 'Taux par défaut du serveur') }} · {{ t('Default', 'Par défaut') }} {{ rate(current.defaultRateBps) }} · {{ t('Allowed', 'Autorisé') }} {{ rate(current.minRateBps) }}–{{ rate(current.maxRateBps) }}</p>
      <p v-if="current.override">{{ t('Last override:', 'Dernière dérogation :') }} {{ referenceText(current.override, 'updatedByUserId') }} · {{ timestamp(current.override.updatedAt) }} · {{ current.override.reason ?? t('No reason recorded', 'Aucun motif enregistré') }}</p>
      <p v-if="!commissionWritesSupported(current)" class="error-text">{{ t('Policy, revision or history metadata is unavailable. This record remains read-only.', 'Les règles, la version ou l’historique sont indisponibles. Ce dossier reste en lecture seule.') }}</p>
      <form @submit.prevent="prepare('SET')">
        <label>{{ t('Proposed commission (%)', 'Commission proposée (%)') }}<input v-model="percent" inputmode="decimal" required :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current)" /></label>
        <label>{{ t('Reason', 'Motif') }}<textarea v-model="reason" required maxlength="255" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current)" /></label>
        <button type="submit" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current) || !reason.trim()">{{ t('Review override change', 'Examiner la dérogation proposée') }}</button>
        <button class="secondary" type="button" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !current.override || !commissionWritesSupported(current) || !reason.trim()" @click="prepare('RESET')">{{ t('Review reset to default', 'Examiner le rétablissement du taux par défaut') }}</button>
      </form>
      <h4>{{ t('Server commission history', 'Historique des commissions enregistré') }}</h4><p v-if="!current.history?.length">{{ t('No historical changes recorded. Older override details do not imply a complete audit history.', 'Aucune modification enregistrée dans l’historique. Une ancienne dérogation ne garantit pas un historique complet.') }}</p>
      <ul><li v-for="entry in current.history ?? []" :key="entry.id"><strong>{{ entry.action === 'SET' ? t('SET', 'Dérogation') : entry.action === 'RESET' ? t('RESET', 'Rétablissement') : entry.action }} · {{ rate(entry.beforeRateBps) }} → {{ rate(entry.afterRateBps) }}</strong><p>{{ referenceText(entry, 'actorUserId') }} · {{ timestamp(entry.createdAt) }} · {{ entry.reason ?? t('No reason recorded', 'Aucun motif enregistré') }}</p></li></ul>
    </article>
    <aside v-if="preview" class="commission-card" role="region" :aria-label="t('Confirm commission change', 'Confirmer la modification de la commission')">
      <h4>{{ preview.action === 'SET' ? t('Confirm merchant override', 'Confirmer la dérogation commerçant') : t('Confirm reset to server default', 'Confirmer le rétablissement du taux serveur par défaut') }}</h4>
      <p>{{ t('Merchant', 'Commerçant') }} {{ referenceText(current, 'merchantId') }} · {{ rate(preview.beforeRateBps) }} → {{ rate(preview.afterRateBps) }}</p><p>{{ t('Reason:', 'Motif :') }} {{ preview.body.reason }}</p>
      <p>{{ t('The server will reject a stale revision. Existing order snapshots retain their recorded rates.', 'Le serveur refusera une demande fondée sur une ancienne version. Les commandes existantes conservent leurs taux enregistrés.') }}</p>
      <button type="button" :disabled="busy" @click="submit">{{ t('Confirm commission change', 'Confirmer la modification de la commission') }}</button><button class="secondary" type="button" :disabled="busy" @click="preview = null">{{ t('Cancel change', 'Annuler la modification') }}</button>
    </aside>
  </section>
</template>

<style scoped>
.commission-override { border-top: 1px solid var(--line, #d7dedb); padding-top: 1rem; margin-top: 1rem; }
.commission-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
input, textarea { display: block; width: 100%; box-sizing: border-box; } textarea { min-height: 4rem; }
button { margin: .2rem; } li, p, button { overflow-wrap: anywhere; }
</style>
