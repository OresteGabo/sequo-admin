<script setup lang="ts">
import AdminRecordHistory from './AdminRecordHistory.vue'
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { adminLanguage, t } from "./adminLocale";
import { formatAdminCode } from "./adminControlCopy";
import { referenceText } from "./adminReferences";
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AdminReferenceInput from './AdminReferenceInput.vue'
import type { AdminControlRequest } from './adminControls'
import { enrollmentStorageKey, prepareEnrollment, readEnrollment, restoreEnrollment, submitEnrollment, type EnrollmentIntent, type EnrollmentKind, type EnrollmentSnapshot } from './adminEnrollment'
const props = defineProps<{ kind: EnrollmentKind; request: AdminControlRequest; actorId?: string; initialUserId?: string }>()
const emit = defineEmits<{ changed: [entityId: string] }>()
const userId = ref(''), name = ref(''), workforceType = ref(''), vehicleType = ref(''), reason = ref('')
const snapshot = ref<EnrollmentSnapshot | null>(null), pending = ref<EnrollmentIntent | null>(null), preview = ref<EnrollmentIntent | null>(null)
const loading = ref(false), busy = ref(false), recoveryBlocked = ref(false)
const errorMessage = ref<(() => string) | null>(null)
const noticeMessage = ref<(() => string) | null>(null)
const error = computed(() => errorMessage.value?.() ?? '')
const notice = computed(() => noticeMessage.value?.() ?? '')
let generation = 0
const title = computed(() => props.kind === 'merchant' ? t('Enroll a merchant', 'Inscrire un commerçant') : t('Enroll a rider profile', 'Inscrire un livreur'))
const locked = computed(() => loading.value || busy.value || recoveryBlocked.value || pending.value !== null)
const userField = computed(() => ({ name: 'userId', label: t('Existing account', 'Compte existant'), type: 'string' as const, location: 'body' as const, maxLength: 128, required: true }))
const codeLabel = (value: string) => formatAdminCode(value, adminLanguage.value)
const enrollmentLabel = (value: EnrollmentKind) => value === 'merchant'
  ? t('Merchant enrolled', 'Commerçant inscrit')
  : t('Rider enrolled', 'Livreur inscrit')
