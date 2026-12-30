<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import FleetMap, { type FleetMapMarker } from './FleetMap.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import {
  isFleetPoint, matchFleetSearch, pendingDispatch, readLiveFleet,
  type FleetHub, type FleetMission, type FleetRider, type LiveFleet,
} from './liveFleet'

const props = defineProps<{
  request: AdminControlRequest
  active: boolean
  online: boolean
  live: boolean
}>()
const emit = defineEmits<{ openDelivery: [missionId: string]; openRider: [courierId: string] }>()

type Selection = { kind: 'mission' | 'rider' | 'hub'; id: string; markerId?: string }
type FleetStatus = 'all' | 'pending' | 'assigned' | 'incident' | 'available'
type FleetMarker = FleetMapMarker & { selection: Selection }

const fleet = shallowRef<LiveFleet>()
const loading = ref(false)
const failed = ref<(() => string)>()
const search = ref('')
const status = ref<FleetStatus>('all')
const zoneId = ref('')
const hubId = ref('')
const layers = ref({ deliveries: true, hubs: true, incidents: true })
const selected = ref<Selection>()
let requestVersion = 0

const zones = computed(() => new Map(fleet.value?.zones.map(zone => [zone.id, zone.name])))
const hubsById = computed(() => new Map(fleet.value?.hubs.map(hub => [hub.id, hub])))
const ridersById = computed(() => new Map(fleet.value?.riders.map(rider => [rider.id, rider])))

function riderLabel(rider: FleetRider) {
  return rider.displayName?.trim() || t('Unnamed rider', 'Livreur sans nom')
}

function riderReference(rider: FleetRider) {
  return referenceText({ courierId: rider.id, courierReference: rider.publicReference }, 'courierId', '')
}

function hubReference(hub: FleetHub) {
  return referenceText({ relayPointId: hub.id, relayReference: hub.publicReference }, 'relayPointId', '')
}

function missionLabel(mission: FleetMission) {
  const order = referenceText(mission, 'orderId', '')
  if (order) return t('Order', 'Commande') + ' ' + order
  const delivery = referenceText({ ...mission, missionId: mission.id }, 'missionId', '')
  return delivery ? t('Delivery', 'Livraison') + ' ' + delivery : t('Delivery', 'Livraison')
}

function statusLabel(value: string) {
  return formatAdminCode(value, adminLanguage.value)
}

function missionStatus(mission: FleetMission) {
  return pendingDispatch(mission) ? t('Awaiting dispatch', 'En attente d’affectation') : statusLabel(mission.status)
}

function missionSubtitle(mission: FleetMission) {
  const zone = mission.pickupZoneId ? zones.value.get(mission.pickupZoneId) : undefined
  return zone ? `${missionStatus(mission)} · ${zone}` : missionStatus(mission)
}

function tone(value: string) {
  if (value === 'AVAILABLE') return 'positive'
  if (value === 'INCIDENT' || value === 'PROBLEM_REPORTED') return 'negative'
  return value === 'PAUSED' || value === 'CREATED' ? 'warning' : 'neutral'
}

function hubArea(hub: FleetHub) {
  return [hub.neighborhood, hub.city].filter(Boolean).join(' · ')
}

function missionMatchesStatus(mission: FleetMission) {
  if (status.value === 'pending') return pendingDispatch(mission)
  if (status.value === 'assigned') return Boolean(mission.courierId)
  if (status.value === 'incident') return mission.status === 'PROBLEM_REPORTED'
  return status.value !== 'available'
}

const visibleHubs = computed(() => (fleet.value?.hubs ?? []).filter(hub =>
  (!hubId.value || hub.id === hubId.value) &&
  (!zoneId.value || hub.zoneId === zoneId.value) &&
  (hub.id === hubId.value || matchFleetSearch(search.value, [hub.name, hubArea(hub), hubReference(hub)])),
))

