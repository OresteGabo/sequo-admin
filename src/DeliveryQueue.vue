<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { readAdminControl, type AdminControlRequest } from './adminControls'
import { referenceSearchQuery, referenceText } from './adminReferences'
import { formatAdminDateTime, t } from './adminLocale'

const props = defineProps<{ request: AdminControlRequest; refreshKey?: number }>()
const emit = defineEmits<{ openDelivery: [missionId: string] }>()

type DeliveryRow = Record<string, unknown> & { id: string }

const deliveries = ref<DeliveryRow[]>([])
const loaded = ref(false)
const loading = ref<'background' | 'foreground' | null>(null)
const foregroundLoading = computed(() => loading.value === 'foreground')
const failed = ref<(() => string) | null>(null)
const search = ref('')
const status = ref('')
let requestVersion = 0

const statusLabels: Readonly<Record<string, readonly [string, string]>> = {
  CREATED: ['New delivery', 'Nouvelle livraison'],
  OFFERED_TO_COURIER: ['Offered to rider', 'Proposée au livreur'],
  ACCEPTED_BY_COURIER: ['Accepted by rider', 'Acceptée par le livreur'],
  PICKED_UP_FROM_SELLER: ['Picked up from merchant', 'Récupérée chez le commerçant'],
  DEPOSITED_AT_RELAY: ['Deposited at relay', 'Déposée au point relais'],
  HANDED_TO_SEQUO: ['Handed to SEQUO', 'Remise à SEQUO'],
  DELIVERED_TO_CUSTOMER: ['Delivered', 'Livrée'],
  RELEASED_BY_RELAY: ['Released by relay', 'Remise par le point relais'],
  PROBLEM_REPORTED: ['Problem reported', 'Incident signalé'],
  CANCELLED: ['Cancelled', 'Annulée'],
}

function statusLabel(value: unknown): string {
  if (typeof value !== 'string' || !value) return t('Status unavailable', 'Statut indisponible')
  const labels = Object.hasOwn(statusLabels, value) ? statusLabels[value] : undefined
  return labels ? t(...labels) : t('Status unavailable', 'Statut indisponible')
}

function deliveryReference(row: DeliveryRow): string {
  return referenceText(row, 'id', t('Reference unavailable', 'Référence indisponible'))
}

function orderReference(row: DeliveryRow): string {
  return referenceText(row, 'orderId', t('Reference unavailable', 'Référence indisponible'))
}

function riderReference(row: DeliveryRow): string {
  if (row.courierId === null) return t('Unassigned', 'Non affectée')
  const reference = referenceText(row, 'courierId', t('Reference unavailable', 'Référence indisponible'))
  return reference === '—' ? t('Unknown', 'Inconnu') : reference
}

function updatedLabel(value: unknown): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? formatAdminDateTime(value)
    : '—'
}

const statuses = computed(() => {
  const values = new Set(deliveries.value.flatMap(row =>
    typeof row.status === 'string' && row.status ? [row.status] : [],
  ))
  if (status.value) values.add(status.value)
  return [...values].sort((a, b) => statusLabel(a).localeCompare(statusLabel(b)))
})

const visibleDeliveries = computed(() => {
  const query = referenceSearchQuery(search.value)
  return deliveries.value.filter((row) =>
    (!status.value || row.status === status.value) &&
    (!query || [deliveryReference(row), orderReference(row), riderReference(row), statusLabel(row.status)]
      .some(value => value.toLowerCase().includes(query))),
  )
})

function hasDeliveryId(row: Record<string, unknown>): row is DeliveryRow {
  return typeof row.id === 'string' && Boolean(row.id.trim())
}

async function load(background = false) {
  const version = ++requestVersion
  loading.value = background ? 'background' : 'foreground'
  try {
    const result = await readAdminControl('delivery-overview', { limit: 100 }, props.request)
    if (!result.rows.every(hasDeliveryId)) throw new Error('Delivery identities are unavailable.')
    if (version === requestVersion) {
      deliveries.value = result.rows
      failed.value = null
      loaded.value = true
    }
  } catch (failure) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(failure, t('Could not load deliveries.', 'Impossible de charger les livraisons.'))
    }
  } finally {
    if (version === requestVersion) loading.value = null
  }
}

