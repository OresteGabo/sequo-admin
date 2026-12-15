<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import AdminRecordHistory from './AdminRecordHistory.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { commissionIntentRecorded, commissionWritesSupported, createCommissionIntent, readCommission, validMerchantId, writeCommissionIntent, type CommissionIntent, type CommissionRead, type CommissionRequest } from './commissionOverrides'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest; actorId: string }>()
const emit = defineEmits<{ changed: [] }>()
const storageKey = `sequo_commission_pending:${props.actorId}`
const merchantId = ref(''); const percent = ref(''); const reason = ref('')
const current = ref<CommissionRead | null>(null); const stale = ref(true); const busy = ref(false)
const error = ref<(() => string) | null>(null); const notice = ref<(() => string) | null>(null); const preview = ref<CommissionIntent | null>(null)
const pending = ref<CommissionIntent | null>(restore())
let disposed = false
let quietlyReading = false
let deferredLiveRead = false
onUnmounted(() => { disposed = true })
const rate = (bps: number | undefined) => typeof bps === 'number'
  ? (bps / 10000).toLocaleString(adminLanguage.value === 'fr' ? 'fr-FR' : 'en-US', { style: 'percent', maximumFractionDigits: 2 })
  : t("Unavailable", "Indisponible")
const rateChangeFacts = (change: { beforeRateBps: number; afterRateBps: number }) => [
  { label: t('Previous rate', 'Taux précédent'), value: rate(change.beforeRateBps) },
  { label: t('New rate', 'Nouveau taux'), value: rate(change.afterRateBps) },
]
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
  busy.value = true; error.value = null; notice.value = null; current.value = null; stale.value = true; preview.value = null
  try {
    const read = await readCommission(pending.value?.merchantId ?? merchantId.value, props.request)
    if (disposed) return
    showRead(read)
    if (pending.value && commissionIntentRecorded(read, pending.value)) { save(null); reason.value = ''; emit('changed'); notice.value = () => t("Commission change confirmed.", "Modification du taux confirmée.") }
    else notice.value = pending.value ? () => t("The change is still unconfirmed. Check the history before trying again.", "La modification reste à confirmer. Consultez l’historique avant de réessayer.") : () => t("Current rate loaded.", "Taux actuel affiché.")
  } catch (caught) { if (!disposed) error.value = () => displayAdminError(caught, t("Commission terms could not be read.", "Impossible de lire les conditions de commission.")) }
  finally { if (!disposed) busy.value = false }
}
const blockLiveRead = computed(() => Boolean(busy.value || preview.value || pending.value))
async function refreshQuietly() {
  if (blockLiveRead.value) {
    deferredLiveRead = true
    return
  }
  if (!current.value || quietlyReading || merchantId.value.trim() !== current.value.merchantId) return
  const selected = current.value
  quietlyReading = true
  try {
    const read = await readCommission(selected.merchantId, props.request)
    if (disposed || current.value !== selected || merchantId.value.trim() !== selected.merchantId) return
    if (blockLiveRead.value) {
      deferredLiveRead = true
      return
    }
    if (percent.value === (selected.commissionRateBps / 100).toFixed(2) && !reason.value.trim()) {
      percent.value = (read.commissionRateBps / 100).toFixed(2)
    }
    current.value = read
    stale.value = false
    error.value = null
  } catch (caught) {
    if (!disposed && current.value === selected) error.value = () => displayAdminError(caught,
      t('Could not update the current commission rate.', 'Impossible d’actualiser le taux de commission actuel.'))
  } finally {
    quietlyReading = false
  }
}
watch(blockLiveRead, blocked => {
  if (blocked || !deferredLiveRead) return
  deferredLiveRead = false
  void refreshQuietly()
})
function prepare(action: 'SET' | 'RESET') {
  if (busy.value || stale.value || pending.value || !current.value) return
  error.value = null; notice.value = null
  try { preview.value = createCommissionIntent(current.value, props.actorId, action, percent.value, reason.value, crypto.randomUUID()) }
  catch (caught) { error.value = () => displayAdminError(caught, t("Review the proposed change.", "Vérifiez la modification proposée.")) }
}
async function submit() {
  if (busy.value) return
  const intent = pending.value ?? preview.value
  if (!intent) return
  save(intent); preview.value = null; busy.value = true; error.value = null; notice.value = null; current.value = null; stale.value = true
  try {
    const read = await writeCommissionIntent(intent, props.request, () => { if (!disposed) save({ ...intent, acknowledged: true }) })
    if (disposed) return
    showRead(read); save(null); reason.value = ''; emit('changed'); notice.value = () => t("Commission change confirmed.", "Modification du taux confirmée.")
  } catch (caught) {
    if (!disposed) {
      const acknowledged = pending.value?.acknowledged
      error.value = () => `${acknowledged ? t("Change received. ", "Modification reçue. ") : ''}${displayAdminError(caught, t("The change was not confirmed.", "La modification reste à confirmer."))} ${t("Refresh to check the history before changing these details.", "Actualisez l’historique avant de modifier ces informations.")}`
    }
  } finally { if (!disposed) busy.value = false }
}
function revise() {
  if (busy.value || stale.value || !current.value) return
  save(null); preview.value = null; reason.value = ''; notice.value = () => t("Saved retry discarded. Check the current rate before starting again.", "Relance enregistrée abandonnée. Vérifiez le taux actuel avant de recommencer.")
}
onMounted(() => { if (pending.value) { merchantId.value = pending.value.merchantId; void refresh() } })

