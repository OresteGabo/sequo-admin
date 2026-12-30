<script setup lang="ts">
import CopyableReference from './CopyableReference.vue'
import RiderMonitoringDetails from './RiderMonitoringDetails.vue'
import { revealStackedRecord } from './recordPreview'
import { displayAdminError } from './adminErrors'
import { useVisibleDeadline } from './adminVisibleDeadline'
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import type { AdminControlRequest } from './adminControls'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import {
  dispatchStatuses,
  filterRiderRoster,
  readRiderRoster,
  riderFilterValue,
  type DispatchStatus,
  type RiderRosterFilters,
  type RiderRosterMission,
  type RiderRosterPane,
  type RiderRosterRow,
} from './riderRoster'

const props = defineProps<{ request: AdminControlRequest; refreshKey?: number; active?: boolean; monitoringAvailable?: boolean }>()
const emit = defineEmits<{
  openRider: [rider: RiderRosterRow, pane: RiderRosterPane]
  openMission: [missionId: string]
  openDirectory: []
}>()
const rosterHeadingId = useId()
const selectedHeadingId = useId()
const monitoringDetails = ref<InstanceType<typeof RiderMonitoringDetails>>()
type ProfileTab = 'overview' | 'zones' | 'device' | 'actions'
const tab = ref<ProfileTab>('overview')
const focusedTab = ref<ProfileTab>()
const tabs = computed(() => [
  { id: 'overview', label: t('Overview', 'Aperçu') },
  ...(props.monitoringAvailable ? [
    { id: 'zones', label: t('Zones & Vehicle', 'Zones et véhicule') },
    { id: 'device', label: t('Device & Queue', 'Appareil et file') },
  ] as const : []),
  { id: 'actions', label: t('Actions', 'Actions') },
] as const)
const inactiveTabs = computed(() => tabs.value.filter(item => item.id !== tab.value))
watch(tabs, visible => {
  if (!visible.some(item => item.id === tab.value)) tab.value = 'overview'
  if (focusedTab.value && !visible.some(item => item.id === focusedTab.value)) focusedTab.value = undefined
})

function tabId(value: ProfileTab) {
  return `${selectedHeadingId}-tab-${value}`
}

function panelId(value: ProfileTab) {
  return `${selectedHeadingId}-panel-${value}`
}

function moveTabFocus(event: KeyboardEvent, index: number) {
  const size = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + size - 1) % size,
    ArrowRight: (index + 1) % size,
    Home: 0,
    End: size - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  const target = tabs.value[positions[event.key]!]
  if (!target) return
  event.preventDefault()
  document.getElementById(tabId(target.id))?.focus()
}

function resetTabFocus(event: FocusEvent) {
  const tablist = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !tablist.contains(event.relatedTarget)) focusedTab.value = undefined
}
const roster = ref<RiderRosterRow[]>([])
const selectedId = ref('')
const loading = ref(false)
const failed = ref<(() => string) | null>(null)
const loaded = ref(false)
const emptyFilters: RiderRosterFilters = { search: '', dispatchStatus: '', vehicle: '', workforce: '' }
const filters = reactive({ ...emptyFilters })
let requestVersion = 0