const visibleMissions = computed(() => (fleet.value?.missions ?? []).filter(mission => {
  const hub = mission.relayPointId ? hubsById.value.get(mission.relayPointId) : undefined
  if ((hubId.value && mission.relayPointId !== hubId.value) ||
      (zoneId.value && mission.pickupZoneId !== zoneId.value && hub?.zoneId !== zoneId.value) ||
      !missionMatchesStatus(mission)) return false
  const rider = mission.courierId ? ridersById.value.get(mission.courierId) : undefined
  return matchFleetSearch(search.value, [
    missionLabel(mission), mission.publicReference, mission.orderReference,
    rider && riderLabel(rider), rider && riderReference(rider), hub?.name,
    mission.pickupZoneId && zones.value.get(mission.pickupZoneId),
  ])
}))
const visibleCourierIds = computed(() => new Set(visibleMissions.value.map(mission => mission.courierId)))
const visibleRiders = computed(() => (fleet.value?.riders ?? []).filter(rider => {
  if (status.value === 'assigned' && rider.dispatchStatus !== 'ASSIGNED' && rider.dispatchStatus !== 'INCIDENT') return false
  if (status.value === 'incident' && rider.dispatchStatus !== 'INCIDENT') return false
  if ((status.value === 'available' || status.value === 'pending') && rider.dispatchStatus !== 'AVAILABLE') return false
  if (hubId.value || zoneId.value) return visibleCourierIds.value.has(rider.id)
  return visibleCourierIds.value.has(rider.id) || matchFleetSearch(search.value, [riderLabel(rider), riderReference(rider)])
}))
const pending = computed(() => visibleMissions.value.filter(pendingDispatch))
const inProgress = computed(() => visibleMissions.value.filter(mission => !pendingDispatch(mission)))
const missionSections = computed(() => [
  { title: t('Pending dispatch', 'En attente d’affectation'), rows: pending.value, empty: t('No deliveries awaiting dispatch.', 'Aucune livraison en attente d’affectation.') },
  { title: t('In progress', 'En cours'), rows: inProgress.value, empty: t('No deliveries in progress.', 'Aucune livraison en cours.') },
])
const availableRiderCount = computed(() => fleet.value?.riders.filter(rider => rider.dispatchStatus === 'AVAILABLE').length ?? 0)

const activeSelection = computed<Selection | undefined>(() => {
  const item = selected.value
  if (item?.kind === 'mission' && visibleMissions.value.some(mission => mission.id === item.id)) return item
  if (item?.kind === 'rider' && visibleRiders.value.some(rider => rider.id === item.id)) return item
  if (item?.kind === 'hub' && visibleHubs.value.some(hub => hub.id === item.id)) return item
  if (pending.value[0]) return { kind: 'mission', id: pending.value[0].id }
  if (inProgress.value[0]) return { kind: 'mission', id: inProgress.value[0].id }
  if (visibleRiders.value[0]) return { kind: 'rider', id: visibleRiders.value[0].id }
  if (visibleHubs.value[0]) return { kind: 'hub', id: visibleHubs.value[0].id }
})
const selectedMission = computed(() => activeSelection.value?.kind === 'mission'
  ? visibleMissions.value.find(mission => mission.id === activeSelection.value?.id) : undefined)
const selectedRider = computed(() => activeSelection.value?.kind === 'rider'
  ? ridersById.value.get(activeSelection.value.id) : undefined)
const selectedHub = computed(() => activeSelection.value?.kind === 'hub'
  ? hubsById.value.get(activeSelection.value.id) : undefined)
const assignedRider = computed(() => selectedMission.value?.courierId
  ? ridersById.value.get(selectedMission.value.courierId) : undefined)
const hubForMission = computed(() => selectedMission.value?.relayPointId
  ? hubsById.value.get(selectedMission.value.relayPointId) : undefined)
const riderDeliveries = computed(() => selectedRider.value
  ? (fleet.value?.missions ?? []).filter(mission => mission.courierId === selectedRider.value?.id) : [])

function dropoffLabel(mission: FleetMission) {
  return mission.destinationType === 'CUSTOMER_ADDRESS'
    ? t('Approximate drop-off', 'Zone de livraison approximative')
    : t('Drop-off', 'Destination')
}

