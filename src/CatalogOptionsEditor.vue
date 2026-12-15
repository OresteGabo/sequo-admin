<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { computed, onUnmounted, ref, watch } from 'vue'
import { t } from './adminLocale'
import type { AdminControlRequest } from './adminControls'
import { catalogOptionDrafts, catalogOptionsMatch, prepareCatalogOptions, readCatalogOptions, restoreCatalogOptionsIntent, writeCatalogOptions, type CatalogOptionGroup, type CatalogOptionGroupDraft, type CatalogOptionsIntent } from './catalogOptions'

const props = defineProps<{ productId: string; request: AdminControlRequest; actorId?: string }>()
const emit = defineEmits<{ changed: [] }>()
const current = ref<CatalogOptionGroup[] | null>(null)
const groups = ref<CatalogOptionGroupDraft[]>([])
const pending = ref<CatalogOptionsIntent | null>(null)
const preview = ref<CatalogOptionsIntent | null>(null)
const acknowledged = ref(false)
const busy = ref(false)
const error = ref<(() => string) | null>(null)
const notice = ref<(() => string) | null>(null)
const storageFailed = ref(false)
const locked = computed(() => busy.value || !!preview.value || !!pending.value)
let generation = 0
let quietlyReading = false
let deferredLiveRead = false
onUnmounted(() => { generation++ })
const storageKey = () => props.actorId ? `sequo_catalog_options_pending:${encodeURIComponent(props.actorId)}:${encodeURIComponent(props.productId)}` : null
function persist(intent: CatalogOptionsIntent | null) {
  const key = storageKey()
  if (!key) return
  try { if (intent) sessionStorage.setItem(key, JSON.stringify(intent)); else sessionStorage.removeItem(key) }
  catch { storageFailed.value = true }
}
function restore(): CatalogOptionsIntent | null {
  const key = storageKey()
  if (!key) return null
  try { return restoreCatalogOptionsIntent(JSON.parse(sessionStorage.getItem(key) ?? 'null'), props.productId) }
  catch { return null }
}
const message = (caught: unknown) => displayAdminError(caught, t("The option menu could not be confirmed. Refresh before editing.", "La confirmation du menu d’options a échoué. Actualisez avant de modifier."))
const freshOption = () => ({ clientId: crypto.randomUUID(), name: '', priceDeltaCfa: 0, active: true })
function addGroup() {
  if (locked.value || groups.value.length >= 20) return
  groups.value.push({ clientId: crypto.randomUUID(), name: '', minChoices: 0, maxChoices: 1, active: true, options: [freshOption()] })
}
const hasUnsavedGroups = computed(() => current.value !== null &&
  JSON.stringify(groups.value) !== JSON.stringify(catalogOptionDrafts(current.value)))
const blockLiveRead = computed(() => Boolean(locked.value || hasUnsavedGroups.value))

