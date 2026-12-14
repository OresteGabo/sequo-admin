<script setup lang="ts">
import AdminRecordHistory from './AdminRecordHistory.vue'
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText } from "./adminReferences";
import { computed, onUnmounted, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { prepareMerchantStore, readMerchantStore, restoreMerchantStoreIntent, storeDraft, writeMerchantStore, type MerchantStoreState, type StoreDraft, type StoreIntent } from './merchantStore'

const props = defineProps<{ merchantId: string; request: AdminControlRequest; actorId?: string }>()
const emit = defineEmits<{ changed: [] }>()
const current = ref<MerchantStoreState | null>(null)
const draft = ref<StoreDraft | null>(null)
const pending = ref<StoreIntent | null>(null)
const preview = ref<StoreIntent | null>(null)
const busy = ref(false)
const error = ref<(() => string) | null>(null)
const notice = ref<(() => string) | null>(null)
const consent = ref(false)
const storageFailed = ref(false)
const locked = computed(() => busy.value || !!pending.value || !!preview.value)
const dayNames = computed(() => [
  t('Monday', 'Lundi'), t('Tuesday', 'Mardi'), t('Wednesday', 'Mercredi'), t('Thursday', 'Jeudi'),
  t('Friday', 'Vendredi'), t('Saturday', 'Samedi'), t('Sunday', 'Dimanche'),
])
const yesNo = (value: boolean) => value ? t('Yes', 'Oui') : t('No', 'Non')
const timezoneLabel = (timezone: string) => timezone === 'Africa/Lome' ? 'Lomé (Togo)'
  : timezone === 'UTC' ? t('Coordinated Universal Time (UTC)', 'Temps universel coordonné (UTC)') : timezone
const frenchOpenStatuses: Record<string, string> = {
  OPEN: 'Ouvert', PAUSED: 'En pause', MANUALLY_PAUSED: 'En pause', LEGACY_UNCONFIGURED: 'Horaires non définis', NOT_ACCEPTING_ORDERS: 'Commandes suspendues',
  OUTSIDE_HOURS: 'Hors horaires d’ouverture', CLOSED_BY_EXCEPTION: 'Fermeture exceptionnelle',
  TEMPORARILY_CLOSED: 'Fermeture temporaire', NOT_CONFIGURED: 'Non configuré', MERCHANT_INACTIVE: 'Commerçant inactif',
}
const openStatuses: Record<string, string> = {
  OPEN: 'Open', PAUSED: 'Paused', MANUALLY_PAUSED: 'Paused', LEGACY_UNCONFIGURED: 'Hours not set', NOT_ACCEPTING_ORDERS: 'Orders paused',
  OUTSIDE_HOURS: 'Outside opening hours', CLOSED_BY_EXCEPTION: 'Special closure',
  TEMPORARILY_CLOSED: 'Temporarily closed', NOT_CONFIGURED: 'Hours not set', MERCHANT_INACTIVE: 'Merchant inactive',
}
const openStatus = (value: string) => t(openStatuses[value] ?? 'Status unavailable', frenchOpenStatuses[value] ?? 'État indisponible')
let generation = 0
onUnmounted(() => { generation++ })
const storageKey = () => props.actorId ? `sequo_store_pending:${encodeURIComponent(props.actorId)}:${encodeURIComponent(props.merchantId)}` : null
function persist(value: StoreIntent | null) {
  const key = storageKey()
  if (!key) return
  try { if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key) }
  catch { storageFailed.value = true }
}
const safeError = (caught: unknown) => displayAdminError(caught, t('Store settings could not be confirmed. Refresh before editing.', 'Les paramètres de la boutique restent à confirmer. Actualisez avant de les modifier.'))
function show(value: MerchantStoreState) { current.value = value; draft.value = storeDraft(value) }
async function refresh() {
  if (busy.value || !props.merchantId.trim()) return
  const requestGeneration = generation
  busy.value = true; error.value = null; notice.value = null; current.value = null; draft.value = null; preview.value = null
  try {
    const fresh = await readMerchantStore(props.merchantId, props.request)
    if (requestGeneration !== generation) return
    show(fresh)
    if (pending.value && fresh.history.some(c => c.idempotencyKey === pending.value?.body.idempotencyKey)) {
      pending.value = null; persist(null); notice.value = () => t('Store settings updated.', 'Paramètres de la boutique mis à jour.'); emit('changed')
    } else notice.value = pending.value
      ? () => t('This change is awaiting confirmation. Check the current settings before retrying or discarding it.', 'Cette modification reste à confirmer. Vérifiez les paramètres actuels avant de réessayer ou d’abandonner la relance.')
      : () => t('Current settings loaded.', 'Paramètres actuels chargés.')
  } catch (caught) { if (requestGeneration === generation) error.value = () => safeError(caught) }
  finally { if (requestGeneration === generation) busy.value = false }
}
function review() {
  if (!current.value || !draft.value || locked.value) return
  error.value = null; consent.value = false
  try { preview.value = prepareMerchantStore(props.merchantId, current.value, draft.value) }
  catch (caught) { error.value = () => safeError(caught) }
}
async function save() {
  const intent = pending.value ?? preview.value
  if (!intent || busy.value || (!pending.value && !consent.value)) return
  const requestGeneration = generation
  pending.value = intent; persist(intent); preview.value = null; busy.value = true; error.value = null; notice.value = null; current.value = null; draft.value = null
  try {
    const fresh = await writeMerchantStore(intent, props.request, () => {})
    if (requestGeneration !== generation) return
    show(fresh); pending.value = null; persist(null); notice.value = () => t('Store settings updated.', 'Paramètres de la boutique mis à jour.'); emit('changed')
  } catch (caught) { if (requestGeneration === generation) error.value = () => safeError(caught) }
  finally { if (requestGeneration === generation) busy.value = false }
}
function discard() {
  if (busy.value || !current.value || !window.confirm(t('Forget this retry? Any changes already saved still apply.', 'Oublier cette relance ? Les modifications déjà enregistrées restent en vigueur.'))) return
  pending.value = null; preview.value = null; persist(null); draft.value = storeDraft(current.value)
}
watch(() => [props.merchantId, props.actorId], () => {
  generation++; current.value = null; draft.value = null; pending.value = null; preview.value = null; busy.value = false; error.value = null; notice.value = null; storageFailed.value = false
  const key = storageKey()
  if (key) { try { pending.value = restoreMerchantStoreIntent(JSON.parse(sessionStorage.getItem(key) ?? 'null'), props.merchantId) } catch { storageFailed.value = true } }
  void refresh()
}, { immediate: true })
</script>

