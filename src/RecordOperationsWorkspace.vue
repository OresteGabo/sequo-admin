<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import OperationsControlPanel from './OperationsControlPanel.vue'
import type { AdminControlRequest } from './adminControls'
import { t } from './adminLocale'
import BenefitPolicyPanel from './BenefitPolicyPanel.vue'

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
const layer = ref<{ kind: 'record'; id: string; label?: string } | { kind: 'create' | 'grouped' | 'policy' } | null>(null)
const detail = ref<InstanceType<typeof OperationsControlPanel> | null>(null)
const heading = ref<HTMLElement | null>(null)
let returnFocus: HTMLElement | null = null

const detailControl = computed(() => layer.value?.kind === 'grouped' ? 'consolidations' :
  cooperatives.value ? 'cooperatives' : benefits.value ? 'subscription-plans' : 'negotiation-detail')
const recordValues = computed(() => {
  if (layer.value?.kind !== 'record' || benefits.value) return
  return cooperatives.value ? { cooperativeId: layer.value.id } : { threadId: layer.value.id }
})
const actionIds = computed(() => layer.value?.kind === 'create' ? ['create'] :
  layer.value?.kind === 'record' && cooperatives.value ? ['add-member', 'review'] : [])
const title = computed(() => {
  const current = layer.value
  if (current?.kind === 'record') {
    if (current.label) return current.label
    if (cooperatives.value) return t('Cooperative details', 'Détail de la coopérative')
    return benefits.value ? t('Subscription plan', 'Abonnement') : t('Negotiation history', 'Historique de la négociation')
  }
  if (current?.kind === 'create') return t('Add cooperative', 'Ajouter une coopérative')
  if (current?.kind === 'policy') return t('Benefits policy', 'Politique des avantages')
  return t('Grouped orders and packages', 'Commandes groupées et colis')
})

function open(next: NonNullable<typeof layer.value>) {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  layer.value = next
  void nextTick(() => heading.value?.focus())
}
function openRecord(row: Record<string, unknown>) {
  if (typeof row.id !== 'string' || !row.id) return
  const label = cooperatives.value || benefits.value ? row.name : row.productName
  open({ kind: 'record', id: row.id, label: typeof label === 'string' ? label : undefined })
}
function close() {
  if (detail.value?.working) return
  layer.value = null
  void nextTick(() => returnFocus?.focus())
}
</script>

<template>
  <div v-show="!layer">
    <div v-if="cooperatives" class="record-workspace-actions">
      <button class="secondary" type="button" @click="open({ kind: 'grouped' })">{{ t('Grouped orders', 'Commandes groupées') }}</button>
      <button type="button" @click="open({ kind: 'create' })">{{ t('+ Add cooperative', '+ Ajouter une coopérative') }}</button>
    </div>
    <div v-else-if="benefits" class="record-workspace-actions">
      <button class="secondary" type="button" @click="open({ kind: 'policy' })">{{ t('Subscription and referral policy', 'Politique d’abonnement et de parrainage') }}</button>
    </div>
    <OperationsControlPanel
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
    <header class="workspace-layer-header">
      <button class="secondary" type="button" :disabled="detail?.working" @click="close">{{ cooperatives ? t('Back to cooperatives', 'Retour aux coopératives') : benefits ? t('Back to benefits', 'Retour aux avantages') : t('Back to negotiations', 'Retour aux négociations') }}</button>
      <h2 id="selected-contract-record" ref="heading" tabindex="-1">{{ title }}</h2>
    </header>
    <OperationsControlPanel
      v-if="layer.kind !== 'policy'"
      ref="detail"
      :category="category"
      :control-ids="[detailControl]"
      :action-ids="actionIds"
      :record-id="(cooperatives || benefits) && layer.kind === 'record' ? layer.id : undefined"
      :record-values="recordValues"
      :initial-control="detailControl"
      :initial-action="layer.kind === 'create' ? 'create' : undefined"
      :request="request"
      :actor-id="actorId"
      :roles="roles"
      :refresh-key="refreshKey"
      tool-layer
      @changed="emit('changed')"
    />
    <BenefitPolicyPanel
      v-if="benefits"
      :request="request"
      :plan-id="layer.kind === 'record' ? layer.id : undefined"
      :refresh-key="refreshKey"
    />
  </section>
</template>

<style scoped>
.record-workspace-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-bottom: 12px; }
</style>