const states: Record<DispatchStatus, { labels: [string, string]; tone: string }> = {
  AVAILABLE: { labels: ['Available', 'Disponible'], tone: 'positive' },
  ASSIGNED: { labels: ['Assigned', 'Affecté'], tone: 'neutral' },
  INCIDENT: { labels: ['Incident', 'Incident'], tone: 'negative' },
  PAUSED: { labels: ['Paused', 'En pause'], tone: 'warning' },
  UNAVAILABLE: { labels: ['Unavailable', 'Indisponible'], tone: 'neutral' },
}
type Labels = Readonly<Record<string, readonly [string, string]>>
const vehicles: Labels = {
  MOTO: ['Motorcycle', 'Moto'], BICYCLE: ['Bicycle', 'Vélo'], CAR: ['Car', 'Voiture'],
  VAN: ['Van', 'Camionnette'], NOT_SET: ['Vehicle not recorded', 'Véhicule non renseigné'],
}
const workforces: Labels = {
  SEQUOSALARIED: ['SEQUO employee', 'Salarié SEQUO'], FREELANCER: ['Independent', 'Indépendant'],
  NOT_SET: ['Employment type not recorded', 'Statut professionnel non renseigné'],
}
const profileStatuses: Labels = {
  ACTIVE: ['Active', 'Actif'], INACTIVE: ['Inactive', 'Inactif'], SUSPENDED: ['Suspended', 'Suspendu'],
  PENDING: ['Pending', 'En attente'], ARCHIVED: ['Archived', 'Archivé'],
}
const unavailableReasons: Labels = {
  ACCOUNT_UNAVAILABLE: ['The rider’s account is unavailable for new assignments.', 'Le compte du livreur est indisponible pour de nouvelles affectations.'],
  WORKFORCE_UNSET: ['Employment type is missing.', 'Le statut professionnel n’est pas renseigné.'],
  VEHICLE_UNSUPPORTED: ['The rider needs an eligible vehicle to receive assignments.', 'Le livreur doit avoir un véhicule compatible pour recevoir des affectations.'],
}
const missionStatuses: Labels = {
  CREATED: ['Awaiting offer', 'En attente de proposition'],
  OFFERED_TO_COURIER: ['Offered to rider', 'Proposée au livreur'],
  ACCEPTED_BY_COURIER: ['Accepted by rider', 'Acceptée par le livreur'],
  PICKED_UP_FROM_SELLER: ['Collected from merchant', 'Récupérée chez le commerçant'],
  DEPOSITED_AT_RELAY: ['Deposited at relay', 'Déposée au point relais'],
  HANDED_TO_SEQUO: ['Handed to SEQUO', 'Remise à SEQUO'],
  PROBLEM_REPORTED: ['Incident reported', 'Incident signalé'],
  DELIVERED_TO_CUSTOMER: ['Delivered', 'Livrée'], RELEASED_BY_RELAY: ['Collected at relay', 'Retirée au point relais'],
  CANCELLED: ['Cancelled', 'Annulée'],
}
const missionModes: Labels = {
  STANDARD: ['Standard', 'Standard'], EXPRESS: ['Express', 'Express'],
  PROGRAMMED: ['Scheduled', 'Programmée'], CLICK_COLLECT: ['Click and collect', 'Retrait sur place'],
  RELAY: ['Relay delivery', 'Livraison en point relais'],
}
const destinations: Labels = {
  CUSTOMER_ADDRESS: ['Customer address', 'Adresse du client'],
  RELAY_POINT: ['Relay point', 'Point relais'],
  SEQUO_CONSOLIDATION: ['SEQUO consolidation', 'Regroupement SEQUO'],
}

function label(labels: Labels, key: string, fallback = t('Unavailable', 'Indisponible')): string {
  const translation = Object.hasOwn(labels, key) ? labels[key] : undefined
  return translation ? t(translation[0], translation[1]) : fallback
}

function stateLabel(status: DispatchStatus): string {
  const { labels } = states[status]
  return t(labels[0], labels[1])
}

function riderName(rider: RiderRosterRow): string {
  return rider.displayName?.trim() || t('Unnamed rider', 'Livreur sans nom')
}

function riderReference(rider: RiderRosterRow, fallback = t('Reference unavailable', 'Référence indisponible')): string {
  return referenceText({ courierId: rider.id, courierReference: rider.publicReference }, 'courierId', fallback)
}

function missionReference(mission: RiderRosterMission): string {
  return referenceText({ ...mission, missionId: mission.id }, 'missionId', t('Mission reference unavailable', 'Référence de mission indisponible'))
}

function orderReference(mission: RiderRosterMission): string {
  return referenceText(mission, 'orderId', t('Reference unavailable', 'Référence indisponible'))
}

function count(value: number): string {
  return value.toLocaleString(adminLanguage.value === 'fr' ? 'fr-FR' : 'en-GB')
}

function dateLabel(value: string): string {
  return Number.isNaN(Date.parse(value))
    ? t('Time unavailable', 'Heure indisponible')
    : formatAdminDateTime(value)
}

function riderOptions(field: 'vehicleType' | 'workforceType', selected: string) {
  const values = new Set(roster.value.map(row => riderFilterValue(row[field])))
  if (selected) values.add(selected)
  return [...values].sort((a, b) => label(field === 'vehicleType' ? vehicles : workforces, a)
    .localeCompare(label(field === 'vehicleType' ? vehicles : workforces, b), adminLanguage.value))
}