const markers = computed<FleetMarker[]>(() => {
  const pins: FleetMarker[] = []
  for (const mission of visibleMissions.value) {
    const stops = [
      { point: mission.pickup, kind: 'pickup', label: t('Pickup', 'Collecte'), show: layers.value.deliveries },
      { point: mission.dropoff, kind: 'dropoff', label: dropoffLabel(mission), show: layers.value.deliveries },
      { point: mission.incident, kind: 'incident', label: t('Incident report', 'Incident signalé'), show: layers.value.incidents },
    ] as const
    for (const { point, kind, label, show } of stops) {
      if (!point || !show) continue
      const id = `${kind}:${mission.id}`
      pins.push({ id, kind, label: `${label} · ${missionLabel(mission)}`, latitude: point.latitude, longitude: point.longitude,
        selection: { kind: 'mission', id: mission.id, markerId: id } })
    }
  }
  if (layers.value.hubs) {
    for (const hub of visibleHubs.value) {
      if (!isFleetPoint(hub)) continue
      const id = `hub:${hub.id}`
      pins.push({ id, kind: 'hub', label: t('Hub', 'Point relais') + ' · ' + hub.name, latitude: hub.latitude, longitude: hub.longitude,
        selection: { kind: 'hub', id: hub.id, markerId: id } })
    }
  }
  return pins
})
const selectedMarker = computed(() => {
  const selection = activeSelection.value
  if (!selection) return undefined
  return markers.value.find(marker => marker.id === selection.markerId)?.id ??
    markers.value.find(marker => marker.selection.kind === selection.kind && marker.selection.id === selection.id)?.id
})

function selectMarker(id: string) {
  selected.value = markers.value.find(marker => marker.id === id)?.selection
}

function selectHub() {
  if (hubId.value) selected.value = { kind: 'hub', id: hubId.value }
}

function selectZone() {
  const hub = hubsById.value.get(hubId.value)
  if (zoneId.value && hub && hub.zoneId !== zoneId.value) hubId.value = ''
}