watch(() => props.request, () => {
  deliveries.value = []
  failed.value = null
  loaded.value = false
  void load()
}, { immediate: true })
function refreshQuietly() {
  if (!loading.value) return load(true)
}
watch(() => props.refreshKey, () => { void refreshQuietly() })
function refresh() {
  if (!loading.value) void load()
}
onBeforeUnmount(() => { requestVersion++ })
defineExpose({ refreshQuietly })
</script>

<template>
  <section class="panel delivery-queue">
    <header class="panel-heading">
      <div>
        <h2>{{ t('Recent deliveries', 'Livraisons récentes') }}</h2>
        <p>{{ t('Up to 100 deliveries, newest updates first.', 'Jusqu’à 100 livraisons, des plus récemment mises à jour aux plus anciennes.') }}</p>
      </div>
      <button class="secondary" type="button" :disabled="foregroundLoading" @click="refresh">
        <AdminIcon name="refresh" :size="16" />
        {{ foregroundLoading ? t('Refreshing…', 'Actualisation…') : failed && !loaded ? t('Retry', 'Réessayer') : t('Refresh deliveries', 'Actualiser les livraisons') }}
      </button>
    </header>

    <div v-if="loaded" class="delivery-queue-filters">
      <input v-model="search" type="search" :aria-label="t('Search recent deliveries', 'Rechercher dans les livraisons récentes')"
        :placeholder="t('Search recent deliveries', 'Rechercher dans les livraisons récentes')" />
      <select v-model="status" :aria-label="t('Delivery status', 'Statut de la livraison')">
        <option value="">{{ t('All statuses', 'Tous les statuts') }}</option>
        <option v-for="value in statuses" :key="value" :value="value">{{ statusLabel(value) }}</option>
      </select>
    </div>

    <p v-if="loading && !loaded" role="status">{{ t('Loading deliveries…', 'Chargement des livraisons…') }}</p>
    <p v-else-if="failed && !loaded" class="error-text" role="alert">{{ failed() }}</p>
    <p v-else-if="loaded && !deliveries.length" role="status">{{ t('No recent deliveries.', 'Aucune livraison récente.') }}</p>
    <p v-else-if="loaded && !visibleDeliveries.length" role="status">{{ t('No deliveries match your filters.', 'Aucune livraison ne correspond à vos filtres.') }}</p>

    <div v-if="visibleDeliveries.length" class="resource-table-wrap">
      <table class="resource-table" :aria-label="t('Recent deliveries', 'Livraisons récentes')">
        <thead>
          <tr>
            <th scope="col">{{ t('Delivery reference', 'Référence de livraison') }}</th>
            <th scope="col">{{ t('Order reference', 'Référence de commande') }}</th>
            <th scope="col">{{ t('Rider', 'Livreur') }}</th>
            <th scope="col">{{ t('Status', 'Statut') }}</th>
            <th scope="col">{{ t('Last update', 'Dernière mise à jour') }}</th>
            <th scope="col"><span class="sr-only">{{ t('Open', 'Ouvrir') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in visibleDeliveries" :key="row.id">
            <th scope="row">{{ deliveryReference(row) }}</th>
            <td>{{ orderReference(row) }}</td>
            <td>{{ riderReference(row) }}</td>
            <td>{{ statusLabel(row.status) }}</td>
            <td>{{ updatedLabel(row.updatedAt) }}</td>
            <td>
              <button class="text-button delivery-queue-open" type="button" @click="emit('openDelivery', row.id)">
                {{ t('Open delivery', 'Ouvrir la livraison') }}
                <AdminIcon name="chevron_right" :size="15" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="failed && loaded" class="subtle" role="status">
      {{ t('Deliveries could not be refreshed. Showing the last loaded deliveries.', 'Impossible d’actualiser les livraisons. Les dernières livraisons chargées restent affichées.') }}
    </p>
  </section>
</template>

<style scoped>
.delivery-queue-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.delivery-queue-filters input {
  width: min(100%, 300px);
}
.delivery-queue-open {
  white-space: nowrap;
}
</style>