const vehicleOptions = computed(() => riderOptions('vehicleType', filters.vehicle))
const workforceOptions = computed(() => riderOptions('workforceType', filters.workforce))
const visibleRiders = computed(() => filterRiderRoster(roster.value, filters, rider => label(vehicles, riderFilterValue(rider.vehicleType))))
const selectedRider = computed(() => visibleRiders.value.find(row => row.id === selectedId.value) ?? visibleRiders.value[0])
watch(filters, () => {
  if (!visibleRiders.value.some(row => row.id === selectedId.value)) selectedId.value = ''
})
const hasFilters = computed(() => Boolean(filters.search.trim() || filters.dispatchStatus || filters.vehicle || filters.workforce))
const summary = computed(() => [
  { filter: '' as const, label: t('All riders', 'Tous les livreurs'), icon: 'groups', count: roster.value.length },
  { filter: 'AVAILABLE' as const, label: t('Available for assignments', 'Disponibles pour les affectations'), icon: 'check', count: roster.value.filter(row => row.dispatchStatus === 'AVAILABLE').length },
  { filter: 'ASSIGNED' as const, label: t('Assigned', 'Affectés'), icon: 'local_shipping', count: roster.value.filter(row => row.dispatchStatus === 'ASSIGNED').length },
  { filter: 'INCIDENT' as const, label: t('With incidents', 'Avec incident'), icon: 'warning', count: roster.value.filter(row => row.dispatchStatus === 'INCIDENT').length },
])
const selectedNote = computed(() => {
  const rider = selectedRider.value
  if (!rider) return ''
  if (rider.paused) {
    if (!rider.pausedUntil) return t('New assignments are paused.', 'Les nouvelles affectations sont suspendues.')
    const time = dateLabel(rider.pausedUntil)
    return t('Assignments paused until ' + time, 'Affectations suspendues jusqu’au ' + time)
  }
  return rider.dispatchStatus === 'UNAVAILABLE' && rider.unavailableReason
    ? label(unavailableReasons, rider.unavailableReason, '')
    : ''
})

function selectSummary(dispatchStatus: DispatchStatus | '' = '') {
  Object.assign(filters, emptyFilters, { dispatchStatus })
}