async function refreshQuietly() {
  if (!props.active || !props.online || loading.value) return
  const version = ++requestVersion
  loading.value = true
  try {
    const snapshot = await readLiveFleet(props.request)
    if (version === requestVersion) {
      fleet.value = snapshot
      failed.value = undefined
      if (hubId.value && !hubsById.value.has(hubId.value)) hubId.value = ''
      if (zoneId.value && !zones.value.has(zoneId.value)) zoneId.value = ''
    }
  } catch (error) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(error, t('Could not load the fleet.', 'Impossible de charger la flotte.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

watch(() => props.request, () => {
  requestVersion++
  loading.value = false
  fleet.value = undefined
  failed.value = undefined
  selected.value = undefined
  void refreshQuietly()
}, { immediate: true })
watch([() => props.active, () => props.online], () => {
  if (!fleet.value) void refreshQuietly()
})
onBeforeUnmount(() => { requestVersion++ })
defineExpose({ loading, refreshQuietly })
</script>

<template>
  <div class="fleet-workspace">
    <div v-if="fleet" class="fleet-toolbar">
      <div class="fleet-filters">
        <label class="fleet-search">
          {{ t('Search', 'Recherche') }}
          <span>
            <AdminIcon name="search" :size="16" />
            <input v-model="search" type="search" :placeholder="t('Rider, order or hub', 'Livreur, commande ou relais')" />
          </span>
        </label>
        <label>
          {{ t('Status', 'Statut') }}
          <select v-model="status">
            <option value="all">{{ t('All statuses', 'Tous les statuts') }}</option>
            <option value="pending">{{ t('Pending dispatch', 'En attente d’affectation') }}</option>
            <option value="assigned">{{ t('Assigned', 'Affectées') }}</option>
            <option value="incident">{{ t('Incidents', 'Incidents') }}</option>
            <option value="available">{{ t('Available riders', 'Livreurs disponibles') }}</option>
          </select>
        </label>
        <label>
          {{ t('Hubs', 'Relais') }}
          <select v-model="hubId" @change="selectHub">
            <option value="">{{ t('All hubs', 'Tous les relais') }}</option>
            <option v-for="hub in fleet.hubs.filter(item => !zoneId || item.zoneId === zoneId)" :key="hub.id" :value="hub.id">{{ hub.name }}</option>
          </select>
        </label>
        <label>
          {{ t('Zone', 'Zone') }}
          <select v-model="zoneId" @change="selectZone">
            <option value="">{{ t('All zones', 'Toutes les zones') }}</option>
            <option v-for="zone in fleet.zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
          </select>
        </label>
      </div>
      <div class="fleet-toolbar-meta">
        <div class="fleet-layer-options" role="group" :aria-label="t('Map layers', 'Calques de la carte')">
          <label><input v-model="layers.deliveries" type="checkbox" />{{ t('Delivery stops', 'Étapes de livraison') }}</label>
          <label><input v-model="layers.hubs" type="checkbox" />{{ t('Hubs', 'Relais') }}</label>
          <label><input v-model="layers.incidents" type="checkbox" />{{ t('Incidents', 'Incidents') }}</label>
        </div>
        <p class="fleet-readback">
          <span class="status-pill" :class="live && online && !failed ? 'positive' : 'neutral'">
            <span class="fleet-status-dot" aria-hidden="true"></span>
            {{ !online ? t('Offline', 'Hors ligne') : failed ? t('Showing last update', 'Dernière mise à jour affichée') : live ? t('Live updates', 'Mises à jour en direct') : t('Periodic updates', 'Mises à jour périodiques') }}
          </span>
          <span class="fleet-updated-at">{{ t('Updated', 'Actualisé') }} <time :datetime="fleet.updatedAt">{{ formatAdminDateTime(fleet.updatedAt) }}</time></span>
        </p>
      </div>
    </div>

    <div v-if="failed || (!fleet && (loading || !online))" class="fleet-update">
      <p v-if="!fleet && loading" role="status">{{ t('Loading fleet…', 'Chargement de la flotte…') }}</p>
      <p v-else-if="!fleet && !online" role="status">{{ t('Reconnect to load the fleet.', 'Reconnectez-vous pour charger la flotte.') }}</p>
      <template v-if="failed">
        <p class="error-text" role="status">{{ failed() }}</p>
        <button type="button" class="secondary" :disabled="loading || !online" @click="refreshQuietly">
          <AdminIcon name="refresh" :size="15" />{{ t('Retry', 'Réessayer') }}
        </button>
      </template>
    </div>

    <div v-if="fleet" class="fleet-layout">
      <section class="fleet-queue" :aria-label="t('Dispatch queue and riders', 'File d’affectation et livreurs')">
        <header class="fleet-section-title">
          <h2>{{ t('Dispatch & Riders', 'Affectation et livreurs') }}</h2>
        </header>
        <div class="fleet-queue-scroll">
          <section v-for="group in missionSections" :key="group.title">
            <h3 class="fleet-group-title">{{ group.title }} <span>{{ group.rows.length }}</span></h3>
            <p v-if="!group.rows.length" class="fleet-empty">{{ group.empty }}</p>
            <ul v-else class="fleet-list">
              <li v-for="mission in group.rows" :key="mission.id">
                <button type="button" class="fleet-row" :aria-pressed="activeSelection?.kind === 'mission' && activeSelection.id === mission.id"
                  @click="selected = { kind: 'mission', id: mission.id }">
                  <span><strong>{{ missionLabel(mission) }}</strong>
                    <small :title="missionSubtitle(mission)">{{ missionSubtitle(mission) }}</small>
                  </span>
                  <AdminIcon name="chevron_right" :size="15" />
                </button>
              </li>
            </ul>
          </section>
          <section>
            <h3 class="fleet-group-title">{{ t('Riders', 'Livreurs') }} <span>{{ visibleRiders.length }}</span></h3>
            <p v-if="!visibleRiders.length" class="fleet-empty">{{ t('No riders match these filters.', 'Aucun livreur ne correspond à ces filtres.') }}</p>
            <ul v-else class="fleet-list">
              <li v-for="rider in visibleRiders" :key="rider.id">
                <button type="button" class="fleet-row" :aria-pressed="activeSelection?.kind === 'rider' && activeSelection.id === rider.id"
                  @click="selected = { kind: 'rider', id: rider.id }">
                  <span><strong>{{ riderLabel(rider) }}</strong><small v-if="riderReference(rider)">{{ riderReference(rider) }}</small></span>
                  <span class="status-pill" :class="tone(rider.dispatchStatus)">{{ statusLabel(rider.dispatchStatus) }}</span>
                </button>
              </li>
            </ul>
          </section>
        </div>
      </section>

      <section class="fleet-map-panel" :aria-label="t('Fleet locations', 'Emplacements de la flotte')">
        <FleetMap :markers="markers" :selected-id="selectedMarker" @select="selectMarker" />
        <p class="fleet-map-note">
          <AdminIcon name="info" :size="15" />
          {{ t('The map shows recorded stops, hubs and incident reports. Live rider GPS is unavailable.',
            'La carte affiche les étapes, relais et incidents enregistrés. La position GPS des livreurs en direct est indisponible.') }}
        </p>
      </section>

      <aside class="fleet-details" :aria-label="t('Fleet selection details', 'Détails de la sélection')">
        <header class="fleet-section-title">
          <h2>{{ t('Dispatch & Reassignment', 'Affectation et réaffectation') }}</h2>
        </header>
        <div v-if="selectedMission" class="fleet-detail-body">
          <div class="fleet-detail-heading">
            <h3>{{ missionLabel(selectedMission) }}</h3>
            <span class="status-pill" :class="tone(selectedMission.status)">{{ missionStatus(selectedMission) }}</span>
          </div>
          <dl class="fleet-facts">
            <div>
              <dt>{{ t('Assigned rider', 'Livreur affecté') }}</dt>
              <dd>{{ assignedRider ? riderLabel(assignedRider) : selectedMission.courierId ? t('Name unavailable', 'Nom indisponible') : t('Unassigned', 'Non affectée') }}</dd>
            </div>
            <div v-if="selectedMission.pickupZoneId && zones.has(selectedMission.pickupZoneId)">
              <dt>{{ t('Pickup zone', 'Zone de collecte') }}</dt><dd>{{ zones.get(selectedMission.pickupZoneId) }}</dd>
            </div>
            <div v-if="hubForMission"><dt>{{ t('Relay hub', 'Point relais') }}</dt><dd>{{ hubForMission.name }}</dd></div>
            <div>
              <dt>{{ t('Last delivery update', 'Dernière mise à jour de la livraison') }}</dt>
              <dd><time :datetime="selectedMission.updatedAt">{{ formatAdminDateTime(selectedMission.updatedAt) }}</time></dd>
            </div>
            <div v-if="selectedMission.incident">
              <dt>{{ t('Incident location reported', 'Position signalée lors de l’incident') }}</dt>
              <dd><time :datetime="selectedMission.incident.reportedAt">{{ formatAdminDateTime(selectedMission.incident.reportedAt) }}</time></dd>
            </div>
          </dl>
          <p v-if="!selectedMission.pickup && !selectedMission.dropoff && !selectedMission.incident" class="subtle">
            {{ t('No map coordinates recorded for this delivery.', 'Aucune coordonnée enregistrée pour cette livraison.') }}
          </p>
          <p v-if="pendingDispatch(selectedMission)" class="fleet-availability">
            <AdminIcon name="riders" :size="16" />
            {{ t('Available riders', 'Livreurs disponibles') }} <strong>{{ availableRiderCount }}</strong>
          </p>
          <button type="button" class="fleet-primary" :disabled="!online" @click="emit('openDelivery', selectedMission.id)">
            {{ pendingDispatch(selectedMission) ? t('Open dispatch', 'Ouvrir l’affectation') : t('Open delivery', 'Ouvrir la livraison') }}
            <AdminIcon name="chevron_right" :size="16" />
          </button>
        </div>
        <div v-else-if="selectedRider" class="fleet-detail-body">
          <div class="fleet-detail-heading">
            <h3>{{ riderLabel(selectedRider) }}</h3>
            <span class="status-pill" :class="tone(selectedRider.dispatchStatus)">{{ statusLabel(selectedRider.dispatchStatus) }}</span>
          </div>
          <p v-if="riderReference(selectedRider)" class="subtle">{{ riderReference(selectedRider) }}</p>
          <ul v-if="riderDeliveries.length" class="fleet-list">
            <li v-for="mission in riderDeliveries" :key="mission.id">
              <button type="button" class="text-button" :disabled="!online" @click="emit('openDelivery', mission.id)">{{ missionLabel(mission) }}</button>
            </li>
          </ul>
          <p v-else class="subtle">{{ t('No current assignments.', 'Aucune mission en cours.') }}</p>
          <button type="button" class="fleet-primary" :disabled="!online" @click="emit('openRider', selectedRider.id)">
            {{ t('Rider details', 'Détails du livreur') }} <AdminIcon name="chevron_right" :size="16" />
          </button>
        </div>
        <div v-else-if="selectedHub" class="fleet-detail-body">
          <div class="fleet-detail-heading"><h3>{{ selectedHub.name }}</h3></div>
          <p v-if="hubReference(selectedHub)" class="subtle">{{ hubReference(selectedHub) }}</p>
          <p v-if="hubArea(selectedHub)">{{ hubArea(selectedHub) }}</p>
          <p v-if="!isFleetPoint(selectedHub)" class="subtle">{{ t('No map coordinates recorded for this hub.', 'Aucune coordonnée enregistrée pour ce point relais.') }}</p>
        </div>
        <p v-else class="fleet-detail-body subtle">{{ t('No fleet records match these filters.', 'Aucun dossier ne correspond à ces filtres.') }}</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.fleet-workspace { container-type: inline-size; }
.fleet-toolbar { display: flex; flex-wrap: wrap; align-items: end; gap: 8px 14px; margin-block-end: 12px; }
.fleet-filters { display: grid; flex: 1 1 490px; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px 8px; }
.fleet-filters label { min-width: 0; gap: 3px; color: var(--ink-soft); font-size: 11px; }
.fleet-filters select, .fleet-search input { font-weight: 500; }
.fleet-filters select { padding-inline-start: 10px; text-overflow: ellipsis; }
.fleet-search span { position: relative; }
.fleet-search svg { position: absolute; inset-inline-start: 9px; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
.fleet-search input { padding-inline-start: 30px; }
.fleet-toolbar-meta { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: 7px 14px; }
.fleet-layer-options { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 12px; }
.fleet-layer-options label { display: flex; align-items: center; gap: 5px; font-size: 12px; white-space: nowrap; }
.fleet-layer-options input { width: 15px; min-height: 15px; margin: 0; accent-color: var(--green); }
.fleet-update { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block: 0 12px; color: var(--muted); }
.fleet-update p { margin: 0; }
.fleet-readback { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 7px; margin: 0; color: var(--muted); font-size: 11px; }
.fleet-updated-at { font-variant-numeric: tabular-nums; }
.fleet-status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.fleet-layout {
  display: grid;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--dispatch-panel-radius, 8px);
  background: var(--surface);
  box-shadow: var(--dispatch-panel-shadow, 0 1px 2px #26261f0a);
}
.fleet-queue, .fleet-map-panel, .fleet-details { min-width: 0; }
.fleet-queue { display: flex; flex-direction: column; border-block-end: 1px solid var(--line); }
.fleet-map-panel { display: flex; flex-direction: column; border-block-end: 1px solid var(--line); }
.fleet-map-note { display: flex; align-items: flex-start; gap: 6px; margin: 0; padding: 8px 11px; border-block-start: 1px solid var(--line); background: var(--surface); font-size: 11px; color: var(--muted); }
.fleet-map-note svg { flex: none; }
.fleet-section-title { padding: 11px 13px; border-block-end: 1px solid var(--line); background: var(--dispatch-header-wash, var(--surface)); }
.fleet-section-title h2 { margin: 0; color: var(--ink); font-size: 13px; line-height: 1.4; }
.fleet-detail-heading h3 { margin: 0; color: var(--ink); font-size: 14px; overflow-wrap: anywhere; }
.fleet-queue-scroll { max-height: 270px; overflow: auto; }
.fleet-group-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 0;
  padding: 5px 13px;
  border-block-end: 1px solid var(--line);
  background: var(--dispatch-tint);
  color: var(--ink-soft);
  font-size: 12px;
}
.fleet-group-title span { font-variant-numeric: tabular-nums; color: var(--muted); }
.fleet-list { margin: 0; padding: 0; list-style: none; }
.fleet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 5px 13px;
  border: 0;
  border-block-end: 1px solid var(--line);
  border-radius: 0;
  background: var(--surface);
  color: var(--ink);
  text-align: start;
  line-height: 1.35;
}
.fleet-queue .fleet-row { border-radius: 0; }
.fleet-row > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.fleet-row strong { display: block; font-size: 12px; font-weight: 650; }
.fleet-row small { display: block; overflow: hidden; margin-block-start: 2px; color: var(--muted); font-size: 11px; font-weight: 450; white-space: nowrap; text-overflow: ellipsis; }
.fleet-row > svg { flex: none; color: var(--muted); }
.fleet-row .status-pill { font-size: 10.5px; }
.fleet-row:hover { background: var(--dispatch-row-hover); }
.fleet-row[aria-pressed='true'] { background: var(--dispatch-row-selected); box-shadow: inset 3px 0 var(--dispatch-row-marker); }
.fleet-row:focus-visible { outline-offset: -3px; }
.fleet-empty { margin: 0; padding: 9px 12px; color: var(--muted); font-size: 12px; }
.fleet-detail-body { display: grid; align-content: start; gap: 10px; min-width: 0; margin: 0; padding: 12px 13px 14px; }
.fleet-detail-body p { margin: 0; }
.fleet-detail-heading { display: flex; flex-wrap: wrap; gap: 5px 8px; align-items: center; }
.fleet-facts > div {
  display: block;
  padding: 6px 0;
  border-block-end: 1px solid var(--line);
}
.fleet-facts dt { color: var(--muted); }
.fleet-facts dd { margin-block-start: 2px; color: var(--ink-soft); overflow-wrap: anywhere; }
.fleet-availability { display: flex; align-items: center; gap: 7px; color: var(--ink-soft); }
.fleet-availability strong { margin-inline-start: auto; }
.fleet-primary { justify-self: start; }
@container (min-width: 680px) {
  .fleet-filters { grid-template-columns: minmax(155px, 1.45fr) minmax(115px, 1.15fr) repeat(2, minmax(88px, 1fr)); }
  .fleet-layout { grid-template-columns: minmax(205px, 1fr) minmax(0, 2fr); }
  .fleet-queue { border-inline-end: 1px solid var(--line); }
  .fleet-queue-scroll { max-height: 400px; }
  .fleet-details { grid-column: 1 / -1; }
}
@container (min-width: 950px) {
  .fleet-toolbar-meta { justify-content: space-between; min-height: 38px; }
  .fleet-readback { flex-direction: column; align-items: flex-start; margin-inline-start: auto; }
  .fleet-layout { grid-template-columns: minmax(230px, 1fr) minmax(0, 1.92fr) minmax(235px, 1fr); min-height: 428px; }
  .fleet-queue, .fleet-map-panel { border-block-end: 0; border-inline-end: 1px solid var(--line); }
  .fleet-details { grid-column: auto; }
}
</style>
