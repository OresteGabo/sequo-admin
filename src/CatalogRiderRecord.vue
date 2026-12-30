<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import AdminPermissionNotice from './AdminPermissionNotice.vue'
import AdminProductMediaPanel from './AdminProductMediaPanel.vue'
import CatalogOptionsEditor from './CatalogOptionsEditor.vue'
import OperationsControlPanel from './OperationsControlPanel.vue'
import RiderPayHistory from './RiderPayHistory.vue'
import RiderPayoutAccountReview from './RiderPayoutAccountReview.vue'
import { t } from './adminLocale'
import { controlRefreshAreas } from './adminLiveCoverage'
import type { AdminOperationsArea } from './adminOperationsRealtime'
import { canManagePersonnel, isOwner } from './adminPermissions'
import type { AdminControlRequest } from './adminControls'
import type { RiderReviewAttachment } from './partnerOnboarding'
import type { RiderRosterPane } from './riderRoster'

const props = defineProps<{
  category: 'catalog' | 'riders'
  recordId: string
  linkedUserId?: string
  merchantName?: string
  actorId: string
  roles: readonly string[]
  request: AdminControlRequest
  downloadPayoutIdentityPhoto: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
  payoutAccountsAvailable?: boolean
  refreshKey?: number
  initialPane?: 'options' | RiderRosterPane
}>()
const emit = defineEmits<{ changed: []; openMission: [missionId: string]; openAccount: [userId: string] }>()
const requestedPane = ref<string>(props.initialPane ?? 'details')
const focusedTab = ref<string>()
const tabGroupId = useId()
const tabId = (id: string) => `${tabGroupId}-tab-${id}`
const panelId = (id: string) => `${tabGroupId}-panel-${id}`
const controls = ref<InstanceType<typeof OperationsControlPanel>>()
const media = ref<InstanceType<typeof AdminProductMediaPanel>>()
const options = ref<InstanceType<typeof CatalogOptionsEditor>>()
const payHistory = ref<InstanceType<typeof RiderPayHistory>>()
const payoutReview = ref<InstanceType<typeof RiderPayoutAccountReview>>()
const working = computed(() => Boolean(controls.value?.working || media.value?.working || options.value?.working || payoutReview.value?.working))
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
const pane = computed(() => panes.value.some(item => item.id === requestedPane.value) ? requestedPane.value : 'details')
const inactivePanes = computed(() => panes.value.filter(item => item.id !== pane.value))

function resetTabFocus(event: FocusEvent) {
  const tablist = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !tablist.contains(event.relatedTarget)) focusedTab.value = undefined
}

function moveTabFocus(event: KeyboardEvent, index: number) {
  if (working.value) return
  const last = panes.value.length - 1
  const positions: Record<string, number> = {
    ArrowLeft: index === 0 ? last : index - 1,
    ArrowRight: index === last ? 0 : index + 1,
    Home: 0,
    End: last,
  }
  if (!Object.hasOwn(positions, event.key)) return
  event.preventDefault()
  const next = panes.value[positions[event.key]!]
  if (next) document.getElementById(tabId(next.id))?.focus()
}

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

function shouldRefresh(areas: ReadonlySet<AdminOperationsArea>) {
  return controlRefreshAreas(controlId.value).some(area => areas.has(area))
}
function refreshVisible(areas: ReadonlySet<AdminOperationsArea>) {
  if (isProduct.value && pane.value === 'photos') return media.value?.refreshQuietly()
  if (isProduct.value && pane.value === 'options') return options.value?.refreshQuietly()
  if (!isProduct.value && pane.value === 'pay' && areas.has('PAYMENTS')) {
    void payHistory.value?.refreshQuietly()
    void payoutReview.value?.refreshQuietly()
  }
  return controls.value?.refreshQuietly([controlId.value])
}
defineExpose({ working, shouldRefresh, refreshVisible })
</script>

<template>
  <p v-if="isProduct && merchantName" class="subtle">
    {{ t('Shop', 'Boutique') }} · <strong>{{ merchantName }}</strong>
  </p>
  <div class="record-pane-nav">
    <div class="record-tablist" role="tablist"
      :aria-label="isProduct ? t('Product sections', 'Sections du produit') : t('Rider sections', 'Sections du livreur')"
      @focusout="resetTabFocus">
      <button v-for="(item, index) in panes" :id="tabId(item.id)" :key="item.id" class="record-tab" type="button" role="tab"
        :aria-controls="panelId(item.id)" :aria-selected="pane === item.id" :tabindex="(focusedTab ?? pane) === item.id ? 0 : -1"
        :disabled="working && pane !== item.id" @click="requestedPane = item.id"
        @focus="focusedTab = item.id" @keydown="moveTabFocus($event, index)">
        {{ item.label }}
      </button>
    </div>
    <button v-if="!isProduct && pane === 'details' && linkedUserId" class="text-button" type="button" :disabled="working"
      @click="emit('openAccount', linkedUserId)">
      {{ t('View linked account', 'Voir le compte associé') }}
    </button>
  </div>
  <div v-for="item in inactivePanes" :id="panelId(item.id)" :key="item.id" role="tabpanel"
    :aria-labelledby="tabId(item.id)" hidden />
  <section :id="panelId(pane)" role="tabpanel" :aria-labelledby="tabId(pane)" tabindex="0">
    <AdminPermissionNotice v-if="!isProduct && pane === 'details' && !isOwner(roles)">
      {{ t('Only an Owner can edit this rider’s profile or remove it from service.',
        'Seul un propriétaire peut modifier le profil de ce livreur ou le retirer du service.') }}
    </AdminPermissionNotice>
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
      <RiderPayoutAccountReview v-if="pane === 'pay' && payoutAccountsAvailable && canManagePersonnel(roles)" ref="payoutReview"
        :courier-id="recordId" :actor-id="actorId" :request="request" :download-identity-photo="downloadPayoutIdentityPhoto" />
      <RiderPayHistory v-if="pane === 'pay'" ref="payHistory" :courier-id="recordId" :request="request" />
    </template>
  </section>
</template>

<style scoped>
.record-pane-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .3rem .9rem;
  margin-bottom: 1rem;
  border-bottom: 1px solid var(--line);
}
.record-pane-nav > .text-button { margin-inline-start: auto; }
.record-tablist {
  display: flex;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
}
.record-tablist .record-tab {
  flex: 0 0 auto;
  min-height: 42px;
  padding: .5rem .85rem;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--ink-soft);
  white-space: nowrap;
}
.record-tablist .record-tab:not(:disabled):hover { background: var(--dispatch-tint); color: var(--ink); }
.record-tablist .record-tab[aria-selected="true"] {
  border-bottom-color: var(--dispatch-row-marker);
  color: var(--ink);
  font-weight: 700;
}
.record-tablist .record-tab:focus-visible {
  outline: 2px solid var(--dispatch-focus);
  outline-offset: -4px;
}
</style>