async function load() {
  const version = ++requestVersion
  loading.value = true
  try {
    const data = await readRiderRoster(props.request)
    if (version === requestVersion) {
      selectedId.value = selectedRider.value?.id ?? ''
      roster.value = data
      failed.value = null
      loaded.value = true
    }
  } catch (failure) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(failure, t('Could not load the rider roster.', 'Impossible de charger la liste des livreurs.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

watch(() => props.request, () => {
  roster.value = []
  failed.value = null
  loaded.value = false
  selectedId.value = ''
  void load()
}, { immediate: true })
async function refreshQuietly() {
  await Promise.all([loading.value ? undefined : load(), monitoringDetails.value?.refresh()])
}
watch(() => props.refreshKey, () => { void refreshQuietly() })
onBeforeUnmount(() => { requestVersion++ })
useVisibleDeadline(
  () => roster.value.filter(rider => rider.paused).map(rider => rider.pausedUntil),
  () => { void refreshQuietly() },
  () => props.active !== false,
)
defineExpose({ refreshQuietly })
</script>

<template>
  <div class="rider-roster">
    <div v-if="loaded" class="roster-summary" :aria-label="t('Rider availability summary', 'Disponibilité des livreurs')" role="group">
      <button
        v-for="card in summary"
        :key="card.filter"
        class="secondary roster-summary-card"
        type="button"
        :aria-pressed="!filters.search.trim() && !filters.vehicle && !filters.workforce && filters.dispatchStatus === card.filter"
        @click="selectSummary(card.filter)"
      >
        <span><AdminIcon :name="card.icon" :size="17" /> {{ card.label }}</span>
        <strong>{{ count(card.count) }}</strong>
      </button>
    </div>

    <div class="roster-layout record-split-view">
      <div class="roster-list">
        <div v-if="loaded" class="roster-filters">
          <label class="roster-search">
            {{ t('Search', 'Recherche') }}
            <input v-model="filters.search" type="search" :placeholder="t('Name, reference or vehicle', 'Nom, référence ou véhicule')" />
          </label>
          <label>
            {{ t('Assignment status', 'Statut d’affectation') }}
            <select v-model="filters.dispatchStatus" :aria-label="t('Assignment status', 'Statut d’affectation')">
              <option value="">{{ t('All statuses', 'Tous les statuts') }}</option>
              <option v-for="status in dispatchStatuses" :key="status" :value="status">{{ stateLabel(status) }}</option>
            </select>
          </label>
          <label>
            {{ t('Vehicle', 'Véhicule') }}
            <select v-model="filters.vehicle" :aria-label="t('Vehicle', 'Véhicule')">
              <option value="">{{ t('All vehicles', 'Tous les véhicules') }}</option>
              <option v-for="vehicle in vehicleOptions" :key="vehicle" :value="vehicle">{{ label(vehicles, vehicle) }}</option>
            </select>
          </label>
          <label>
            {{ t('Employment type', 'Statut professionnel') }}
            <select v-model="filters.workforce" :aria-label="t('Employment type', 'Statut professionnel')">
              <option value="">{{ t('All types', 'Tous les statuts') }}</option>
              <option v-for="workforce in workforceOptions" :key="workforce" :value="workforce">{{ label(workforces, workforce) }}</option>
            </select>
          </label>
          <button v-if="hasFilters" class="text-button roster-clear" type="button" @click="selectSummary()">
            {{ t('Clear filters', 'Effacer les filtres') }}
          </button>
        </div>

        <section class="panel roster-directory" :aria-labelledby="rosterHeadingId">
          <header class="panel-heading">
            <h2 :id="rosterHeadingId">
              {{ t('Rider roster', 'Liste des livreurs') }}<template v-if="loaded"> ({{ count(visibleRiders.length) }})</template>
            </h2>
            <p v-if="loaded && hasFilters" role="status">
              {{ t(count(visibleRiders.length) + ' of ' + count(roster.length), count(visibleRiders.length) + ' sur ' + count(roster.length)) }}
            </p>
          </header>
          <div v-if="failed && !loaded" class="roster-load-error">
            <p class="error-text" role="alert">
              {{ failed() }}
            </p>
            <button type="button" class="secondary" :disabled="loading" @click="load">
              <AdminIcon name="refresh" :size="16" />{{ t('Retry', 'Réessayer') }}
            </button>
            <button type="button" class="text-button" @click="emit('openDirectory')">
              {{ t('Open rider directory', 'Ouvrir le répertoire des livreurs') }}
            </button>
          </div>
          <p v-else-if="loading && !loaded" role="status">{{ t('Loading riders…', 'Chargement des livreurs…') }}</p>
          <p v-else-if="loaded && !roster.length" role="status">{{ t('No riders are registered.', 'Aucun livreur n’est inscrit.') }}</p>
          <p v-else-if="loaded && !visibleRiders.length" role="status">{{ t('No riders match these filters.', 'Aucun livreur ne correspond à ces filtres.') }}</p>

          <div v-if="visibleRiders.length" class="resource-table-wrap roster-table-wrap" role="region" :aria-labelledby="rosterHeadingId" tabindex="0">
            <table class="resource-table" role="table" :aria-labelledby="rosterHeadingId">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">{{ t('Rider', 'Livreur') }}</th>
                  <th scope="col" role="columnheader">{{ t('Vehicle / employment type', 'Véhicule / statut professionnel') }}</th>
                  <th scope="col" role="columnheader">{{ t('Assignment', 'Mission') }}</th>
                  <th scope="col" role="columnheader">{{ t('Assignment status', 'Statut d’affectation') }}</th>
                  <th scope="col" role="columnheader">{{ t('Completed', 'Terminées') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="rider in visibleRiders"
                  :key="rider.id"
                  class="roster-row"
                  :class="{ 'row-selected': selectedRider?.id === rider.id }"
                  role="row"
                  @click="selectedId = rider.id; revealStackedRecord($event)"
                >
                  <td role="cell">
                    <button
                      class="text-button roster-rider-button"
                      type="button"
                      :aria-pressed="selectedRider?.id === rider.id"
                    >
                      <strong>{{ riderName(rider) }}</strong>
                      <small>{{ riderReference(rider) }}</small>
                    </button>
                  </td>
                  <td role="cell">
                    {{ label(vehicles, riderFilterValue(rider.vehicleType)) }}
                    <small>{{ label(workforces, riderFilterValue(rider.workforceType)) }}</small>
                  </td>
                  <td role="cell" class="roster-mission">
                    <span class="roster-field-label" aria-hidden="true">{{ t('Assignment', 'Mission') }}</span>
                    <template v-if="rider.missions[0]">
                      {{ missionReference(rider.missions[0]) }}
                      <small v-if="rider.missions.length > 1">
                        {{ t('+ ' + count(rider.missions.length - 1) + ' more', '+ ' + count(rider.missions.length - 1) + ' autre(s)') }}
                      </small>
                      <small v-else>{{ label(missionStatuses, rider.missions[0].status) }}</small>
                    </template>
                    <template v-else>—</template>
                  </td>
                  <td role="cell" class="roster-state"><span class="status-pill" :class="states[rider.dispatchStatus].tone">{{ stateLabel(rider.dispatchStatus) }}</span></td>
                  <td role="cell" class="roster-count">
                    <span class="roster-field-label" aria-hidden="true">{{ t('Completed', 'Terminées') }}</span>
                    {{ count(rider.completedMissionCount) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="failed && loaded" class="subtle" role="status">
            {{ t('The rider roster could not be refreshed. Showing the last loaded roster.', 'Impossible d’actualiser la liste des livreurs. La dernière liste chargée reste affichée.') }}
          </p>
        </section>
      </div>

      <aside v-if="selectedRider" class="panel roster-profile record-preview" tabindex="-1" :aria-labelledby="selectedHeadingId">
        <header class="panel-heading roster-profile-heading">
          <div class="roster-identity">
            <span class="roster-avatar"><AdminIcon name="person" :size="19" /></span>
            <div class="roster-identity-text">
              <h2 :id="selectedHeadingId">{{ riderName(selectedRider) }}</h2>
              <p>
                <CopyableReference plain :reference="riderReference(selectedRider, '')"
                  :label="t('Copy rider reference', 'Copier la référence du livreur')">
                  <template #empty>{{ riderReference(selectedRider) }}</template>
                </CopyableReference>
              </p>
            </div>
          </div>
          <div class="roster-statuses">
            <span class="status-pill" :class="states[selectedRider.dispatchStatus].tone">{{ stateLabel(selectedRider.dispatchStatus) }}</span>
            <span class="status-pill" :class="{ positive: selectedRider.status === 'ACTIVE' }">{{ label(profileStatuses, selectedRider.status) }}</span>
          </div>
        </header>

        <div class="roster-tabs" role="tablist" :aria-label="t('Rider monitoring', 'Suivi du livreur')" @focusout="resetTabFocus">
          <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" class="roster-tab"
            type="button" role="tab" :aria-controls="panelId(item.id)"
            :aria-selected="tab === item.id" :tabindex="(focusedTab ?? tab) === item.id ? 0 : -1"
            @focus="focusedTab = item.id" @keydown="moveTabFocus($event, index)" @click="tab = item.id">
            {{ item.label }}
          </button>
        </div>

        <div v-for="item in inactiveTabs" :id="panelId(item.id)" :key="item.id"
          role="tabpanel" :aria-labelledby="tabId(item.id)" hidden />
        <section :id="panelId(tab)" class="roster-tab-panel" role="tabpanel" :aria-labelledby="tabId(tab)" tabindex="0">
          <template v-if="tab === 'overview'">
            <dl class="roster-profile-info">
              <div><dt>{{ t('Employment type', 'Statut professionnel') }}</dt><dd>{{ label(workforces, riderFilterValue(selectedRider.workforceType)) }}</dd></div>
              <div><dt>{{ t('Vehicle', 'Véhicule') }}</dt><dd>{{ label(vehicles, riderFilterValue(selectedRider.vehicleType)) }}</dd></div>
              <div><dt>{{ t('Completed missions', 'Missions terminées') }}</dt><dd>{{ count(selectedRider.completedMissionCount) }}</dd></div>
            </dl>
            <p v-if="selectedNote" class="roster-note">{{ selectedNote }}</p>

            <section class="roster-assignments">
              <h3>{{ t('Current assignments', 'Missions en cours') }}</h3>
              <p v-if="!selectedRider.missions.length">{{ t('No active assignments.', 'Aucune mission en cours.') }}</p>
              <ul v-else>
                <li v-for="mission in selectedRider.missions" :key="mission.id">
                  <button type="button" class="text-button" @click="emit('openMission', mission.id)">
                    {{ t('Open mission', 'Ouvrir la mission') }} {{ missionReference(mission) }}
                    <AdminIcon name="chevron_right" :size="15" />
                  </button>
                  <span>{{ label(missionStatuses, mission.status) }} · {{ label(missionModes, mission.deliveryMode) }}</span>
                  <span>{{ t('Order', 'Commande') }} {{ orderReference(mission) }} · {{ label(destinations, mission.destinationType) }}</span>
                  <time :datetime="mission.updatedAt">{{ dateLabel(mission.updatedAt) }}</time>
                </li>
              </ul>
            </section>
          </template>
          <RiderMonitoringDetails v-else-if="monitoringAvailable && (tab === 'zones' || tab === 'device')" ref="monitoringDetails"
            :view="tab" :courier-id="selectedRider.id" :request="request" :active="active !== false"
            :vehicle="label(vehicles, riderFilterValue(selectedRider.vehicleType))" />
          <div v-else class="roster-history-actions">
            <button type="button" class="secondary" @click="emit('openRider', selectedRider, 'deliveries')">
              <AdminIcon name="history" :size="16" />{{ t('Delivery history', 'Historique des livraisons') }}
            </button>
            <button type="button" class="secondary" @click="emit('openRider', selectedRider, 'pay')">
              <AdminIcon name="payments" :size="16" />{{ t('Recorded pay', 'Rémunération enregistrée') }}
            </button>
          </div>
        </section>

        <div class="roster-actions">
          <button type="button" class="secondary" @click="emit('openRider', selectedRider, 'details')">
            {{ t('Rider details', 'Détails du livreur') }}
          </button>
          <button type="button" @click="emit('openRider', selectedRider, 'availability')">
            {{ t('Availability', 'Disponibilité') }}
          </button>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.rider-roster { container-type: inline-size; --roster-panel-padding: 14px; }
.roster-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.roster-summary .roster-summary-card {
  display: grid;
  justify-content: start;
  justify-items: start;
  align-content: space-between;
  gap: 8px;
  min-height: 74px;
  padding: 9px 13px;
  border-color: var(--line);
  border-radius: 6px;
  color: var(--ink);
  text-align: start;
  font-weight: 550;
}
.roster-summary .roster-summary-card[aria-pressed='true'] {
  background: var(--dispatch-attention);
  border-color: var(--dispatch-row-marker);
}
.roster-summary-card span { display: flex; align-items: center; gap: 7px; }
.roster-summary-card strong { font-size: 23px; font-variant-numeric: tabular-nums; line-height: 1.15; }
.roster-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 9px; margin-bottom: 13px; }
.roster-filters label { flex: 1 1 104px; min-width: 0; gap: 4px; font-weight: 550; }
.roster-filters .roster-search { flex: 3 1 185px; }
.roster-filters :is(input, select) { width: 100%; font-weight: 450; padding-block: 6px; min-height: 34px; }
.roster-clear { min-height: 34px; }
.roster-layout { display: grid; align-items: start; gap: 14px; }
.roster-list, .roster-profile { min-width: 0; }
.rider-roster :is(.roster-directory, .roster-profile) {
  padding: var(--roster-panel-padding);
  border-radius: var(--dispatch-panel-radius);
  box-shadow: var(--dispatch-panel-shadow);
}
.roster-directory .panel-heading { margin-block-end: 10px; }
.roster-table-wrap:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: 3px; }
.roster-table-wrap table { min-width: 490px; }
.roster-table-wrap .resource-table :is(th, td) { padding: 7px 8px; }
.roster-field-label { display: none; }
.roster-table-wrap th:last-child, .roster-count { text-align: end; font-variant-numeric: tabular-nums; }
.roster-row { cursor: pointer; }
.roster-row .roster-rider-button {
  display: grid;
  gap: 2px;
  min-height: 36px;
  padding-block: 0;
  text-align: start;
  justify-content: start;
  overflow-wrap: anywhere;
}
.roster-rider-button small { font-weight: 400; }
.roster-profile .roster-profile-heading { align-items: center; justify-content: space-between; gap: 6px; margin-block-end: 8px; }
.roster-identity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.roster-identity-text { min-width: 0; overflow-wrap: anywhere; }
.roster-identity-text p { margin-block-start: 2px; }
.roster-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--green-ink);
  background: var(--dispatch-attention);
}
.roster-statuses { display: flex; flex-wrap: wrap; gap: 4px; }
.roster-tabs {
  display: flex;
  overflow-x: auto;
  margin-inline: calc(-1 * var(--roster-panel-padding));
  padding-inline: var(--roster-panel-padding);
  border-block-end: 1px solid var(--line);
}
.roster-tabs .roster-tab {
  flex: 1 0 auto;
  min-height: 35px;
  padding: 5px 6px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.roster-tabs .roster-tab:hover { background: var(--dispatch-tint); color: var(--ink); }
.roster-tabs .roster-tab[aria-selected='true'] {
  border-block-end-color: var(--dispatch-row-marker);
  color: var(--ink);
  font-weight: 700;
}
.roster-tabs .roster-tab:focus-visible { outline-offset: -3px; }
.roster-tab-panel { padding-block: 13px; }
.roster-tab-panel:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.roster-profile-info { margin: 0; display: grid; gap: 6px; }
.roster-profile-info div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 8px; }
.roster-profile-info dt { color: var(--muted); }
.roster-profile-info dd { color: var(--ink); text-align: end; }
.roster-load-error { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.roster-load-error p { margin: 0; }
.roster-note { margin: 12px 0 0; color: var(--ink-soft); }
.roster-assignments { border-block-start: 1px solid var(--line); margin-block-start: 12px; padding-block-start: 12px; }
.roster-assignments h3 { margin: 0 0 6px; font-size: 14px; }
.roster-assignments p { margin: 0; color: var(--muted); }
.roster-assignments ul { list-style: none; padding: 0; margin: 0; }
.roster-assignments li { display: grid; gap: 3px; }
.roster-assignments li + li { border-top: 1px solid var(--line); margin-top: 6px; padding-top: 6px; }
.roster-assignments li button { justify-content: start; text-align: start; }
.roster-assignments li :is(span, time) { color: var(--muted); font-size: 12px; }
.roster-actions, .roster-history-actions { display: flex; flex-wrap: wrap; gap: 6px 8px; }
.roster-actions {
  margin-inline: calc(-1 * var(--roster-panel-padding));
  padding: 9px var(--roster-panel-padding) 0;
  border-block-start: 1px solid var(--line);
}
.roster-actions button { min-height: 34px; padding: 5px 10px; }
@container (max-width: 460px) {
  .roster-filters .roster-search { flex-basis: 100%; }
}
@container (max-width: 560px) {
  .roster-table-wrap table, .roster-table-wrap tbody { display: block; min-width: 0; }
  .roster-table-wrap thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .roster-table-wrap .roster-row {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    align-items: start;
    gap: 5px 8px;
    padding: 8px 10px;
    border-block-start: 1px solid var(--line);
  }
  .roster-table-wrap .resource-table .roster-row td { padding: 0; border: 0; box-shadow: none; }
  .roster-table-wrap .resource-table > tbody > .roster-row.row-selected > td:first-child { box-shadow: none; }
  .roster-row.row-selected { box-shadow: inset 3px 0 0 var(--dispatch-row-marker); }
  .roster-row .roster-state { grid-area: 1 / 2; justify-self: end; padding-block-start: 2px; }
  .roster-state .status-pill { white-space: normal; }
  .roster-row .roster-mission { grid-area: 3 / 1 / auto / -1; }
  .roster-field-label { display: inline; margin-inline-end: 4px; color: var(--muted); font-size: 11px; }
}
@container (min-width: 670px) {
  .roster-summary { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@container (min-width: 875px) {
  .roster-layout { grid-template-columns: minmax(0, 1fr) minmax(320px, 35%); }
}
@media (min-height: 480px) {
  @container (min-width: 875px) {
    .roster-profile {
      position: sticky;
      max-height: var(--workspace-preview-height);
      overflow-y: auto;
    }
  }
}
</style>
