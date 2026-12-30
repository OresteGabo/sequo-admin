<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import DeliveryIncidentPhoto from './DeliveryIncidentPhoto.vue'
import FleetMap, { type FleetMapMarker } from './FleetMap.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import type { DeliveryIncidentPhotoEvidence } from './deliveryIncidentEvidence'
import {
  incidentReasons, readIncidentEvidence, readIncidentQueue, readIncidentResolutionLog, roadsideReasons,
  type IncidentQueue, type IncidentQueueRow, type IncidentResolution,
} from './incidentQueue'
import { matchFleetSearch } from './liveFleet'

const props = defineProps<{
  request: AdminControlRequest
  active: boolean
  online: boolean
  live: boolean
  requestIncidentPhoto: (missionId: string, photo: DeliveryIncidentPhotoEvidence) => Promise<Blob>
}>()
const emit = defineEmits<{ openDelivery: [missionId: string] }>()

type QueueStatus = 'OPEN' | 'RESOLVED' | 'TODAY' | ''
type QueueType = 'roadside' | 'transfer' | ''
type Tab = 'triage' | 'handover' | 'resolution'
type TabData = 'evidence' | 'history'

const queue = shallowRef<IncidentQueue>()
const loading = ref(false)
const failed = ref<(() => string)>()
const filters = reactive<{ search: string; type: QueueType; status: QueueStatus; zoneId: string }>({
  search: '', type: '', status: 'OPEN', zoneId: '',
})
const selectedId = ref('')
const tab = ref<Tab>('triage')
const tabFocus = ref<Tab>()
const tabBase = useId()
const headingId = useId()
const selectionHeadingId = useId()
const evidence = shallowRef<Awaited<ReturnType<typeof readIncidentEvidence>>>()
const history = shallowRef<Awaited<ReturnType<typeof readIncidentResolutionLog>>>()
const detailLoading = ref(false)
const detailFailed = ref<(() => string)>()
let requestVersion = 0
let detailVersion = 0
let detailId: string | undefined

const tabs = computed(() => [
  { id: 'triage', label: t('Triage & evidence', 'Triage et preuves') },
  { id: 'handover', label: t('Parcel handover', 'Remise du colis') },
  { id: 'resolution', label: t('Resolution log', 'Journal des résolutions') },
] as const)
const inactiveTabs = computed(() => tabs.value.filter(item => item.id !== tab.value))

function tabId(value: Tab) {
  return `${tabBase}-tab-${value}`
}

function panelId(value: Tab) {
  return `${tabBase}-panel-${value}`
}

function moveTabFocus(event: KeyboardEvent, index: number) {
  const count = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + count - 1) % count,
    ArrowRight: (index + 1) % count,
    Home: 0,
    End: count - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  const target = tabs.value[positions[event.key]!]
  if (!target) return
  event.preventDefault()
  document.getElementById(tabId(target.id))?.focus()
}

function resetTabFocus(event: FocusEvent) {
  const list = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) tabFocus.value = undefined
}

const holders = {
  MERCHANT: ['Merchant at pickup', 'Commerçant au point de collecte'],
  RIDER: ['Assigned rider', 'Livreur affecté'],
  SEQUO: ['SEQUO', 'SEQUO'],
  RELAY: ['Relay point', 'Point relais'],
} as const

function holderLabel(value?: string) {
  const labels = value && Object.hasOwn(holders, value) ? holders[value as keyof typeof holders] : undefined
  return labels ? t(labels[0], labels[1]) : t('Unconfirmed', 'Non confirmé')
}

function isRoadside(item: IncidentQueueRow) {
  return Boolean(item.reasonCode && Object.hasOwn(roadsideReasons, item.reasonCode))
}

function reasonLabel(item: IncidentQueueRow) {
  const labels = item.reasonCode && Object.hasOwn(incidentReasons, item.reasonCode) ? incidentReasons[item.reasonCode] : undefined
  return labels ? t(...labels) : item.status === 'RESOLVED'
    ? t('Recorded resolution', 'Résolution enregistrée')
    : t('Delivery problem reported', 'Problème de livraison signalé')
}

function itemState(item: IncidentQueueRow) {
  if (item.status === 'RESOLVED') return t('Resolved', 'Résolu')
  return item.missionStatus === 'CANCELLED' ? t('Custody recovery', 'Récupération du colis') : t('Open', 'Ouvert')
}

