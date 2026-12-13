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
const error = ref('')
const notice = ref('')
const storageFailed = ref(false)
const locked = computed(() => busy.value || !!preview.value || !!pending.value)
let generation = 0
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
function show(groupsFromServer: CatalogOptionGroup[]) {
  current.value = groupsFromServer
  groups.value = catalogOptionDrafts(groupsFromServer)
}
async function refresh() {
  if (busy.value || !props.productId.trim()) return
  const version = generation
  const productId = props.productId
  busy.value = true; error.value = ''; notice.value = ''; preview.value = null; current.value = null
  try {
    const result = await readCatalogOptions(productId, props.request)
    if (version !== generation) return
    show(result)
    if (pending.value && catalogOptionsMatch(result, pending.value.body)) {
      pending.value = null; persist(null); acknowledged.value = false; emit('changed')
      notice.value = t("The server confirms the reviewed menu, including its saved option identities.", "Le serveur confirme le menu examiné et les identifiants des options enregistrées.")
    } else notice.value = pending.value ? t("The reviewed menu is not confirmed. Inspect the server state before retrying or discarding the saved intent.", "Le menu examiné reste à confirmer. Vérifiez les données du serveur avant de relancer ou d’abandonner la demande enregistrée.") : t("Full server menu loaded, including unavailable groups and options.", "Le menu du serveur est chargé, y compris les groupes et les options indisponibles.")
  } catch (caught) { if (version === generation) error.value = message(caught) }
  finally { if (version === generation) busy.value = false }
}
function review() {
  if (locked.value || !current.value) return
  error.value = ''; notice.value = ''
  try { preview.value = prepareCatalogOptions(props.productId, current.value, groups.value) }
  catch (caught) { error.value = message(caught) }
}
async function submit() {
  const intent = pending.value ?? preview.value
  if (!intent || busy.value) return
  const version = generation
  pending.value = intent; persist(intent); preview.value = null; busy.value = true; error.value = ''; notice.value = ''; current.value = null
  try {
    const result = await writeCatalogOptions(intent, props.request, () => { if (version === generation) acknowledged.value = true })
    if (version !== generation) return
    show(result); pending.value = null; persist(null); acknowledged.value = false; emit('changed')
    notice.value = t("Option menu confirmed by server readback. Saved option identities are retained.", "Le menu d’options est confirmé par le serveur. Les identifiants des options sont conservés.")
  } catch (caught) {
    if (version === generation) error.value = `${acknowledged.value ? t("The server acknowledged the save, but readback is not confirmed. ", "Le serveur a répondu à l’enregistrement. La vérification reste à confirmer. ") : ''}${message(caught)} ${t("The reviewed request is kept unchanged.", "La demande examinée est conservée à l’identique.")}`
  } finally { if (version === generation) busy.value = false }
}
function discard() {
  if (!busy.value && current.value) {
    pending.value = null; persist(null); preview.value = null; acknowledged.value = false; groups.value = catalogOptionDrafts(current.value)
    notice.value = t("Saved local intent discarded after reading the server. Review the loaded menu before making another change.", "La demande enregistrée dans ce navigateur a été abandonnée après consultation du serveur. Vérifiez le menu avant une nouvelle modification.")
  }
}
watch(() => [props.productId, props.actorId], () => {
  generation++; busy.value = false; current.value = null; groups.value = []; pending.value = restore(); preview.value = null; acknowledged.value = false; error.value = ''; notice.value = ''; storageFailed.value = false
  void refresh()
}, { immediate: true })
defineExpose({ working: computed(() => busy.value || preview.value !== null) })
</script>

<template>
  <section class="panel catalog-options-editor" :aria-label="t('Product options editor', 'Éditeur d’options produit')">
    <div class="options-heading"><div><h3>{{ t("Options & supplements", "Options et suppléments") }}</h3><p>{{ t('Build a clear choice for your customers. Prices are supplements to the product price, in CFA.', 'Présentez les choix clairement à vos clients. Les prix sont des suppléments au prix du produit, en francs CFA.') }}</p></div><button type="button" class="secondary" :disabled="busy || !!preview" @click="refresh">{{ busy ? t('Reading or saving…', 'Lecture ou enregistrement…') : t('Reload server menu', 'Recharger le menu du serveur') }}</button></div>
    <p v-if="storageFailed" class="error-text" role="status">{{ t('This browser could not preserve the reviewed menu across reloads. Keep this page open until the server confirms it.', 'Ce navigateur n’a pas pu conserver le menu examiné après actualisation. Gardez cette page ouverte jusqu’à confirmation du serveur.') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <aside v-if="pending" class="options-review" :aria-label="t('Unconfirmed menu change', 'Modification du menu en attente de confirmation')"><h4>{{ t('Reviewed change awaiting confirmation', 'Modification examinée en attente de confirmation') }}</h4><p>{{ t(`${pending.body.groups.length} groups · ${pending.removedGroups} groups and ${pending.removedOptions} options removed.`, `${pending.body.groups.length} groupes · ${pending.removedGroups} groupes et ${pending.removedOptions} options supprimés.`) }}</p><p>{{ t('Refresh to inspect the server. Retrying keeps the same reviewed menu and checks the current server state first.', 'Actualisez pour consulter les données du serveur. Une relance vérifie d’abord leur état et conserve le même menu examiné.') }}</p><button type="button" :disabled="busy" @click="submit">{{ t('Verify / retry reviewed change', 'Vérifier ou relancer la modification examinée') }}</button><button type="button" class="secondary" :disabled="busy || !current" @click="discard">{{ t('Discard saved intent after review', 'Abandonner la demande enregistrée après examen') }}</button></aside>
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
    <aside v-if="preview" class="options-review" :aria-label="t('Confirm product options', 'Confirmer les options du produit')"><h4>{{ t('Confirm this product’s option menu', 'Confirmer le menu d’options de ce produit') }}</h4><p>{{ preview.body.groups.length }} {{ t("groups", "groupes") }} · {{ preview.body.groups.reduce((count, group) => count + group.options.length, 0) }} options.</p><p v-if="preview.removedGroups || preview.removedOptions" class="error-text">{{ t(`This removes ${preview.removedGroups} groups and ${preview.removedOptions} options from future catalog choices.`, `${preview.removedGroups} groupes et ${preview.removedOptions} options seront retirés des nouveaux choix du catalogue.`) }}</p><p>{{ t('Existing order snapshots keep their recorded selections. The server validates eligibility, prices and choices; the saved menu must be read back before confirmation.', 'Les commandes existantes conservent leurs choix enregistrés. Le serveur vérifie l’admissibilité, les prix et les choix. Il faut relire le menu enregistré pour confirmer la modification.') }}</p><button type="button" :disabled="busy" @click="submit">{{ t('Confirm and save menu', 'Confirmer et enregistrer le menu') }}</button><button type="button" class="secondary" :disabled="busy" @click="preview = null">{{ t('Keep editing', 'Continuer la modification') }}</button></aside>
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