function show(groupsFromServer: CatalogOptionGroup[]) {
  current.value = groupsFromServer
  groups.value = catalogOptionDrafts(groupsFromServer)
}
async function refresh() {
  if (busy.value || !props.productId.trim()) return
  const version = generation
  const productId = props.productId
  busy.value = true; error.value = null; notice.value = null; preview.value = null; current.value = null
  try {
    const result = await readCatalogOptions(productId, props.request)
    if (version !== generation) return
    show(result)
    if (pending.value && catalogOptionsMatch(result, pending.value.body)) {
      pending.value = null; persist(null); acknowledged.value = false; emit('changed')
      notice.value = () => t("Product options saved.", "Options du produit enregistrées.")
    } else notice.value = pending.value ? () => t("The change is awaiting confirmation. Check the current options before retrying or discarding it.", "La modification reste à confirmer. Vérifiez les options actuelles avant de réessayer ou d’abandonner la relance.") : () => t("All options loaded, including unavailable choices.", "Toutes les options sont chargées, y compris les choix indisponibles.")
  } catch (caught) { if (version === generation) error.value = () => message(caught) }
  finally { if (version === generation) busy.value = false }
}
async function refreshQuietly() {
  if (blockLiveRead.value) {
    deferredLiveRead = true
    return
  }
  if (quietlyReading) return
  const version = generation
  quietlyReading = true
  try {
    const result = await readCatalogOptions(props.productId, props.request)
    if (version !== generation) return
    if (blockLiveRead.value) {
      deferredLiveRead = true
      return
    }
    show(result)
    error.value = null
  } catch (caught) {
    if (version === generation) error.value = () => message(caught)
  } finally {
    quietlyReading = false
  }
}
watch(blockLiveRead, blocked => {
  if (blocked || !deferredLiveRead) return
  deferredLiveRead = false
  void refreshQuietly()
})
function review() {
  if (locked.value || !current.value) return
  error.value = null; notice.value = null
  try { preview.value = prepareCatalogOptions(props.productId, current.value, groups.value) }
  catch (caught) { error.value = () => message(caught) }
}
async function submit() {
  const intent = pending.value ?? preview.value
  if (!intent || busy.value) return
  const version = generation
  pending.value = intent; persist(intent); preview.value = null; busy.value = true; error.value = null; notice.value = null; current.value = null
  try {
    const result = await writeCatalogOptions(intent, props.request, () => { if (version === generation) acknowledged.value = true })
    if (version !== generation) return
    show(result); pending.value = null; persist(null); acknowledged.value = false; emit('changed')
    notice.value = () => t("Product options saved.", "Options du produit enregistrées.")
  } catch (caught) {
    if (version === generation) {
      const changeReceived = acknowledged.value
      error.value = () => `${changeReceived ? t("Save request received. Refresh to check the result. ", "Demande reçue. Actualisez pour vérifier le résultat. ") : ''}${message(caught)} ${t("The reviewed request is kept unchanged.", "La demande examinée est conservée à l’identique.")}`
    }
  } finally { if (version === generation) busy.value = false }
}
function discard() {
  if (!busy.value && current.value) {
    pending.value = null; persist(null); preview.value = null; acknowledged.value = false; groups.value = catalogOptionDrafts(current.value)
    notice.value = () => t("Retry discarded. Check the current options before making another change.", "Relance abandonnée. Vérifiez les options actuelles avant une nouvelle modification.")
  }
}
watch(() => [props.productId, props.actorId], () => {
  deferredLiveRead = false; generation++; busy.value = false; current.value = null; groups.value = []; pending.value = restore(); preview.value = null; acknowledged.value = false; error.value = null; notice.value = null; storageFailed.value = false
  void refresh()
}, { immediate: true })
defineExpose({ working: computed(() => busy.value || preview.value !== null), refreshQuietly })
</script>