function itemTone(item: IncidentQueueRow) {
  if (item.status === 'RESOLVED') return 'positive'
  return isRoadside(item) || item.missionStatus === 'CANCELLED' ? 'negative' : 'warning'
}

function missionReference(item: IncidentQueueRow) {
  return referenceText(item, 'missionId', '')
}

function riderReference(item: IncidentQueueRow) {
  return referenceText(item, 'courierId', '')
}

function orderReference(item: IncidentQueueRow) {
  return referenceText(item, 'orderId', '')
}

function riderName(item: IncidentQueueRow) {
  return item.riderName?.trim() || riderReference(item)
}

const zones = computed(() => new Map(queue.value?.zones.map(zone => [zone.id, zone.name])))
const open = computed(() => queue.value?.incidents.filter(item => item.status === 'OPEN') ?? [])
const summary = computed(() => [
  { label: t('Roadside reports', 'Signalements routiers'), icon: 'warning', tone: 'roadside',
    count: open.value.filter(isRoadside).length, status: 'OPEN', type: 'roadside' },
  { label: t('Open incidents', 'Incidents ouverts'), icon: 'info', tone: 'open',
    count: open.value.length, status: 'OPEN', type: '' },
  { label: t('Transfer requested', 'Transfert demandé'), icon: 'local_shipping', tone: 'transfer',
    count: open.value.filter(item => item.requestParcelTransfer).length, status: 'OPEN', type: 'transfer' },
  { label: t('Recorded resolutions today', 'Résolutions enregistrées aujourd’hui'), icon: 'check', tone: 'resolved',
    count: queue.value?.resolvedToday ?? 0, status: 'TODAY', type: '' },
] as const)

function matchesStatus(item: IncidentQueueRow) {
  if (filters.status === 'TODAY') {
    // Lomé uses UTC year-round, matching the API's resolution-day boundary.
    const expected = queue.value?.updatedAt
    return Boolean(expected && item.resolution &&
      new Date(item.resolution.resolvedAt).toISOString().slice(0, 10) === new Date(expected).toISOString().slice(0, 10))
  }
  return !filters.status || filters.status === item.status
}

const visibleIncidents = computed(() => (queue.value?.incidents ?? []).filter(item =>
  matchesStatus(item) &&
  (!filters.type || (filters.type === 'roadside' ? isRoadside(item) : item.requestParcelTransfer)) &&
  (!filters.zoneId || item.pickupZoneId === filters.zoneId) &&
  matchFleetSearch(filters.search, [
    reasonLabel(item), item.riderName, riderReference(item), missionReference(item), orderReference(item),
    item.pickupZoneId && zones.value.get(item.pickupZoneId),
  ]),
))
const selected = computed(() => visibleIncidents.value.find(item => item.id === selectedId.value) ?? visibleIncidents.value[0])
const requestedDetail = computed<TabData | undefined>(() => {
  if (!selected.value) return undefined
  if (tab.value === 'resolution') return 'history'
  if (selected.value.status === 'OPEN') return 'evidence'
})
const markers = computed<FleetMapMarker[]>(() => {
  const location = evidence.value?.location
  return location ? [{
    id: 'incident',
    kind: 'incident',
    label: t('Reported location', 'Position signalée'),
    latitude: location.latitude,
    longitude: location.longitude,
  }] : []
})

function selectSummary(status: QueueStatus, type: QueueType) {
  Object.assign(filters, { status, type, search: '', zoneId: '' })
}

function selectIncident(item: IncidentQueueRow) {
  selectedId.value = item.id
}

function resolutionLabel(resolution: IncidentResolution) {
  return formatAdminCode(resolution.action, adminLanguage.value)
}

function when(value?: string | null) {
  return value ? formatAdminDateTime(value) : t('Time unavailable', 'Heure indisponible')
}