defineExpose({ busy, refreshQuietly })
</script>

<template>
  <section class="commission-override" :aria-label="t('Merchant commission rate', 'Taux de commission du commerçant')">
    <h3>{{ t('Merchant commission rate', 'Taux de commission du commerçant') }}</h3>
    <p>{{ t('A new rate applies to future orders. Existing orders and payouts keep their recorded rates.', 'Le nouveau taux s’applique aux prochaines commandes. Les commandes et versements existants gardent leur taux.') }}</p>
    <form class="filter-row" @submit.prevent="refresh"><label>{{ t('Merchant reference', 'Référence du commerçant') }}<AdminReferenceInput v-model="merchantId" :field="referenceField('merchantId', 'Merchant reference')" :request="request" :disabled="busy || Boolean(pending) || Boolean(preview)" /></label><button class="secondary" type="submit" :disabled="busy || !merchantId.trim() || Boolean(preview)">{{ busy ? t('Please wait…', 'Veuillez patienter…') : t('Find current rate', 'Rechercher le taux actuel') }}</button></form>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p><p v-if="notice" role="status">{{ notice() }}</p>
    <aside v-if="pending" class="commission-card">
      <h4>{{ pending.action === 'SET' ? t('Custom rate awaiting confirmation for', 'Taux personnalisé à confirmer pour') : t('Standard rate restoration awaiting confirmation for', 'Rétablissement du taux standard à confirmer pour') }} {{ current ? referenceText(current, 'merchantId') : t('Saved merchant', 'Commerçant enregistré') }}</h4>
      <dl class="operational-facts">
        <div v-for="fact in rateChangeFacts(pending)" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
      </dl>
      <p><strong>{{ t('Reason', 'Motif') }}</strong> {{ pending.body.reason }}</p>
      <p>{{ t('Check the history before retrying. A retry sends the same change.', 'Consultez l’historique avant de réessayer. La relance envoie la même modification.') }}</p>
      <button type="button" :disabled="busy" @click="submit">{{ t('Retry saved commission change', 'Relancer la modification de commission enregistrée') }}</button>
      <button v-if="current && !stale" class="secondary" type="button" :disabled="busy" @click="revise">{{ t('Discard saved retry', 'Abandonner la relance enregistrée') }}</button>
    </aside>
    <article v-if="current" class="commission-card">
      <h4>{{ t('Current rate', 'Taux actuel') }}</h4>
      <dl class="operational-facts">
        <div><dt>{{ t('Merchant', 'Commerçant') }}</dt><dd>{{ referenceText(current, 'merchantId') }}</dd></div>
        <div>
          <dt>{{ current.override ? t('Custom rate', 'Taux personnalisé') : t('Standard rate', 'Taux standard') }}</dt>
          <dd>{{ rate(current.commissionRateBps) }}</dd>
        </div>
        <div v-if="current.override && current.defaultRateBps != null"><dt>{{ t('Standard rate', 'Taux standard') }}</dt><dd>{{ rate(current.defaultRateBps) }}</dd></div>
        <div v-if="current.minRateBps != null && current.maxRateBps != null">
          <dt>{{ t('Allowed range', 'Plage autorisée') }}</dt><dd>{{ rate(current.minRateBps) }}–{{ rate(current.maxRateBps) }}</dd>
        </div>
      </dl>
      <div v-if="current.override">
        <h5>{{ t('Last change', 'Dernière modification') }}</h5>
        <dl class="operational-facts">
          <div v-if="current.override.updatedAt"><dt>{{ t('Date', 'Date') }}</dt><dd>{{ formatAdminDateTime(current.override.updatedAt) }}</dd></div>
          <div v-if="referenceText(current.override, 'updatedByUserId', '')">
            <dt>{{ t('Changed by', 'Modifié par') }}</dt><dd>{{ referenceText(current.override, 'updatedByUserId') }}</dd>
          </div>
        </dl>
        <p v-if="current.override.reason"><strong>{{ t('Reason', 'Motif') }}</strong> {{ current.override.reason }}</p>
      </div>
      <p v-if="!commissionWritesSupported(current)" class="error-text">{{ t('Changes are unavailable. Refresh to check the current rate and history.', 'La modification est indisponible. Actualisez pour vérifier le taux et l’historique.') }}</p>
      <form @submit.prevent="prepare('SET')">
        <label>{{ t('Proposed commission (%)', 'Commission proposée (%)') }}<input v-model="percent" inputmode="decimal" required :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current)" /></label>
        <label>{{ t('Reason', 'Motif') }}<textarea v-model="reason" required maxlength="255" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current)" /></label>
        <button type="submit" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !commissionWritesSupported(current) || !reason.trim()">{{ t('Review custom rate', 'Vérifier le taux personnalisé') }}</button>
        <button class="secondary" type="button" :disabled="busy || stale || Boolean(pending) || Boolean(preview) || !current.override || !commissionWritesSupported(current) || !reason.trim()" @click="prepare('RESET')">{{ t('Review reset to default', 'Examiner le rétablissement du taux par défaut') }}</button>
      </form>
      <details v-if="current.history?.length">
        <summary>{{ t('Commission history', 'Historique des commissions') }}</summary>
        <AdminRecordHistory :entries="current.history.map(entry => ({
          id: entry.id, at: entry.createdAt, actor: referenceText(entry, 'actorUserId', ''), note: entry.reason,
          title: entry.action === 'SET' ? t('Custom rate set', 'Taux personnalisé défini') : entry.action === 'RESET' ? t('Standard rate restored', 'Taux standard rétabli') : t('Rate changed', 'Taux modifié'),
          facts: rateChangeFacts(entry),
        }))" />
      </details>
    </article>
    <aside v-if="preview" class="commission-card" role="region" :aria-label="t('Confirm commission change', 'Confirmer la modification de la commission')">
      <h4>{{ preview.action === 'SET' ? t('Confirm custom rate', 'Confirmer le taux personnalisé') : t('Confirm standard rate restoration', 'Confirmer le rétablissement du taux standard') }}</h4>
      <dl class="operational-facts">
        <div><dt>{{ t('Merchant', 'Commerçant') }}</dt><dd>{{ referenceText(current, 'merchantId') }}</dd></div>
        <div v-for="fact in rateChangeFacts(preview)" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
      </dl>
      <p><strong>{{ t('Reason', 'Motif') }}</strong> {{ preview.body.reason }}</p>
      <p>{{ t('If the rate has changed since you opened this record, refresh before confirming. Past orders keep their rates.', 'Si le taux a changé depuis l’ouverture du dossier, actualisez avant de confirmer. Les anciennes commandes gardent leur taux.') }}</p>
      <button type="button" :disabled="busy" @click="submit">{{ t('Confirm commission change', 'Confirmer la modification de la commission') }}</button><button class="secondary" type="button" :disabled="busy" @click="preview = null">{{ t('Cancel change', 'Annuler la modification') }}</button>
    </aside>
  </section>
</template>

<style scoped>
.commission-override { border-top: 1px solid var(--line, #d7dedb); padding-top: 1rem; margin-top: 1rem; }
.commission-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
input, textarea { display: block; width: 100%; box-sizing: border-box; } textarea { min-height: 4rem; }
button { margin: .2rem; } p, button { overflow-wrap: anywhere; }
summary { cursor: pointer; margin-top: .75rem; }
</style>