function message(value: unknown) { return displayAdminError(value, t('Could not verify enrollment. Refresh and try again.', 'Impossible de vérifier l’inscription. Actualisez pour réessayer.')) }
function storageKey() { if (!props.actorId) throw new AdminDisplayError('A verified staff session is required.', 'Une session de personnel vérifiée est requise.'); return enrollmentStorageKey(props.actorId, props.kind) }
watch(() => [props.actorId, props.kind, props.initialUserId], () => {
  generation++; userId.value = props.initialUserId ?? ''; snapshot.value = null; pending.value = null; preview.value = null
  name.value = ''; workforceType.value = ''; vehicleType.value = ''; reason.value = ''; errorMessage.value = null; noticeMessage.value = null; loading.value = false; busy.value = false; recoveryBlocked.value = false
  if (!props.actorId) return
  try {
    const saved = sessionStorage.getItem(storageKey())
    if (saved) { pending.value = restoreEnrollment(saved, props.actorId, props.kind); userId.value = pending.value.userId; noticeMessage.value = () => t('A previously submitted enrollment is saved. Refresh server history before reviewing an exact retry.', 'Une inscription déjà soumise est enregistrée. Actualisez l’historique du serveur avant de vérifier les données à relancer.') }
  } catch { recoveryBlocked.value = true; errorMessage.value = () => t('The saved enrollment could not be restored. Investigate its server history before starting another; no write was sent. Sign out to clear invalid saved intents after investigation.', 'Impossible de restaurer l’inscription enregistrée. Vérifiez l’historique du serveur avant d’en créer une autre. Aucune modification n’a été envoyée. Déconnectez-vous après vérification pour effacer les données de relance invalides.') }
}, { immediate: true })
watch(userId, () => { generation++; loading.value = false; snapshot.value = null; preview.value = null; if (!pending.value) noticeMessage.value = null })
onBeforeUnmount(() => { generation++ })
async function load() {
  const current = ++generation; loading.value = true; errorMessage.value = null; snapshot.value = null
  try { const record = await readEnrollment(props.request, userId.value.trim()); if (current === generation) snapshot.value = record }
  catch (failure) { if (current === generation) errorMessage.value = () => message(failure) }
  finally { if (current === generation) loading.value = false }
}
function discardSaved() {
  if (!pending.value || !snapshot.value || snapshot.value.history.some(h => h.idempotencyKey === pending.value?.body.idempotencyKey)) return
  try { sessionStorage.removeItem(storageKey()); pending.value = null; preview.value = null; noticeMessage.value = () => t('The saved intent was discarded after checking current server history. Review a new action only if enrollment is still required.', 'L’action enregistrée a été abandonnée après consultation de l’historique du serveur. Vérifiez une nouvelle action uniquement si l’inscription est toujours nécessaire.') }
  catch { errorMessage.value = () => t('Could not clear the saved intent. No write was sent.', 'Impossible d’effacer les données de relance. Aucune modification n’a été envoyée.') }
}
function review() {
  errorMessage.value = null; noticeMessage.value = null
  try {
    if (recoveryBlocked.value) throw new AdminDisplayError('Investigate the invalid saved enrollment before starting another.', 'Vérifiez l’inscription invalide enregistrée avant d’en créer une autre.')
    if (pending.value) { preview.value = pending.value; return }
    if (!snapshot.value || !props.actorId) throw new AdminDisplayError('Load the existing account before reviewing enrollment.', 'Chargez le compte existant avant de vérifier l’inscription.')
    preview.value = prepareEnrollment(props.kind, props.actorId, { userId: userId.value.trim(), name: name.value, workforceType: workforceType.value, vehicleType: vehicleType.value, reason: reason.value }, snapshot.value, crypto.randomUUID())
  } catch (failure) { errorMessage.value = () => message(failure) }
}
async function confirm() {
  const intent = preview.value; if (!intent || busy.value) return
  try { sessionStorage.setItem(storageKey(), JSON.stringify(intent)) }
  catch { errorMessage.value = () => t('The exact enrollment could not be saved for safe retry. No write was sent.', 'Impossible d’enregistrer les données exactes de l’inscription pour une relance. Aucune modification n’a été envoyée.'); return }
  pending.value = intent; preview.value = null; busy.value = true; errorMessage.value = null; const current = generation
  try {
    const result = await submitEnrollment(props.request, intent)
    if (current !== generation) return
    snapshot.value = result.snapshot; sessionStorage.removeItem(storageKey()); pending.value = null
    noticeMessage.value = () => {
      const confirmed = t('Enrollment confirmed.', 'Inscription confirmée.')
      const next = intent.kind === 'merchant'
        ? t('The owner must sign in again to access the store. Set its location and hours before taking orders.', 'Le propriétaire doit se reconnecter pour accéder à sa boutique. Configurez son emplacement et ses horaires avant d’accepter des commandes.')
        : t('The rider’s employment type and vehicle are ready for dispatch.', 'Le statut professionnel et le véhicule du livreur sont enregistrés pour les affectations.')
      return `${confirmed} ${referenceText(result.operation, 'entityId')}. ${next}`
    }
    emit('changed', result.operation.entityId)
  } catch (failure) { if (current === generation) errorMessage.value = () => message(failure) }
  finally { if (current === generation) busy.value = false }
}
</script>
<template>
  <section class="panel enrollment-panel">
    <div class="panel-heading"><div><h2>{{ title }}</h2><p>{{ kind === 'merchant' ? t('Choose an existing merchant account to register its store.', 'Choisissez un compte commerçant existant pour enregistrer sa boutique.') : t('Choose an existing rider account to register its delivery profile.', 'Choisissez un compte livreur existant pour enregistrer son profil de livraison.') }}</p></div></div>
    <p class="subtle">{{ t('Staff managers approve or suspend personnel in Users. Only an owner can change administrator access.', 'Les responsables du personnel approuvent ou suspendent les membres de l’équipe dans Utilisateurs. Seul un propriétaire peut modifier les accès administrateur.') }}</p>
    <form class="enrollment-lookup" @submit.prevent="load">
      <label>{{ t('Existing account', 'Compte existant') }}<AdminReferenceInput v-if="!pending" v-model="userId" :field="userField" :request="request" /><span v-else>{{ referenceText(snapshot?.user) }}</span></label>
      <button class="secondary" type="submit" :disabled="loading || busy || !actorId || !userId.trim()">{{ loading ? t('Loading account…', 'Chargement du compte…') : t('Refresh account and history', 'Actualiser le compte et l’historique') }}</button>
    </form>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="notice" class="status-note" role="status">{{ notice }}</p>
    <section v-if="snapshot" class="enrollment-account">
      <strong>{{ snapshot.user.displayName || snapshot.user.email || referenceText(snapshot.user) }}</strong>
      <dl class="operational-facts">
        <div><dt>{{ t('Account reference', 'Référence du compte') }}</dt><dd>{{ referenceText(snapshot.user) }}</dd></div>
        <div><dt>{{ t('Account status', 'État du compte') }}</dt><dd>{{ codeLabel(snapshot.user.status) }}</dd></div>
        <div v-if="snapshot.user.roles.length"><dt>{{ t('Roles', 'Rôles') }}</dt><dd>{{ snapshot.user.roles.map(codeLabel).join(', ') }}</dd></div>
        <div v-if="kind === 'courier' && snapshot.courier">
          <dt>{{ t('Existing rider', 'Livreur existant') }}</dt><dd>{{ referenceText(snapshot.courier) }}</dd>
        </div>
      </dl>
      <div v-if="kind === 'merchant' && snapshot.merchants.length">
        <h4>{{ t('Linked shops', 'Boutiques associées') }}</h4>
        <ul><li v-for="shop in snapshot.merchants" :key="shop.id">{{ shop.name }} <small>{{ referenceText(shop, 'id', '') }}</small></li></ul>
      </div>
    </section>
    <form v-if="snapshot || pending" @submit.prevent="review">
      <fieldset class="action-field-grid" :disabled="locked">
        <label v-if="kind === 'merchant'">{{ t('Merchant name', 'Nom du commerçant') }}<input v-model="name" required maxlength="160" /></label>
        <template v-else><label>{{ t('Recorded workforce', 'Statut du livreur') }}<select v-model="workforceType" required><option value="" disabled>{{ t('Choose workforce', 'Choisissez un statut') }}</option><option value="SequoSalaried">{{ t('SEQUO salaried', 'Salarié SEQUO') }}</option><option value="Freelancer">{{ t('Independent rider', 'Livreur indépendant') }}</option></select></label><label>{{ t('Vehicle', 'Véhicule') }}<select v-model="vehicleType" required><option value="" disabled>{{ t('Choose vehicle', 'Choisissez un véhicule') }}</option><option v-for="v in ['Moto','Bicycle','Car','Van']" :key="v" :value="v">{{ codeLabel(v) }}</option></select></label></template>
        <label>{{ t('Enrollment reason', 'Motif de l’inscription') }}<textarea v-model="reason" required maxlength="1000" rows="3" /></label>
      </fieldset>
      <button v-if="!pending" type="submit" class="secondary" :disabled="locked || !actorId">{{ t('Review enrollment', 'Vérifier l’inscription') }}</button>
    </form>
    <div v-if="pending" class="pending-action-tools"><p>{{ t('Your reviewed details are saved for retry. Refresh to check whether registration completed.', 'Les données vérifiées sont enregistrées pour une relance. Actualisez pour vérifier si l’inscription a abouti.') }}</p><button class="secondary" type="button" :disabled="loading || busy" @click="review">{{ t('Review exact saved enrollment', 'Vérifier les données enregistrées') }}</button><button v-if="snapshot && !snapshot.history.some(h => h.idempotencyKey === pending?.body.idempotencyKey)" class="secondary" type="button" :disabled="loading || busy" @click="discardSaved">{{ t('Discard saved intent after checking history', 'Abandonner l’action après vérification de l’historique') }}</button></div>
    <details v-if="snapshot?.history.length">
      <summary>{{ t('Enrollment history', 'Historique des inscriptions') }}</summary>
      <AdminRecordHistory :entries="snapshot.history.map(entry => ({
        id: entry.id, title: enrollmentLabel(entry.kind === 'MERCHANT' ? 'merchant' : 'courier'), at: entry.createdAt,
        actor: referenceText(entry, 'actorUserId', ''), note: entry.reason,
        facts: referenceText(entry, 'entityId', '') ? [{
          label: t('Profile reference', 'Référence du profil'), value: referenceText(entry, 'entityId'),
        }] : [],
      }))" />
    </details>
    <div v-if="preview" class="enrollment-review" role="region" :aria-label="t('Review enrollment', 'Vérifier l’inscription')"><h3>{{ kind === 'merchant' ? t('Confirm merchant enrollment', 'Confirmer l’inscription du commerçant') : t('Confirm rider enrollment', 'Confirmer l’inscription du livreur') }}</h3><dl><dt>{{ t('Existing account', 'Compte existant') }}</dt><dd>{{ referenceText(snapshot?.user) }}</dd><dt v-if="kind === 'merchant'">{{ t('Merchant name', 'Nom du commerçant') }}</dt><dd v-if="kind === 'merchant'">{{ preview.body.name }}</dd><template v-else><dt>{{ t('Workforce and vehicle', 'Statut et véhicule') }}</dt><dd>{{ codeLabel(String(preview.body.workforceType)) }} · {{ codeLabel(String(preview.body.vehicleType)) }}</dd></template><dt>{{ t('Reason', 'Motif') }}</dt><dd>{{ preview.body.reason }}</dd></dl><p>{{ t('Confirm the selected account and these details before saving.', 'Confirmez le compte sélectionné et ces informations avant d’enregistrer.') }}</p><button type="button" class="secondary" :disabled="busy" @click="preview = null">{{ t('Cancel', 'Annuler') }}</button><button type="button" class="secondary" :disabled="busy" @click="confirm">{{ t('Confirm enrollment', 'Confirmer l’inscription') }}</button></div>
  </section>
</template>
<style scoped>
.enrollment-panel{display:grid;gap:16px}.enrollment-lookup{display:flex;align-items:end;gap:12px;flex-wrap:wrap}.enrollment-lookup label{flex:1;min-width:220px}.enrollment-panel label,.enrollment-account{display:grid;gap:6px}.enrollment-account{padding:14px;border:1px solid var(--border);border-radius:12px;overflow-wrap:anywhere}.enrollment-account small{color:var(--muted)}fieldset{border:0;padding:0;margin:0 0 14px;min-width:0}.enrollment-review{padding:18px;border:1px solid var(--border);border-radius:14px;background:var(--surface-soft)}dd{margin:4px 0 12px;white-space:pre-wrap;overflow-wrap:anywhere}.enrollment-review button+button{margin-left:10px}
</style>