<template>
  <section class="panel merchant-store-editor" :aria-label="t('Merchant store settings', 'Paramètres de la boutique')">
    <header class="editor-heading"><div><h3>{{ t('Store availability and hours', 'Disponibilité et horaires de la boutique') }}</h3><p>{{ t('Changes apply to new quotes and checkout. Existing orders and payments stay unchanged.', 'Ces changements s’appliquent aux nouveaux devis et aux nouveaux passages en caisse. Les commandes et paiements existants restent inchangés.') }}</p></div><button type="button" :disabled="busy" @click="refresh">{{ t('Refresh store', 'Actualiser la boutique') }}</button></header>
    <p v-if="busy" role="status">{{ t('Reading or saving store settings…', 'Chargement ou enregistrement des paramètres…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="notice" role="status">{{ notice() }}</p>
    <p v-if="storageFailed" class="error-text">{{ t('Keep this page open until the change is confirmed. The retry details could not be saved in this browser.', 'Gardez cette page ouverte jusqu’à la confirmation. Le navigateur n’a pas pu conserver les informations de relance.') }}</p>
    <div v-if="current" class="store-readback"><strong>{{ openStatus(current.openStatus) }}</strong><span>{{ t('Accepts new orders now:', 'Accepte actuellement de nouvelles commandes :') }} {{ yesNo(current.canAcceptOrders) }}</span><span>{{ t('Updated:', 'Mis à jour le :') }} {{ current.updatedAt ? formatAdminDateTime(current.updatedAt) : '' }}</span><p v-if="!current.configured">{{ t('No store policy is configured. Legacy ordering remains available. Saving creates an explicit policy; no hours are assumed.', 'Aucune règle de disponibilité n’est configurée. Le fonctionnement actuel reste disponible. L’enregistrement crée une règle explicite sans horaires par défaut.') }}</p></div>
    <form v-if="draft" @submit.prevent="review">
      <fieldset :disabled="locked"><legend>{{ t('Manual availability', 'Disponibilité manuelle') }}</legend>
        <label><input v-model="draft.open" type="checkbox"> {{ t('Manually open', 'Ouverture manuelle') }}</label><label><input v-model="draft.acceptingOrders" type="checkbox"> {{ t('Accept new orders when open', 'Accepter les nouvelles commandes pendant l’ouverture') }}</label>
        <label>{{ t('Store timezone', 'Fuseau horaire de la boutique') }}
          <select v-model="draft.timezone" required>
            <option value="" disabled>{{ t('Select timezone', 'Choisissez un fuseau horaire') }}</option>
            <option value="Africa/Lome">{{ timezoneLabel('Africa/Lome') }}</option>
            <option value="UTC">{{ timezoneLabel('UTC') }}</option>
            <option v-if="current?.timezone && !['Africa/Lome','UTC'].includes(current?.timezone ?? '')" :value="current?.timezone ?? ''">{{ current?.timezone }}</option>
          </select>
        </label>
        <label>{{ t('Closure note', 'Note de fermeture') }}<input v-model="draft.closureReason" maxlength="1000" :placeholder="t('Optional customer-facing business note', 'Note facultative visible par les clients')"></label>
      </fieldset>
      <fieldset :disabled="locked"><legend>{{ t('Weekly schedule', 'Horaires hebdomadaires') }}</legend><label><input v-model="draft.weeklyEnabled" type="checkbox"> {{ t('Use weekly hours', 'Appliquer les horaires hebdomadaires') }}</label><p>{{ t('Without weekly hours, use the manual controls above. Orders can start at opening time and stop at closing time. Set hours within the same day.', 'Sans horaires hebdomadaires, les réglages manuels régissent les commandes. L’heure d’ouverture est incluse et l’heure de fermeture est exclue. Les plages qui passent minuit ne sont pas prises en charge.') }}</p>
        <div v-if="draft.weeklyEnabled" class="weekly-hours"><div v-for="day in draft.openingHours" :key="day.dayOfWeek"><strong>{{ dayNames[day.dayOfWeek - 1] }}</strong><label><input v-model="day.closed" type="checkbox"> {{ t('Closed', 'Fermé') }}</label><label>{{ t('Opens', 'Ouverture') }}<input v-model="day.opensAt" type="time" :disabled="day.closed" :required="!day.closed"></label><label>{{ t('Closes', 'Fermeture') }}<input v-model="day.closesAt" type="time" :disabled="day.closed" :required="!day.closed"></label></div></div>
      </fieldset>
      <fieldset :disabled="locked"><legend>{{ t('Dated exceptions', 'Exceptions datées') }}</legend>
        <div v-for="(exception,index) in draft.temporaryExceptions" :key="exception.id ?? index" class="exception-row"><label>Date<input v-model="exception.date" type="date" required></label><label><input v-model="exception.closed" type="checkbox"> {{ t('Closed', 'Fermé') }}</label><label>{{ t('Opens', 'Ouverture') }}<input v-model="exception.opensAt" type="time" :disabled="exception.closed" :required="!exception.closed"></label><label>{{ t('Closes', 'Fermeture') }}<input v-model="exception.closesAt" type="time" :disabled="exception.closed" :required="!exception.closed"></label><label>{{ t('Reason', 'Motif') }}<input v-model="exception.reason" maxlength="1000"></label><button type="button" @click="draft.temporaryExceptions.splice(index,1)">{{ t('Remove exception', 'Supprimer l’exception') }}</button></div>
        <button type="button" :disabled="draft.temporaryExceptions.length >= 100" @click="draft.temporaryExceptions.push({id:null,date:'',closed:true,opensAt:null,closesAt:null,reason:null})">{{ t('Add dated exception', 'Ajouter une exception datée') }}</button>
      </fieldset>
      <fieldset :disabled="locked"><legend>{{ t('Temporary closure interval', 'Période de fermeture temporaire') }}</legend><label><input v-model="draft.closureEnabled" type="checkbox" @change="draft.temporaryClosure ??= {id:null,startsAt:'',endsAt:'',reason:null}"> {{ t('Close during an explicit interval', 'Fermer pendant une période définie') }}</label>
        <template v-if="draft.closureEnabled && draft.temporaryClosure"><label>{{ t('Start date and time (UTC)', 'Date et heure de début (UTC)') }}<input v-model="draft.temporaryClosure.startsAt" placeholder="2026-11-08T10:00:00Z" required></label><label>{{ t('End date and time (UTC)', 'Date et heure de fin (UTC)') }}<input v-model="draft.temporaryClosure.endsAt" placeholder="2026-11-08T12:00:00Z" required></label><label>{{ t('Reason', 'Motif') }}<input v-model="draft.temporaryClosure.reason" maxlength="1000"></label></template>
      </fieldset>
      <label>{{ t('Reason for this change', 'Motif du changement') }}<textarea v-model="draft.reason" :disabled="locked" maxlength="1000" required /></label><button type="submit" :disabled="locked">{{ t('Review store change', 'Vérifier la modification') }}</button>
    </form>
    <section v-if="preview" class="change-preview">
      <h4>{{ t('Review new-order policy', 'Vérifier la règle pour les nouvelles commandes') }}</h4>
      <dl class="operational-facts">
        <div><dt>{{ t('Shop', 'Boutique') }}</dt><dd>{{ referenceText(current, 'merchantId') }}</dd></div>
        <div><dt>{{ t('Availability', 'Disponibilité') }}</dt><dd>{{ preview.body.open ? t('Manually open', 'Ouverture manuelle') : t('Paused', 'En pause') }}</dd></div>
        <div><dt>{{ t('New orders', 'Nouvelles commandes') }}</dt><dd>{{ preview.body.acceptingOrders ? t('Accept during opening hours', 'Accepter pendant l’ouverture') : t('Reject new orders', 'Refuser les nouvelles commandes') }}</dd></div>
        <div><dt>{{ t('Store timezone', 'Fuseau horaire de la boutique') }}</dt><dd>{{ timezoneLabel(preview.body.timezone) }}</dd></div>
        <div><dt>{{ t('Opening hours', 'Horaires d’ouverture') }}</dt><dd>{{ preview.body.openingHours.length ? t('Weekly schedule', 'Horaires hebdomadaires') : t('Manual hours', 'Horaires manuels') }}</dd></div>
        <div><dt>{{ t('Dated exceptions', 'Exceptions datées') }}</dt><dd>{{ preview.body.temporaryExceptions.length }}</dd></div>
        <div v-if="preview.body.temporaryClosure"><dt>{{ t('Temporary closure', 'Fermeture temporaire') }}</dt><dd>{{ t('Scheduled', 'Programmée') }}</dd></div>
      </dl>
      <p><strong>{{ t('Reason', 'Motif') }}</strong> {{ preview.body.reason }}</p>
      <label><input v-model="consent" type="checkbox"> {{ t('I reviewed these changes and their effect on new orders.', 'J’ai vérifié ces changements et leurs effets sur les nouvelles commandes.') }}</label>
      <button type="button" :disabled="!consent || busy" @click="save">{{ t('Confirm store change', 'Confirmer la modification') }}</button>
      <button type="button" :disabled="busy" @click="preview = null">{{ t('Continue editing', 'Reprendre la modification') }}</button>
    </section>
    <section v-if="pending" class="change-preview"><p>{{ t('The change is awaiting confirmation. Retrying sends the same change.', 'La modification reste à confirmer. La relance renvoie la même modification.') }}</p><button type="button" :disabled="busy" @click="save">{{ t('Retry reviewed change', 'Relancer la modification vérifiée') }}</button><button type="button" :disabled="busy || !current" @click="discard">{{ t('Discard retry after refresh', 'Abandonner la relance après actualisation') }}</button></section>
    <details v-if="current?.history.length">
      <summary>{{ t('Store change history', 'Historique des modifications') }}</summary>
      <AdminRecordHistory :entries="current.history.map(change => ({
        id: change.id, title: t('Store settings changed', 'Paramètres de la boutique modifiés'), at: change.createdAt,
        actor: referenceText(change, 'actorUserId', ''), note: change.reason,
      }))" />
    </details>
  </section>
</template>

<style scoped>
.merchant-store-editor { margin-top: 1rem; }.editor-heading { display:flex;justify-content:space-between;gap:1rem;align-items:start; }.store-readback,.merchant-store-editor form { display:grid;gap:.7rem; }.store-readback { margin-block:1rem; }fieldset { border:1px solid var(--border-color,#d3d8df);padding:1rem;display:grid;gap:.7rem; }label { display:grid;gap:.35rem; }label:has(input[type=checkbox]) { display:flex;align-items:center;gap:.5rem; }.weekly-hours>div,.exception-row { display:flex;flex-wrap:wrap;gap:.7rem;align-items:end;padding-block:.5rem; }.change-preview { border:1px solid var(--border-color,#d3d8df);padding:1rem;margin-top:1rem;display:grid;gap:.7rem; }input,select,textarea { max-width:100%; }button { width:fit-content; }
input[type="checkbox"] { width:16px; height:16px; min-height:16px; accent-color:var(--green); flex:0 0 auto; }
</style>