<template>
  <section class="panel catalog-options-editor" :aria-label="t('Product options editor', 'Éditeur d’options produit')">
    <div class="options-heading"><div><h3>{{ t("Options & supplements", "Options et suppléments") }}</h3><p>{{ t('Build a clear choice for your customers. Prices are supplements to the product price, in CFA.', 'Présentez les choix clairement à vos clients. Les prix sont des suppléments au prix du produit, en francs CFA.') }}</p></div><button type="button" class="secondary" :disabled="busy || !!preview" @click="refresh">{{ busy ? t('Reading or saving…', 'Lecture ou enregistrement…') : t('Refresh options', 'Actualiser les options') }}</button></div>
    <p v-if="storageFailed" class="error-text" role="status">{{ t('Keep this page open until the change is confirmed. Refreshing may lose your draft.', 'Gardez cette page ouverte jusqu’à la confirmation. Une actualisation peut effacer votre brouillon.') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p><p v-if="notice" role="status">{{ notice() }}</p>
    <aside v-if="pending" class="options-review" :aria-label="t('Unconfirmed menu change', 'Modification du menu en attente de confirmation')"><h4>{{ t('Reviewed change awaiting confirmation', 'Modification examinée en attente de confirmation') }}</h4><p>{{ t(`${pending.body.groups.length} groups · ${pending.removedGroups} groups and ${pending.removedOptions} options removed.`, `${pending.body.groups.length} groupes · ${pending.removedGroups} groupes et ${pending.removedOptions} options supprimés.`) }}</p><p>{{ t('Check the current options before retrying the same change.', 'Vérifiez les options actuelles avant de relancer la même modification.') }}</p><button type="button" :disabled="busy" @click="submit">{{ t('Verify / retry reviewed change', 'Vérifier ou relancer la modification examinée') }}</button><button type="button" class="secondary" :disabled="busy || !current" @click="discard">{{ t('Discard retry', 'Abandonner la relance') }}</button></aside>
    <form v-if="current && !pending" @submit.prevent="review">
      <p v-if="!groups.length" class="options-empty">{{ t('This product has no options. Add a group such as “Size” or “Extras”, or leave it as a plain product.', 'Ce produit n’a pas d’options. Ajoutez un groupe, par exemple « Taille » ou « Suppléments », ou gardez le produit tel quel.') }}</p>
      <article v-for="(group, groupIndex) in groups" :key="group.clientId" class="option-group">
        <div class="options-heading"><h4>{{ t("Choice group", "Groupe de choix") }} {{ groupIndex + 1 }}</h4><button type="button" class="secondary" :disabled="locked" @click="groups.splice(groupIndex, 1)">{{ t('Remove group', 'Supprimer le groupe') }}</button></div>
        <div class="action-field-grid"><label>{{ t('Group name', 'Nom du groupe') }}<input v-model="group.name" required maxlength="120" :placeholder="t('Size, sauce, extras…', 'Taille, sauce, suppléments…')" :disabled="locked" /></label><label>{{ t('Minimum choices', 'Nombre minimal de choix') }}<input v-model="group.minChoices" type="number" min="0" max="50" step="1" required :disabled="locked" /></label><label>{{ t('Maximum choices', 'Nombre maximal de choix') }}<input v-model="group.maxChoices" type="number" min="0" max="50" step="1" required :disabled="locked" /></label><label class="options-toggle"><input v-model="group.active" type="checkbox" :disabled="locked" /> {{ t('Group available', 'Groupe disponible') }}</label></div>
        <p class="options-hint">{{ t('Minimum 0 makes the group optional. Minimum 1 makes a choice required. Unavailable options remain recorded.', 'Avec un minimum de 0, le groupe est facultatif. Avec un minimum de 1, un choix est obligatoire. Les options indisponibles restent enregistrées.') }}</p>
        <div v-for="(option, optionIndex) in group.options" :key="option.clientId" class="option-row action-field-grid"><label>{{ t('Option name', 'Nom de l’option') }}<input v-model="option.name" required maxlength="140" :placeholder="t('Regular, large, extra cheese…', 'Normal, grand, supplément fromage…')" :disabled="locked" /></label><label>{{ t('Supplement (CFA)', 'Supplément (CFA)') }}<input v-model="option.priceDeltaCfa" type="number" min="0" max="2147483647" step="1" required :disabled="locked" /></label><label class="options-toggle"><input v-model="option.active" type="checkbox" :disabled="locked" /> {{ t('Available', 'Disponible') }}</label><button type="button" class="secondary" :disabled="locked" @click="group.options.splice(optionIndex, 1)">{{ t('Remove option', 'Supprimer l’option') }}</button></div>
        <button type="button" class="secondary" :disabled="locked || group.options.length >= 50" @click="group.options.push(freshOption())">{{ t('+ Add option', '+ Ajouter une option') }}</button>
      </article>
      <div class="options-actions"><button type="button" class="secondary" :disabled="locked || groups.length >= 20" @click="addGroup">{{ t('+ Add choice group', '+ Ajouter un groupe de choix') }}</button><button type="submit" :disabled="locked">{{ t('Review menu changes', 'Examiner les modifications du menu') }}</button></div>
    </form>
    <aside v-if="preview" class="options-review" :aria-label="t('Confirm product options', 'Confirmer les options du produit')"><h4>{{ t('Confirm this product’s option menu', 'Confirmer le menu d’options de ce produit') }}</h4><p>{{ preview.body.groups.length }} {{ t("groups", "groupes") }} · {{ preview.body.groups.reduce((count, group) => count + group.options.length, 0) }} options.</p><p v-if="preview.removedGroups || preview.removedOptions" class="error-text">{{ t(`This removes ${preview.removedGroups} groups and ${preview.removedOptions} options from future catalog choices.`, `${preview.removedGroups} groupes et ${preview.removedOptions} options seront retirés des nouveaux choix du catalogue.`) }}</p><p>{{ t('Existing orders keep their selections. Review the saved options after confirming.', 'Les commandes existantes conservent leurs choix. Vérifiez les options après enregistrement.') }}</p><button type="button" :disabled="busy" @click="submit">{{ t('Confirm and save menu', 'Confirmer et enregistrer le menu') }}</button><button type="button" class="secondary" :disabled="busy" @click="preview = null">{{ t('Keep editing', 'Continuer la modification') }}</button></aside>
  </section>
</template>

<style scoped>
.catalog-options-editor { margin-top: 1rem; }
.options-heading, .options-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem; }
.options-heading h3, .options-heading h4 { margin: .2rem 0; }
.option-group, .options-review { border: 1px solid var(--line, #dce5e0); border-radius: 1rem; padding: 1rem; margin: 1rem 0; }
.option-row { border-top: 1px solid var(--line, #dce5e0); padding: .8rem 0; align-items: end; }
label { display: flex; flex-direction: column; gap: .35rem; }
.options-toggle { flex-direction: row; align-items: center; min-height: 2.5rem; }
.options-toggle input { width: auto; }
input { width: 100%; box-sizing: border-box; }
.options-hint, .options-empty { color: var(--muted, #62746d); }
.options-review { background: var(--soft, #f3f7f4); }
p, button { overflow-wrap: anywhere; }
</style>
