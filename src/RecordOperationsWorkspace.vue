<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import OperationsControlPanel from './OperationsControlPanel.vue'
import AdminCooperativeForm from './AdminCooperativeForm.vue'
import AdminIcon from './AdminIcon.vue'
import type { AdminControlRequest } from './adminControls'
import { hasAdminAccess } from './adminPermissions'
import { t } from './adminLocale'
import type { AdminOperationsArea } from './adminOperationsRealtime'
import BenefitPolicyPanel from './BenefitPolicyPanel.vue'
import { asCooperative, type CooperativeRecord } from './cooperativeForm'

const props = defineProps<{
  category: 'cooperatives' | 'negotiations' | 'benefits'
  actorId: string
  roles: readonly string[]
  request: AdminControlRequest
  refreshKey?: number
}>()
const emit = defineEmits<{ changed: [] }>()
const cooperatives = computed(() => props.category === 'cooperatives')
const benefits = computed(() => props.category === 'benefits')
const directoryControl = computed(() => cooperatives.value ? 'cooperative-directory' : benefits.value ? 'subscription-plans' : 'negotiation-oversight')

type WorkspaceLayer = { kind: 'record'; id: string; label?: string } |
  { kind: 'members'; cooperative: CooperativeRecord } | { kind: 'create' | 'grouped' | 'policy' }
const layer = ref<WorkspaceLayer | null>(null)
const canWriteCooperative = computed(() => cooperatives.value && hasAdminAccess(props.roles))
const form = ref<InstanceType<typeof AdminCooperativeForm> | null>(null)
const notice = ref<(() => string)>()
const directory = ref<InstanceType<typeof OperationsControlPanel>>()
const detail = ref<InstanceType<typeof OperationsControlPanel> | null>(null)
const policy = ref<InstanceType<typeof BenefitPolicyPanel>>()
const heading = ref<HTMLElement | null>(null)
const working = computed(() => Boolean(form.value?.busy || detail.value?.working))
let returnFocus: HTMLElement | null = null

const detailControl = computed(() => layer.value?.kind === 'grouped' ? 'consolidations' :
  cooperatives.value ? 'cooperatives' : benefits.value ? 'subscription-plans' : 'negotiation-detail')
const recordValues = computed(() => {
  if (layer.value?.kind !== 'record' || benefits.value) return
  return cooperatives.value ? { cooperativeId: layer.value.id } : { threadId: layer.value.id }
})
const actionIds = computed(() => layer.value?.kind === 'record' && canWriteCooperative.value ? ['review'] : [])
const title = computed(() => {
  const current = layer.value
  if (current?.kind === 'record') {
    if (current.label) return current.label
    if (cooperatives.value) return t('Cooperative details', 'Détail de la coopérative')
    return benefits.value ? t('Subscription plan', 'Abonnement') : t('Negotiation details', 'Détail de la négociation')
  }
  if (current?.kind === 'create') return t('Add cooperative', 'Ajouter une coopérative')
  if (current?.kind === 'members') return t('Add merchants', 'Ajouter des commerçants')
  if (current?.kind === 'policy') return t('Benefits policy', 'Politique des avantages')
  return t('Grouped orders and packages', 'Commandes groupées et colis')
})

function open(next: WorkspaceLayer) {
  if (working.value) return
  if (!layer.value) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  notice.value = undefined
  layer.value = next
  void nextTick(() => heading.value?.focus())
}
function openRecord(row: Record<string, unknown>) {
  if (typeof row.id !== 'string' || !row.id) return
  const label = cooperatives.value || benefits.value ? row.name : row.productName
  open({ kind: 'record', id: row.id, label: typeof label === 'string' ? label : undefined })
}
function addMerchants(row: Record<string, unknown>) {
  const cooperative = asCooperative(row)
  if (cooperative && canWriteCooperative.value) open({ kind: 'members', cooperative })
}
function savedCooperative(record: CooperativeRecord) {
  const isNew = layer.value?.kind === 'create'
  layer.value = { kind: 'record', id: record.id, label: record.name }
  notice.value = isNew
    ? () => t('Cooperative created.', 'Coopérative créée.')
    : () => t('Merchant membership saved.', 'Commerçants enregistrés.')
  emit('changed')
  void nextTick(() => heading.value?.focus())
}
function close() {
  if (working.value) return
  if (layer.value?.kind === 'members') {
    openRecord(layer.value.cooperative)
    return
  }
  layer.value = null
  notice.value = undefined
  void directory.value?.refreshQuietly()
  void nextTick(() => returnFocus?.focus())
}
function refreshDeliveries() {
  if (layer.value?.kind === 'grouped') return detail.value?.refreshQuietly(['consolidations'])
}
const showingGroupedDeliveries = computed(() => layer.value?.kind === 'grouped')
const showingCooperativeCreate = computed(() => cooperatives.value && layer.value?.kind === 'create')
function refreshVisible(areas?: ReadonlySet<AdminOperationsArea>) {
  if (!layer.value) {
    void directory.value?.refreshQuietly()
    return
  }
  if (layer.value.kind === 'create' || layer.value.kind === 'members') {
    if (!areas || areas.has('MERCHANTS')) void form.value?.refreshMerchants()
    return
  }
  void detail.value?.refreshQuietly()
  void policy.value?.refresh()
}
defineExpose({ refreshDeliveries, refreshVisible, showingGroupedDeliveries, showingCooperativeCreate })
</script>

