<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import OperationsControlPanel from './OperationsControlPanel.vue'
import type { AdminControlRequest } from './adminControls'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import BenefitPolicyPanel from './BenefitPolicyPanel.vue'
import { referenceText } from './adminReferences'
import { formatAdminCode } from './adminControlCopy'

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
function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> =>
    item !== null && typeof item === 'object' && !Array.isArray(item)) : []
}
function labelOf(value: unknown) {
  if (value === 'OWNER') return t('Cooperative owner', 'Responsable de la coopérative')
  if (value === 'MEMBER') return t('Member', 'Membre')
  return typeof value === 'string' ? formatAdminCode(value, adminLanguage.value) : '—'
}
function eventDate(value: unknown) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? formatAdminDateTime(value) : '—'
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
    >
      <template #record-context="{ record }">
        <section v-if="cooperatives && layer.kind === 'record'" class="contract-record-context">
          <h3>{{ t('Merchant members', 'Commerçants membres') }}</h3>
          <ul v-if="rowsOf(record.members).length">
            <li v-for="(member, index) in rowsOf(record.members)" :key="String(member.id ?? index)">
              {{ referenceText(member, 'merchantId') }} · {{ labelOf(member.role) }}
            </li>
          </ul>
          <p v-else class="subtle">{{ t('No members are recorded.', 'Aucun membre enregistré.') }}</p>
        </section>
        <section v-if="!benefits && layer.kind === 'record'" class="contract-record-context">
          <h3>{{ cooperatives ? t('Decisions', 'Décisions') : t('Negotiation history', 'Historique de la négociation') }}</h3>
          <ol v-if="rowsOf(record.history).length">
            <li v-for="(event, index) in rowsOf(record.history)" :key="String(event.id ?? index)">
              <strong>{{ labelOf(cooperatives ? event.action : event.offerType) }}</strong>
              <span v-if="!cooperatives"> · {{ labelOf(event.actorType) }}</span>
              <span v-if="typeof event.amountCfa === 'number'"> · {{ event.amountCfa.toLocaleString(adminLanguage === 'fr' ? 'fr-FR' : undefined) }} CFA</span>
              <small> · {{ eventDate(event.createdAt) }}</small>
              <p v-if="cooperatives && typeof event.metadata === 'string'">{{ event.metadata }}</p>
            </li>
          </ol>
          <p v-else class="subtle">{{ t('No history was recorded.', 'Aucun historique enregistré.') }}</p>
        </section>
      </template>
    </OperationsControlPanel>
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
.contract-record-context { border-top: 1px solid var(--line); padding-block: 12px; }
.contract-record-context h3, .contract-record-context p { margin: 0 0 6px; }
.contract-record-context :is(ul, ol) { display: grid; gap: 8px; margin: 0; padding-left: 22px; }
.contract-record-context small { color: var(--muted); }
</style>
