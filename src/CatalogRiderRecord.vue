<script setup lang="ts">
import { computed, ref } from 'vue'
import AdminProductMediaPanel from './AdminProductMediaPanel.vue'
import CatalogOptionsEditor from './CatalogOptionsEditor.vue'
import OperationsControlPanel from './OperationsControlPanel.vue'
import RiderPayHistory from './RiderPayHistory.vue'
import { t } from './adminLocale'
import { isOwner } from './adminPermissions'
import type { AdminControlRequest } from './adminControls'
import type { RiderRosterPane } from './riderRoster'

const props = defineProps<{
  category: 'catalog' | 'riders'
  recordId: string
  linkedUserId?: string
  merchantName?: string
  actorId: string
  roles: readonly string[]
  request: AdminControlRequest
  refreshKey: number
  initialPane?: 'options' | RiderRosterPane
}>()
const emit = defineEmits<{ changed: []; openMission: [missionId: string]; openAccount: [userId: string] }>()
const pane = ref<string>(props.initialPane ?? 'details')
const controls = ref<InstanceType<typeof OperationsControlPanel>>()
const media = ref<InstanceType<typeof AdminProductMediaPanel>>()
const options = ref<InstanceType<typeof CatalogOptionsEditor>>()
const working = computed(() => Boolean(controls.value?.working || media.value?.working || options.value?.working))
const isProduct = computed(() => props.category === 'catalog')
const panes = computed(() => isProduct.value ? [
  { id: 'details', label: t('Product details', 'Détails du produit') },
  { id: 'photos', label: t('Photos and publication', 'Photos et publication') },
  { id: 'options', label: t('Product options', 'Options du produit') },
] : [
  { id: 'details', label: t('Rider details', 'Détails du livreur') },
  { id: 'availability', label: t('Availability', 'Disponibilité') },
  { id: 'deliveries', label: t('Delivery history', 'Historique des livraisons') },
  { id: 'pay', label: t('Recorded pay', 'Rémunération enregistrée') },
  ...(isOwner(props.roles) ? [{ id: 'profile', label: t('Edit profile', 'Modifier le profil') }] : []),
  ...(props.linkedUserId ? [{ id: 'enrollment', label: t('Enrollment history', 'Historique d’inscription') }] : []),
])
const controlId = computed(() => {
  if (isProduct.value) return 'catalog-products'
  if (pane.value === 'availability') return 'courier-availability'
  if (pane.value === 'deliveries') return 'rider-delivery-history'
  if (pane.value === 'pay') return 'courier-pay-overview'
  if (pane.value === 'profile') return 'owner-couriers'
  if (pane.value === 'enrollment') return 'courier-enrollment'
  return 'courier-detail'
})
const recordValues = computed(() => {
  if (isProduct.value) return { productId: props.recordId }
  if (pane.value === 'enrollment') return { userId: props.linkedUserId }
  return { courierId: props.recordId }
})

function openHistoryMission(row: Record<string, unknown>) {
  if (typeof row.id === 'string' && row.id) emit('openMission', row.id)
}

defineExpose({ working })
</script>

<template>
  <p v-if="isProduct && merchantName" class="subtle">
    {{ t('Shop', 'Boutique') }} · <strong>{{ merchantName }}</strong>
  </p>
  <nav class="record-pane-nav" :aria-label="t('Selected record tools', 'Outils du dossier sélectionné')">
    <button v-for="item in panes" :key="item.id" class="secondary" type="button"
      :aria-current="pane === item.id ? 'page' : undefined"
      :disabled="working && pane !== item.id" @click="pane = item.id">
      {{ item.label }}
    </button>
    <button v-if="!isProduct && pane === 'details' && linkedUserId" class="text-button" type="button" :disabled="working"
      @click="emit('openAccount', linkedUserId)">
      {{ t('View linked account', 'Voir le compte associé') }}
    </button>
  </nav>
  <AdminProductMediaPanel v-if="isProduct && pane === 'photos'" ref="media"
    :request="request" :actor-id="actorId" :product-id="recordId" @changed="emit('changed')" />
  <CatalogOptionsEditor v-else-if="isProduct && pane === 'options'" ref="options"
    :request="request" :actor-id="actorId" :product-id="recordId" @changed="emit('changed')" />
  <template v-else>
    <OperationsControlPanel ref="controls" :key="controlId" :category="category" :actor-id="actorId"
      :roles="roles" :request="request" :refresh-key="refreshKey" :control-ids="[controlId]"
      :initial-control="controlId" :record-id="isProduct ? recordId : undefined"
      :initial-values="isProduct ? { includeArchived: true } : undefined" :record-values="recordValues"
      :action-ids="isProduct ? ['edit', 'archive'] : undefined" :open-records="pane === 'deliveries'"
      tool-layer @changed="emit('changed')" @record-opened="openHistoryMission" />
    <RiderPayHistory v-if="pane === 'pay'" :courier-id="recordId" :request="request" />
  </template>
</template>

<style scoped>
.record-pane-nav { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: 1rem; }
.record-pane-nav [aria-current] { border-color: var(--accent, #8b6225); background: var(--surface-dim, #efede5); }
</style>
