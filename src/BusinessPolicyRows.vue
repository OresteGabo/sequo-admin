<script setup lang="ts">
import { adminLanguage, t } from './adminLocale'
import { translateAdminControlCopy } from './adminControlCopy'
import type { AdminReadGroup } from './adminReads'
import { workspaceText } from './workspaceFrench'

defineProps<{ groups: AdminReadGroup[]; allowEdits?: boolean }>()
const emit = defineEmits<{ editPricing: []; editCommission: [] }>()
const deliveryPrices = ['minimum-delivery-price', 'extra-kilometer-price']
const display = (value: string) => translateAdminControlCopy(workspaceText(value), adminLanguage.value)
</script>

<template>
  <div class="policy-list">
    <details v-for="group in groups" :key="group.policyKey" class="parameter-inventory policy-item">
      <summary>
        <h3>{{ display(group.title) }}</h3>
        <span>{{ display(group.policyState || '') }}</span>
        <small v-if="group.rows[0] && group.rows[0].id !== `${group.policyKey}:source`">
          {{ display(group.rows[0].cells[0]) }} · {{ display(group.rows[0].cells[1]) }}
        </small>
      </summary>
      <div class="policy-details">
        <p v-if="group.summary" class="subtle">{{ display(group.summary) }}</p>
        <dl>
          <div v-for="row in group.rows" :key="row.id">
            <dt>{{ display(row.cells[0]) }}</dt>
            <dd>{{ display(row.cells[1]) }}</dd>
          </div>
        </dl>
        <button v-if="allowEdits && deliveryPrices.includes(group.policyKey ?? '')" class="secondary" type="button" @click="emit('editPricing')">
          {{ t('Manage delivery pricing', 'Gérer les tarifs de livraison') }}
        </button>
        <button v-if="allowEdits && group.policyKey === 'merchant-commissions'" class="secondary" type="button" @click="emit('editCommission')">
          {{ t('Manage merchant commission overrides', 'Gérer les dérogations de commission') }}
        </button>
      </div>
    </details>
  </div>
</template>

<style scoped>
.policy-list { border-block: 1px solid var(--line); }
.policy-item { padding: 0; border-top: 1px solid var(--line); }
.policy-item:first-child { border-top: 0; }
.policy-item > summary { cursor: pointer; padding: 12px 0; }
.policy-item > summary h3 { display: inline; margin: 0 10px 0 0; font-size: 15px; }
.policy-item > summary span { color: var(--muted); font-size: 13px; }
.policy-item > summary small { display: block; padding: 3px 0 0 16px; }
.policy-details { padding: 0 12px 14px; }
.policy-details dl { display: grid; gap: 8px; margin-bottom: 12px; }
.policy-details dl > div { display: grid; grid-template-columns: minmax(140px, 1fr) minmax(0, 3fr); gap: 12px; }
.policy-details dt { font-weight: 600; }
.policy-details dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 580px) { .policy-details dl > div { grid-template-columns: 1fr; gap: 3px; } }
</style>
