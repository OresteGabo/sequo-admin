<script setup lang="ts">
import { ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import AdminReferenceInput from './AdminReferenceInput.vue'
import { t } from './adminLocale'
import type { AdminControlField, AdminControlRequest } from './adminControls'

const props = defineProps<{ field: AdminControlField; request: AdminControlRequest; disabled: boolean; compact?: boolean }>()
const emit = defineEmits<{ submit: [orderId: string] }>()
const inputId = useId()
const referenceInput = ref<InstanceType<typeof AdminReferenceInput>>()
const draftOrderId = ref('')
function submit() {
  if (!props.disabled && draftOrderId.value && referenceInput.value?.referenceReady) {
    emit('submit', draftOrderId.value)
  }
}
</script>

<template>
  <details class="order-lookup-disclosure" :class="{ 'order-lookup-disclosure--compact': compact }" :open="!compact">
    <summary v-show="compact">
      <AdminIcon name="search" :size="15" />{{ t('Look up another order', 'Rechercher une autre commande') }}
      <AdminIcon name="expand_more" :size="13" class="lookup-chevron" />
    </summary>
    <form class="control-filter-grid order-lookup" @submit.prevent="submit">
      <label :for="inputId">{{ t('Order reference', 'Référence de la commande') }}</label>
      <AdminReferenceInput ref="referenceInput" v-model="draftOrderId" class="order-lookup-reference"
        :input-id="inputId" :field="field" :request="request" :disabled="disabled" />
      <button type="submit" class="secondary" :disabled="disabled || !draftOrderId || !referenceInput?.referenceReady">
        <AdminIcon name="search" :size="16" />{{ t('Load order', 'Charger la commande') }}
      </button>
    </form>
  </details>
</template>

<style scoped>
.order-lookup-disclosure--compact { position: relative; }
.order-lookup-disclosure--compact summary {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 5px 9px;
  color: var(--ink-soft);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  font-size: 12px;
  font-weight: 580;
  cursor: pointer;
}
.order-lookup-disclosure--compact summary:hover { background: var(--surface-soft); }
summary::-webkit-details-marker { display: none; }
details[open] .lookup-chevron { transform: rotate(180deg); }
.order-lookup-disclosure--compact > .order-lookup {
  position: absolute;
  z-index: 4;
  inset-block-start: calc(100% + 6px);
  inset-inline-start: 0;
  width: min(430px, calc(100vw - 42px));
  margin: 0;
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
  box-shadow: var(--shadow);
}
@container (max-width: 640px) {
  .order-lookup-disclosure--compact { flex: 1 0 auto; }
  .order-lookup-disclosure--compact > .order-lookup { position: static; width: 100%; margin-top: 5px; box-shadow: none; }
}
</style>
