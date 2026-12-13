<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { referenceText, referenceSearchQuery } from './adminReferences'
import { computed, onUnmounted, ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { readLocalFixtures, type FixtureScenario, type LocalFixtureManifest } from './localFixtures'
const props = defineProps<{ request: AdminControlRequest; actorId?: string }>()
const emit = defineEmits<{ navigate: [category: FixtureScenario['category'], resourceIds: Record<string, string>] }>()
const manifest = ref<LocalFixtureManifest | null>(null)
const busy = ref(false)
const error = ref('')
const copied = ref('')
const search = ref('')
const category = ref('ALL')
const categories = computed(() => [...new Set(manifest.value?.scenarios.map(scenario => scenario.category) ?? [])].sort())
const scenarios = computed(() => {
  const query = referenceSearchQuery(search.value)
  return (manifest.value?.scenarios ?? []).filter(scenario => (category.value === 'ALL' || scenario.category === category.value) && (!query || [scenario.title, scenario.summary, scenario.category, ...Object.values(scenario.resourceIds), ...Object.values(scenario.resourceReferences ?? {}), ...scenario.nextActions].join(' ').toLowerCase().includes(query)))
})
let generation = 0
onUnmounted(() => { generation++ })
const frenchFixtureLabels: Record<string, string> = {
  dashboard: 'Vue d’ensemble', users: 'Utilisateurs', merchants: 'Commerçants', catalog: 'Catalogue', riders: 'Livreurs', orders: 'Commandes',
  deliveries: 'Livraisons', relay: 'Points relais', returns: 'Retours', payments: 'Paiements', commissions: 'Commissions', negotiations: 'Négociations',
  cooperatives: 'Coopératives', benefits: 'Avantages', notifications: 'Notifications', audit: 'Journal d’audit', settings: 'Paramètres',
  CUSTOMER: 'Client', MERCHANT_OWNER: 'Propriétaire commerçant', MERCHANT_STAFF: 'Personnel commerçant', COURIER: 'Livreur', RELAY_PARTNER: 'Partenaire relais',
  SUPPORT_AGENT: 'Agent d’assistance', ADMIN: 'Opérations', STAFF_MANAGER: 'Responsable du personnel', SUPER_ADMIN: 'Propriétaire',
}
const label = (key: string) => {
  const english = key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, value => value.toUpperCase())
  return t(english, frenchFixtureLabels[key] ?? english)
}
async function refresh() {
  if (busy.value) return
  const version = generation
  busy.value = true; error.value = ''; manifest.value = null
  try { const result = await readLocalFixtures(props.request); if (version === generation) { manifest.value = result; if (category.value !== 'ALL' && !categories.value.includes(category.value as FixtureScenario['category'])) category.value = 'ALL' } }
  catch (caught) { if (version === generation) error.value = displayAdminError(caught, t('Local scenarios could not be read. Refresh to try again.', 'Impossible de consulter les scénarios locaux. Actualisez pour réessayer.')) }
  finally { if (version === generation) busy.value = false }
}
async function copy(value: string, name: string) {
  try { await navigator.clipboard.writeText(value); copied.value = t(`${name} copied.`, `Valeur copiée · ${name}`) }
  catch { copied.value = t('Copy is unavailable in this browser. Select the displayed local value to copy it.', 'La copie automatique est indisponible dans ce navigateur. Sélectionnez la valeur locale affichée pour la copier.') }
}
watch(() => props.actorId, () => { generation++; busy.value = false; manifest.value = null; copied.value = ''; search.value = ''; category.value = 'ALL'; void refresh() }, { immediate: true })
</script>
<template>
  <section class="panel local-fixture-guide" :aria-label="t('Local scenario guide', 'Guide des scénarios locaux')">
    <header class="fixture-heading"><div><span class="eyebrow">{{ t('LOCAL FIXTURE · NO REAL PAYMENTS', 'ENVIRONNEMENT DE TEST LOCAL · AUCUN PAIEMENT RÉEL') }}</span><h2>{{ t('Practice the operations', 'S’entraîner aux opérations') }}</h2><p>{{ t('Named local accounts and recorded scenarios from this isolated database.', 'Comptes locaux et scénarios enregistrés dans cette base de données isolée.') }}</p></div><button class="secondary" type="button" :disabled="busy" @click="refresh">{{ busy ? t('Reading scenarios…', 'Chargement des scénarios…') : t('Refresh guide', 'Actualiser le guide') }}</button></header>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">{{ t('Reading the guarded local fixture manifest…', 'Chargement des données de test locales protégées…') }}</p>
    <template v-if="manifest">
      <p>{{ manifest.note }}</p>
      <p v-if="!manifest.seededAt">{{ t('Scenarios are not installed yet. In a separate terminal in sequo-admin, run', 'Les scénarios restent à installer. Dans un terminal séparé, ouvrez sequo-admin et exécutez') }} <code>npm run dev:fixtures</code>{{ t(', then refresh this guide. Existing data is retained.', ', puis actualisez ce guide. Les données existantes sont conservées.') }}</p>
      <template v-else>
        <p class="subtle">{{ t('Installed', 'Installé le') }} {{ formatAdminDateTime(manifest.seededAt) }} · {{ manifest.scenarios.length }} {{ t('scenarios', 'scénarios') }} · {{ t('Changes you make remain saved; refreshing does not reset them.', 'L’actualisation conserve les modifications enregistrées.') }}</p>
        <details class="fixture-accounts"><summary>{{ t('Named local accounts', 'Comptes locaux') }} ({{ manifest.accounts.length }})</summary><div class="fixture-account-grid"><article v-for="account in manifest.accounts" :key="account.id"><h3>{{ account.name }}</h3><p>{{ account.purpose }}</p><p>{{ account.roles.map(label).join(' · ') }}</p><small>{{ account.email }}</small><div class="fixture-value"><code>{{ referenceText(account) }}</code><button class="text-button" type="button" @click="copy(referenceText(account), t(account.name + ' reference', 'Référence de ' + account.name))">{{ t('Copy reference', 'Copier la référence') }}</button></div></article></div></details>
        <details class="fixture-browse">
          <summary>{{ t('Browse practice scenarios', 'Parcourir les scénarios d’entraînement') }} ({{ manifest.scenarios.length }})</summary>
          <p class="subtle">{{ t('Descriptions and proof values describe the original seed. Check each current record before acting; refreshing this guide preserves your edits and never issues new codes.', 'Les descriptions et les preuves correspondent aux données de départ. Vérifiez chaque enregistrement actuel avant d’agir. L’actualisation conserve vos modifications et ne génère aucun nouveau code.') }}</p>
          <div class="fixture-filters">
            <label>{{ t('Find a scenario', 'Trouver un scénario') }}<input v-model="search" type="search" :aria-label="t('Search practice scenarios', 'Rechercher des scénarios d’entraînement')" :placeholder="t('Search names, steps or references…', 'Rechercher un nom, une étape ou une référence…')" /></label>
            <label>{{ t('Category', 'Catégorie') }}<select v-model="category" :aria-label="t('Filter practice category', 'Filtrer par catégorie')"><option value="ALL">{{ t('All categories', 'Toutes les catégories') }}</option><option v-for="item in categories" :key="item" :value="item">{{ label(item) }}</option></select></label>
          </div>
          <p class="subtle" role="status">{{ scenarios.length }} {{ scenarios.length === 1 ? t('scenario', 'scénario') : t('scenarios', 'scénarios') }}</p>
          <p v-if="!scenarios.length">{{ t('No scenarios match these filters.', 'Aucun scénario ne correspond à ces filtres.') }}</p>
          <div class="fixture-scenarios"><article v-for="scenario in scenarios" :key="scenario.id" class="fixture-scenario"><div class="fixture-heading"><h3>{{ scenario.title }}</h3><span class="period-chip">{{ label(scenario.category) }}</span></div><p>{{ scenario.summary }}</p><ol v-if="scenario.nextActions.length"><li v-for="(action, index) in scenario.nextActions" :key="index">{{ action }}</li></ol><dl v-if="Object.keys(scenario.resourceIds).length"><div v-for="(value, name) in scenario.resourceIds" :key="name"><dt>{{ label(name) }}</dt><dd class="fixture-value"><code>{{ scenario.resourceReferences?.[name] ?? t('Reference unavailable', 'Référence indisponible') }}</code><button class="text-button" type="button" :disabled="!scenario.resourceReferences?.[name]" @click="copy(scenario.resourceReferences![name]!, label(name))">{{ t('Copy reference', 'Copier la référence') }}</button></dd></div></dl><details v-if="Object.keys(scenario.credentials).length" class="fixture-credentials"><summary>{{ t('Seed-time local proof values', 'Preuves locales des données de départ') }}</summary><p>{{ t('Test values for these named local records only. Codes can expire or be used once; refreshing does not renew or issue them.', 'Valeurs de test réservées à ces enregistrements locaux. Les codes peuvent expirer ou être à usage unique. L’actualisation ne les renouvelle pas et n’en génère aucun.') }}</p><dl><div v-for="(value, name) in scenario.credentials" :key="name"><dt>{{ label(name) }}</dt><dd class="fixture-value"><code>{{ value }}</code><button class="text-button" type="button" @click="copy(value, label(name))">{{ t('Copy', 'Copier') }}</button></dd></div></dl></details><button class="secondary" type="button" @click="emit('navigate', scenario.category, { ...scenario.resourceIds })">{{ t('Open', 'Ouvrir') }} {{ label(scenario.category) }}</button></article></div>
        </details>
      </template>
    </template>
    <p v-if="copied" class="subtle" role="status">{{ copied }}</p>
  </section>
</template>
<style scoped>
.local-fixture-guide { margin-block: 1rem; }
.fixture-heading { display: flex; justify-content: space-between; align-items: start; flex-wrap: wrap; gap: .75rem; }
.fixture-heading h2, .fixture-heading h3 { margin-block: .35rem; }
.fixture-scenarios, .fixture-account-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 1rem; margin-top: 1rem; }
.fixture-scenario, .fixture-account-grid article { border: 1px solid var(--line, #dce5e0); border-radius: .85rem; padding: 1rem; min-width: 0; }
.fixture-value { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .3rem 0; }
.fixture-value code { overflow-wrap: anywhere; user-select: all; }
.fixture-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: .75rem; margin-block: 1rem; }.fixture-filters label { display: grid; gap: .35rem; }.fixture-filters input, .fixture-filters select { width: 100%; }
.fixture-accounts, .fixture-browse, .fixture-credentials { margin-block: 1rem; }
dl { margin-block: .7rem; }dt { font-size: .8rem; color: var(--muted, #62746d); }dd { margin-inline-start: 0; }li { margin-bottom: .4rem; }p, small { overflow-wrap: anywhere; }
</style>