<template>
  <div v-show="!layer">
    <div v-if="cooperatives" class="record-workspace-actions">
      <button class="secondary" type="button" @click="open({ kind: 'grouped' })">{{ t('Grouped orders', 'Commandes groupées') }}</button>
      <button v-if="canWriteCooperative" type="button" @click="open({ kind: 'create' })">{{ t('+ Add cooperative', '+ Ajouter une coopérative') }}</button>
    </div>
    <div v-else-if="benefits" class="record-workspace-actions">
      <button class="secondary" type="button" @click="open({ kind: 'policy' })">{{ t('Subscription and referral policy', 'Politique d’abonnement et de parrainage') }}</button>
    </div>
    <OperationsControlPanel
      ref="directory"
      :category="category"
      :control-ids="[directoryControl]"
      :action-ids="[]"
      :initial-control="directoryControl"
      :request="request"
      :actor-id="actorId"
      :roles="roles"
      :refresh-key="refreshKey"
      tool-layer
      open-records
      @record-opened="openRecord"
    />
  </div>
  <section v-if="layer" class="workspace-layer" aria-labelledby="selected-contract-record">
    <header class="workspace-layer-header" :class="{ 'cooperative-create-heading': showingCooperativeCreate }">
      <button class="secondary" type="button" :disabled="working" @click="close">
        <AdminIcon v-if="showingCooperativeCreate" name="chevron_right" class="workspace-back-icon" :size="15" />
        {{ layer.kind === 'members' ? t('Back to cooperative', 'Retour à la coopérative')
          : cooperatives ? t('Back to cooperatives', 'Retour aux coopératives')
            : benefits ? t('Back to benefits', 'Retour aux avantages') : t('Back to negotiations', 'Retour aux négociations') }}
      </button>
      <div v-if="showingCooperativeCreate">
        <h1 id="selected-contract-record" ref="heading" tabindex="-1">{{ title }}</h1>
        <p>{{ t('Choose a location and the merchants who will work together.', 'Choisissez un lieu et les commerçants qui travailleront ensemble.') }}</p>
      </div>
      <h2 v-else id="selected-contract-record" ref="heading" tabindex="-1">{{ title }}</h2>
    </header>
    <p v-if="notice" class="notice-text" role="status">{{ notice() }}</p>
    <p v-if="layer.kind === 'members'" class="subtle">{{ layer.cooperative.name }}</p>
    <AdminCooperativeForm
      v-if="layer.kind === 'create' || layer.kind === 'members'"
      ref="form"
      :actor-id="actorId"
      :request="request"
      :cooperative="layer.kind === 'members' ? layer.cooperative : undefined"
      @saved="savedCooperative"
      @cancel="close"
    />
    <OperationsControlPanel
      v-else-if="layer.kind !== 'policy'"
      ref="detail"
      :category="category"
      :control-ids="[detailControl]"
      :action-ids="actionIds"
      :record-id="(cooperatives || benefits) && layer.kind === 'record' ? layer.id : undefined"
      :record-values="recordValues"
      :initial-control="detailControl"
      :request="request"
      :actor-id="actorId"
      :roles="roles"
      :refresh-key="refreshKey"
      tool-layer
      @changed="emit('changed')"
    >
      <template v-if="canWriteCooperative && layer.kind === 'record'" #record-context="{ record }">
        <button type="button" class="secondary" :disabled="detail?.working" @click="addMerchants(record)">
          {{ t('Add merchants', 'Ajouter des commerçants') }}
        </button>
      </template>
    </OperationsControlPanel>
    <BenefitPolicyPanel
      v-if="benefits"
      ref="policy"
      :request="request"
      :plan-id="layer.kind === 'record' ? layer.id : undefined"
      :refresh-key="refreshKey"
    />
  </section>
</template>

<style scoped>
.cooperative-create-heading button { min-height: 31px; padding: 4px 8px; }
.cooperative-create-heading p { color: var(--muted); margin: 3px 0 0; }
.record-workspace-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-bottom: 12px; }
</style>
