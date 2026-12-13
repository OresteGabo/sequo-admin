<script setup lang="ts">
import { computed } from 'vue'
import { adminLanguage, t } from './adminLocale'
import { localizeAdminReadGroup, type AdminReadGroup } from './adminReads'

const props = defineProps<{ groups: AdminReadGroup[]; allowEdits?: boolean }>()
const emit = defineEmits<{ editPricing: []; editCommission: [] }>()
const deliveryPrices = ['minimum-delivery-price', 'extra-kilometer-price']
const shown = computed(() => props.groups.map(group => localizeAdminReadGroup(group, adminLanguage.value)))
</script>

<template>
  <div class="policy-list">
    <details v-for="group in shown" :key="group.policyKey" class="parameter-inventory policy-item">
      <summary>
        <h3>{{ group.title }}</h3>
        <span>{{ group.policyState }}</span>
        <small v-if="group.rows[0]">
          {{ group.rows[0].cells[0] }} · {{ group.rows[0].cells[1] }}
        </small>
      </summary>
      <div class="policy-details">
        <p v-if="group.summary" class="subtle">{{ group.summary }}</p>
        <p v-else-if="!group.rows.length" class="subtle">{{ t('Rule details are unavailable.', 'Les détails de cette règle sont indisponibles.') }}</p>
        <dl v-if="group.rows.length">
          <div v-for="row in group.rows" :key="row.id">
            <dt>{{ row.cells[0] }}</dt>
            <dd>{{ row.cells[1] }}</dd>
          </div>
        </dl>
        <button v-if="allowEdits && deliveryPrices.includes(group.policyKey ?? '')" class="secondary" type="button" @click="emit('editPricing')">
          {{ t('Manage delivery pricing', 'Gérer les tarifs de livraison') }}
        </button>
        <button v-if="allowEdits && group.policyKey === 'merchant-commissions'" class="secondary" type="button" @click="emit('editCommission')">
          {{ t('Manage merchant commission rates', 'Gérer les taux de commission') }}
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