async function refreshQuietly() {
  if (!props.active || !props.online || loading.value) return
  const version = ++requestVersion
  loading.value = true
  try {
    const next = await readIncidentQueue(props.request)
    if (version === requestVersion) {
      queue.value = next
      failed.value = undefined
      if (filters.zoneId && !zones.value.has(filters.zoneId)) filters.zoneId = ''
    }
  } catch (error) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(error, t('Could not load the incident queue.', 'Impossible de charger la file des incidents.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

async function loadSelection() {
  const item = selected.value
  const kind = requestedDetail.value
  const version = ++detailVersion
  if (detailId !== item?.id) {
    detailId = item?.id
    evidence.value = undefined
    history.value = undefined
  }
  detailFailed.value = undefined
  detailLoading.value = Boolean(item && kind && props.active && props.online)
  if (!item || !kind || !detailLoading.value) return
  try {
    if (kind === 'evidence') {
      const result = await readIncidentEvidence(props.request, item)
      if (version === detailVersion) evidence.value = result
    } else {
      const result = await readIncidentResolutionLog(props.request, item.missionId)
      if (version === detailVersion) history.value = result
    }
  } catch (error) {
    if (version === detailVersion) {
      detailFailed.value = () => displayAdminError(error, t('Could not load this incident detail.', 'Impossible de charger le détail de cet incident.'))
    }
  } finally {
    if (version === detailVersion) detailLoading.value = false
  }
}

watch(() => props.request, () => {
  requestVersion++
  loading.value = false
  queue.value = undefined
  failed.value = undefined
  selectedId.value = ''
  void refreshQuietly()
}, { immediate: true })
watch([() => props.active, () => props.online], () => {
  if (!queue.value) void refreshQuietly()
})
watch([() => selected.value?.id, () => queue.value?.updatedAt, requestedDetail, () => props.active, () => props.online], () => {
  void loadSelection()
})
onBeforeUnmount(() => { requestVersion++; detailVersion++ })
defineExpose({ loading, refreshQuietly })
</script>

<template>
  <div class="incident-queue">
    <div v-if="queue" class="incident-summary" role="group" :aria-label="t('Incident counts', 'Nombre d’incidents')">
      <button v-for="card in summary" :key="card.tone" type="button" class="secondary incident-summary-card"
        :data-tone="card.tone" :aria-pressed="!filters.search.trim() && !filters.zoneId && filters.status === card.status && filters.type === card.type"
        @click="selectSummary(card.status, card.type)">
        <span class="incident-summary-icon"><AdminIcon :name="card.icon" :size="21" /></span>
        <span>{{ card.label }}<strong>{{ card.count.toLocaleString(adminLanguage === 'fr' ? 'fr-FR' : 'en-GB') }}</strong></span>
      </button>
    </div>

    <div class="incident-toolbar">
      <div v-if="queue" class="incident-filters">
        <label class="incident-search">
          {{ t('Search', 'Recherche') }}
          <span>
            <AdminIcon name="search" :size="16" />
            <input v-model="filters.search" type="search" :placeholder="t('Rider, reference or zone', 'Livreur, référence ou zone')" />
          </span>
        </label>
        <label>
          {{ t('Type', 'Type') }}
          <select v-model="filters.type">
            <option value="">{{ t('All types', 'Tous les types') }}</option>
            <option value="roadside">{{ t('Roadside reports', 'Signalements routiers') }}</option>
            <option value="transfer">{{ t('Transfer requested', 'Transfert demandé') }}</option>
          </select>
        </label>
        <label>
          {{ t('Status', 'Statut') }}
          <select v-model="filters.status">
            <option value="">{{ t('All statuses', 'Tous les statuts') }}</option>
            <option value="OPEN">{{ t('Open', 'Ouvert') }}</option>
            <option value="RESOLVED">{{ t('Recent resolutions', 'Résolutions récentes') }}</option>
            <option value="TODAY">{{ t('Resolved today', 'Résolus aujourd’hui') }}</option>
          </select>
        </label>
        <label>
          {{ t('Pickup zone', 'Zone de collecte') }}
          <select v-model="filters.zoneId">
            <option value="">{{ t('All zones', 'Toutes les zones') }}</option>
            <option v-for="zone in queue.zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
          </select>
        </label>
      </div>
      <p v-if="queue" class="incident-updates">
        <span class="status-pill" :class="live && online && !failed ? 'positive' : 'neutral'">
          <span class="incident-status-dot" aria-hidden="true"></span>
          {{ !online ? t('Offline', 'Hors ligne') : failed ? t('Showing last update', 'Dernière mise à jour affichée') : live ? t('Live updates', 'Mises à jour en direct') : t('Periodic updates', 'Mises à jour périodiques') }}
        </span>
        <time :datetime="queue.updatedAt">{{ when(queue.updatedAt) }}</time>
      </p>
    </div>

    <div v-if="failed" class="incident-feedback">
      <p class="error-text" role="status">{{ failed() }}</p>
      <button class="secondary" type="button" :disabled="loading || !online" @click="refreshQuietly">
        <AdminIcon name="refresh" :size="16" />{{ t('Retry', 'Réessayer') }}
      </button>
    </div>
    <p v-else-if="!queue" role="status">
      {{ !online ? t('Reconnect to load the incident queue.', 'Reconnectez-vous pour charger la file des incidents.') : t('Loading incidents…', 'Chargement des incidents…') }}
    </p>

    <div v-if="queue" class="incident-layout">
      <section class="panel incident-queue-list" :aria-labelledby="headingId">
        <header class="incident-heading">
          <h2 :id="headingId">
            {{ filters.status === 'OPEN' ? t('Open incidents', 'Incidents ouverts') : t('Incident queue', 'File des incidents') }}
            <span>({{ visibleIncidents.length }})</span>
          </h2>
        </header>
        <p v-if="!visibleIncidents.length" class="incident-list-empty" role="status">{{ t('No incidents match these filters.', 'Aucun incident ne correspond à ces filtres.') }}</p>
        <ul v-else class="incident-list">
          <li v-for="item in visibleIncidents" :key="item.id">
            <button type="button" class="incident-row" :data-tone="itemTone(item)" :aria-pressed="selected?.id === item.id" @click="selectIncident(item)">
              <span class="incident-row-title">
                <strong><AdminIcon :name="item.status === 'RESOLVED' ? 'check' : 'warning'" :size="16" />{{ reasonLabel(item) }}</strong>
                <span class="status-pill" :class="itemTone(item)">{{ itemState(item) }}</span>
              </span>
              <span v-if="riderName(item) || orderReference(item)" class="incident-row-context">
                {{ [riderName(item), orderReference(item)].filter(Boolean).join(' · ') }}
              </span>
              <span class="incident-row-context">
                <template v-if="item.pickupZoneId && zones.has(item.pickupZoneId)">{{ zones.get(item.pickupZoneId) }} · </template>
                <time :datetime="item.resolution?.resolvedAt ?? item.reportedAt ?? undefined">{{ when(item.resolution?.resolvedAt ?? item.reportedAt) }}</time>
              </span>
              <span v-if="item.status === 'OPEN' && (item.hasLocation || item.photoAttached || item.requestParcelTransfer)" class="incident-row-signals">
                <span v-if="item.hasLocation"><AdminIcon name="location_on" :size="13" />{{ t('GPS', 'GPS') }}</span>
                <span v-if="item.photoAttached"><AdminIcon name="image" :size="13" />{{ t('Photo', 'Photo') }}</span>
                <span v-if="item.requestParcelTransfer"><AdminIcon name="local_shipping" :size="13" />{{ t('Transfer requested', 'Transfert demandé') }}</span>
              </span>
            </button>
          </li>
        </ul>
        <p v-if="filters.status === '' || filters.status === 'RESOLVED'" class="incident-history-range">
          {{ t('Up to 100 recorded resolutions since', 'Jusqu’à 100 résolutions enregistrées depuis le') }}
          <time :datetime="queue.historyStartsAt">{{ new Date(queue.historyStartsAt).toLocaleDateString(adminLanguage === 'fr' ? 'fr-FR' : 'en-GB', { timeZone: 'UTC' }) }}</time>
        </p>
      </section>

      <aside v-if="selected" class="panel incident-detail" :aria-labelledby="selectionHeadingId">
        <header class="incident-heading incident-selected-heading" :data-tone="itemTone(selected)">
          <div class="incident-identity">
            <span class="incident-avatar"><AdminIcon :name="selected.status === 'RESOLVED' ? 'check' : 'warning'" :size="21" /></span>
            <div>
              <h2 :id="selectionHeadingId">{{ reasonLabel(selected) }}</h2>
              <p>
                <template v-if="riderName(selected)">{{ riderName(selected) }}</template>
                <template v-if="riderName(selected) && missionReference(selected)"> · </template>
                <CopyableReference v-if="missionReference(selected)" plain :reference="missionReference(selected)"
                  :label="t('Copy delivery reference', 'Copier la référence de livraison')" />
              </p>
            </div>
          </div>
          <div class="incident-selected-state">
            <span class="status-pill" :class="itemTone(selected)">{{ itemState(selected) }}</span>
            <small>{{ selected.resolution ? t('Resolved', 'Résolu') : t('Reported', 'Signalé') }} ·
              <time :datetime="selected.resolution?.resolvedAt ?? selected.reportedAt ?? undefined">{{ when(selected.resolution?.resolvedAt ?? selected.reportedAt) }}</time>
            </small>
          </div>
        </header>

        <div class="incident-tabs" role="tablist" :aria-label="t('Incident details', 'Détails de l’incident')" @focusout="resetTabFocus">
          <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" class="incident-tab" type="button"
            role="tab" :aria-controls="panelId(item.id)" :aria-selected="tab === item.id" :tabindex="(tabFocus ?? tab) === item.id ? 0 : -1"
            @focus="tabFocus = item.id" @keydown="moveTabFocus($event, index)" @click="tab = item.id">{{ item.label }}</button>
        </div>
        <div v-for="item in inactiveTabs" :id="panelId(item.id)" :key="item.id" role="tabpanel" :aria-labelledby="tabId(item.id)" hidden />
        <section :id="panelId(tab)" class="incident-tab-panel" role="tabpanel" :aria-labelledby="tabId(tab)" tabindex="0">
          <div v-if="detailFailed" class="incident-feedback">
            <p class="error-text" role="status">{{ detailFailed() }}</p>
            <button class="secondary" type="button" :disabled="detailLoading || !online" @click="loadSelection">
              {{ t('Retry', 'Réessayer') }}
            </button>
          </div>
          <p v-else-if="detailLoading && (tab === 'resolution' ? !history : !evidence)" class="subtle" role="status">
            {{ t('Loading incident details…', 'Chargement des détails…') }}
          </p>
          <div v-if="tab === 'triage'" class="incident-evidence">
            <section>
              <h3>{{ t('Incident details', 'Détails de l’incident') }}</h3>
              <dl class="incident-facts">
                <div><dt>{{ t('Order', 'Commande') }}</dt><dd>{{ orderReference(selected) || t('Reference unavailable', 'Référence indisponible') }}</dd></div>
                <div v-if="selected.pickupZoneId && zones.has(selected.pickupZoneId)">
                  <dt>{{ t('Pickup zone', 'Zone de collecte') }}</dt><dd>{{ zones.get(selected.pickupZoneId) }}</dd>
                </div>
                <div v-if="evidence">
                  <dt>{{ t('Parcel holder', 'Détenteur du colis') }}</dt><dd>{{ holderLabel(evidence.holder) }}</dd>
                </div>
                <div v-if="selected.resolution">
                  <dt>{{ t('Recorded action', 'Action enregistrée') }}</dt><dd>{{ resolutionLabel(selected.resolution) }}</dd>
                </div>
              </dl>
              <div v-if="evidence?.note || selected.resolution?.reason" class="incident-note">
                <h3>{{ selected.resolution ? t('Resolution reason', 'Motif de la résolution') : t('Report notes', 'Notes du signalement') }}</h3>
                <p>{{ selected.resolution?.reason || evidence?.note }}</p>
              </div>
            </section>
            <section v-if="selected.status === 'OPEN' && (selected.hasLocation || selected.photoAttached || evidence?.location || evidence?.photo)"
              class="incident-proof">
              <h3>{{ t('Location & photo', 'Position et photo') }}</h3>
              <div class="incident-proof-assets">
                <div v-if="evidence?.location" class="incident-location">
                  <FleetMap :key="selected.id" :markers="markers" selected-id="incident" />
                  <div class="incident-coordinates">
                    <CopyableReference plain :reference="evidence.location.coordinates"
                      :label="t('Copy incident coordinates', 'Copier les coordonnées de l’incident')" />
                    <small v-if="evidence.location.accuracyMeters">{{ t('Accuracy', 'Précision') }} ±{{ evidence.location.accuracyMeters }} m</small>
                  </div>
                </div>
                <p v-else-if="selected.hasLocation && !detailLoading && !detailFailed" class="subtle">
                  {{ t('Reported location unavailable.', 'Position signalée indisponible.') }}
                </p>
                <DeliveryIncidentPhoto v-if="evidence?.photo && online" :mission-id="selected.missionId" :photo="evidence.photo"
                  :request-photo="requestIncidentPhoto" />
                <p v-else-if="selected.photoAttached && !detailLoading && !detailFailed" class="subtle">
                  {{ online ? t('Photo preview unavailable.', 'Aperçu de la photo indisponible.') : t('Reconnect to view the incident photo.', 'Reconnectez-vous pour afficher la photo.') }}
                </p>
              </div>
            </section>
          </div>
          <div v-else-if="tab === 'handover'" class="incident-handover">
            <template v-if="selected.status === 'OPEN'">
              <h3>{{ t('Current parcel custody', 'Garde actuelle du colis') }}</h3>
              <dl class="incident-facts">
                <div><dt>{{ t('Parcel holder', 'Détenteur du colis') }}</dt><dd>{{ holderLabel(evidence?.holder) }}</dd></div>
                <div>
                  <dt>{{ t('Parcel transfer', 'Transfert du colis') }}</dt>
                  <dd>{{ selected.requestParcelTransfer ? t('Transfer requested by the rider', 'Transfert demandé par le livreur') : t('No request recorded', 'Aucune demande enregistrée') }}</dd>
                </div>
              </dl>
              <p v-if="evidence?.canResolveBeforePickup" class="incident-guidance">{{ t('Review the recorded pickup and available resolution options in the delivery workflow.', 'Vérifiez la collecte enregistrée et les options de résolution dans le suivi de la livraison.') }}</p>
              <p v-else-if="evidence?.holder === 'RIDER'" class="incident-guidance">{{ t('The parcel remains in the rider’s custody until a handover is confirmed.', 'Le colis reste sous la garde du livreur jusqu’à confirmation de la remise.') }}</p>
            </template>
            <p v-else class="subtle">{{ t('This resolution is recorded in the delivery log.', 'Cette résolution figure dans le journal de la livraison.') }}</p>
          </div>
          <div v-else class="incident-log">
            <ul v-if="history?.length" class="incident-log-list">
              <li v-for="entry in history" :key="entry.id">
                <strong>{{ resolutionLabel(entry) }}</strong>
                <time :datetime="entry.resolvedAt">{{ when(entry.resolvedAt) }}</time>
                <p>{{ entry.reason }}</p>
                <small v-if="referenceText(entry, 'actorUserId', '')">{{ t('Recorded by', 'Enregistré par') }} {{ referenceText(entry, 'actorUserId', '') }}</small>
              </li>
            </ul>
            <p v-else-if="history && !detailLoading" class="subtle">{{ t('No recorded resolutions for this delivery.', 'Aucune résolution enregistrée pour cette livraison.') }}</p>
            <p v-else-if="!online" class="subtle">{{ t('Reconnect to load the resolution log.', 'Reconnectez-vous pour charger le journal des résolutions.') }}</p>
          </div>
        </section>

        <footer class="incident-actions">
          <button type="button" :class="{ secondary: selected.status === 'RESOLVED' }" :disabled="!online" @click="emit('openDelivery', selected.missionId)">
            <AdminIcon name="local_shipping" :size="16" />
            {{ selected.status === 'OPEN' ? t('Open delivery response', 'Ouvrir les actions de livraison') : t('Open delivery details', 'Ouvrir le détail de la livraison') }}
            <AdminIcon name="chevron_right" :size="16" />
          </button>
        </footer>
      </aside>

      <section v-else class="panel incident-placeholder">
        <AdminIcon name="warning" :size="25" />
        <p>{{ t('Select an incident to review its evidence and recorded actions.', 'Sélectionnez un incident pour consulter ses preuves et les actions enregistrées.') }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.incident-queue {
  --incident-danger-line: color-mix(in srgb, var(--red) 40%, var(--line));
  container-type: inline-size;
}
.incident-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-block-end: 12px; }
.incident-summary .incident-summary-card {
  justify-content: flex-start;
  align-items: center;
  min-height: 66px;
  padding: 9px 11px;
  border-color: var(--line);
  border-radius: var(--dispatch-panel-radius, 8px);
  box-shadow: var(--dispatch-panel-shadow, 0 1px 2px #26261f0a);
  font-size: 12px;
  font-weight: 560;
  line-height: 1.3;
  text-align: start;
}
.incident-summary .incident-summary-card[data-tone='roadside'] {
  background: color-mix(in srgb, var(--red-soft) 64%, var(--surface));
  border-color: var(--incident-danger-line);
}
.incident-summary .incident-summary-card:hover { border-color: var(--line-strong); }
.incident-summary .incident-summary-card[aria-pressed='true'] { background: var(--dispatch-attention); border-color: var(--dispatch-row-marker); }
.incident-summary .incident-summary-card[data-tone='roadside'][aria-pressed='true'] {
  background: var(--red-soft);
  border-color: var(--red);
}
.incident-summary-icon, .incident-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 36px;
  height: 36px;
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--ink-soft);
}
.incident-summary-card[data-tone='roadside'] .incident-summary-icon { background: var(--red-soft); color: var(--red); }
.incident-summary-card[data-tone='open'] .incident-summary-icon { background: var(--amber-soft); color: var(--amber); }
.incident-summary-card[data-tone='resolved'] .incident-summary-icon { background: var(--mint); color: var(--dispatch-positive); }
.incident-summary-card strong { display: block; margin-block-start: 2px; color: var(--ink); font-size: 22px; line-height: 1.05; font-variant-numeric: tabular-nums; }
.incident-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 12px; margin-block-end: 12px; }
.incident-filters { flex: 1 1 520px; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
.incident-filters label { flex: 1 1 116px; min-width: 0; gap: 3px; font-size: 12px; font-weight: 560; }
.incident-filters .incident-search { flex: 2 1 185px; }
.incident-filters :is(input, select) { min-height: 35px; padding-block: 5px; font-weight: 500; }
.incident-filters select { text-overflow: ellipsis; }
.incident-search span { position: relative; }
.incident-search svg { position: absolute; inset-inline-start: 9px; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
.incident-search input { padding-inline-start: 30px; }
.incident-updates { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-height: 35px; margin: 0; color: var(--muted); font-size: 11px; }
.incident-status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.incident-feedback { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block-end: 8px; }
.incident-feedback p { margin: 0; }
.incident-layout { display: grid; align-items: start; gap: 14px; }
.incident-layout .panel {
  min-width: 0;
  padding: 0;
  border-radius: var(--dispatch-panel-radius, 8px);
  box-shadow: var(--dispatch-panel-shadow, 0 1px 2px #26261f0a);
}
.incident-heading { padding: 12px; border-block-end: 1px solid var(--line); }
.incident-heading h2 { margin: 0; font-size: 14px; font-weight: 650; color: var(--ink); }
.incident-list { display: grid; gap: 8px; max-height: 480px; overflow: auto; margin: 0; padding: 11px; list-style: none; }
.incident-list-empty, .incident-history-range { padding: 10px 12px; margin: 0; color: var(--muted); }
.incident-history-range { font-size: 11px; }
.incident-list .incident-row {
  display: grid;
  justify-content: stretch;
  gap: 3px;
  width: 100%;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  text-align: start;
  overflow-wrap: anywhere;
}
.incident-list .incident-row:hover { background: var(--dispatch-row-hover); }
.incident-list .incident-row[aria-pressed='true'] { background: var(--dispatch-attention); border-color: var(--dispatch-row-marker); }
.incident-list .incident-row[data-tone='negative'][aria-pressed='true'] { background: var(--red-soft); border-color: var(--incident-danger-line); }
.incident-list .incident-row:focus-visible { outline-offset: -3px; }
.incident-row-title { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.incident-row-title strong, .incident-row-signals, .incident-row-signals > span { display: flex; align-items: center; gap: 5px; }
.incident-row-title strong { font-size: 13px; font-weight: 650; }
.incident-row-title strong svg { flex: none; }
.incident-row[data-tone='negative'] .incident-row-title strong svg { color: var(--red); }
.incident-row[data-tone='warning'] .incident-row-title strong svg { color: var(--amber); }
.incident-row[data-tone='positive'] .incident-row-title strong svg { color: var(--dispatch-positive); }
.incident-row-context, .incident-row-signals { color: var(--muted); font-size: 11px; font-weight: 450; }
.incident-row-signals { flex-wrap: wrap; gap: 4px 9px; }
.incident-selected-heading, .incident-identity { display: flex; align-items: center; gap: 9px; }
.incident-selected-heading { justify-content: space-between; flex-wrap: wrap; }
.incident-identity { min-width: 0; overflow-wrap: anywhere; }
.incident-avatar { background: var(--dispatch-attention); color: var(--green-ink); }
.incident-selected-heading[data-tone='negative'] .incident-avatar { background: var(--red-soft); color: var(--red); }
.incident-selected-heading[data-tone='positive'] .incident-avatar { background: var(--mint); color: var(--dispatch-positive); }
.incident-selected-heading p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
.incident-selected-state { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; }
.incident-selected-state small { color: var(--muted); }
.incident-tabs { display: flex; max-width: 100%; overflow-x: auto; padding-inline: 12px; gap: 8px; border-block-end: 1px solid var(--line); }
.incident-tabs .incident-tab {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 6px 3px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.incident-tabs .incident-tab:hover { background: var(--dispatch-tint); color: var(--ink); }
.incident-tabs .incident-tab[aria-selected='true'] { border-block-end-color: var(--dispatch-row-marker); color: var(--ink); font-weight: 700; }
.incident-tabs .incident-tab:focus-visible { outline-offset: -3px; }
.incident-tab-panel { min-height: 130px; padding: 12px; }
.incident-tab-panel:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.incident-evidence { display: grid; gap: 14px; }
.incident-evidence h3, .incident-handover h3 { margin: 0 0 6px; color: var(--ink); font-size: 13px; }
.incident-proof { min-width: 0; }
.incident-proof-assets { display: grid; gap: 8px; align-items: start; }
.incident-proof-assets > * { min-width: 0; }
.incident-proof-assets > p { margin: 0; }
.incident-location { border: 1px solid var(--line); border-radius: 6px; background: var(--surface-soft); }
.incident-location :deep(.fleet-map) { min-block-size: 148px; border-radius: 5px 5px 0 0; }
.incident-location :deep(.fleet-map-marker-label) { display: none; }
.incident-coordinates {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 7px;
  padding: 3px 7px;
  border-block-start: 1px solid var(--line);
  color: var(--muted);
  font-size: 11px;
}
.incident-proof-assets :deep(.incident-photo) { margin-block-start: 0; }
.incident-proof-assets :deep(.incident-photo button[aria-expanded='false']) {
  width: 100%;
  min-height: 42px;
  padding: 6px 8px;
  border-color: var(--line);
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface-soft) 55%, var(--surface));
  font-size: 12px;
}
.incident-proof-assets :deep(.incident-photo button[aria-expanded='false']:hover) { background: var(--dispatch-tint); }
.incident-facts > div { display: grid; grid-template-columns: minmax(78px, .7fr) minmax(0, 1fr); gap: 8px; padding: 5px 0; border-color: var(--line); }
.incident-facts dt { color: var(--muted); }
.incident-facts dd { margin: 0; color: var(--ink); text-align: start; overflow-wrap: anywhere; }
.incident-note { margin-block-start: 10px; padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface-soft); }
.incident-note p, .incident-log-list p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.incident-guidance { color: var(--muted); }
.incident-log-list { display: grid; gap: 8px; list-style: none; margin: 0; padding: 0; }
.incident-log-list li { display: grid; gap: 4px; padding: 8px; border: 1px solid var(--line); border-radius: 4px; }
.incident-log-list :is(time, small) { color: var(--muted); font-size: 12px; }
.incident-actions { display: flex; justify-content: flex-end; padding: 9px 12px; border-block-start: 1px solid var(--line); }
.incident-actions button { min-height: 36px; padding-block: 6px; }
.incident-placeholder { display: grid; place-items: center; align-content: center; min-height: 160px; color: var(--muted); text-align: center; }
@container (min-width: 660px) {
  .incident-summary { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@container (min-width: 790px) {
  .incident-layout { grid-template-columns: minmax(270px, 34%) minmax(0, 1fr); }
}
@container (min-width: 940px) {
  .incident-evidence:has(.incident-proof) { grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); }
  .incident-proof-assets { grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); align-items: stretch; }
  .incident-proof-assets:has(.incident-photo button[aria-expanded='true']) { grid-template-columns: minmax(0, 1fr); }
  .incident-location :deep(.fleet-map) { min-block-size: 112px; }
  .incident-location :deep(.fleet-map-controls) { inset: 5px 5px auto auto; gap: 3px; }
  .incident-location :deep(.fleet-map-controls button) { width: 26px; height: 26px; min-height: 26px; }
  .incident-proof-assets :deep(.incident-photo button[aria-expanded='false']) { min-height: 112px; flex-direction: column; gap: 6px; }
}
</style>
