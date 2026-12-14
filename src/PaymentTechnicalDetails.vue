<script setup lang="ts">
import { ref } from 'vue'
import PaymentReferenceCopy from './PaymentReferenceCopy.vue'
import { t } from './adminLocale'

defineProps<{
  paymentReference?: string | null
  providerReference?: string | null
  eventId?: string | null
}>()
const expanded = ref(false)

function syncDisclosure(event: Event) {
  expanded.value = (event.currentTarget as HTMLDetailsElement).open
}
</script>

<template>
  <details v-if="paymentReference || providerReference || eventId" class="payment-technical-details" @toggle="syncDisclosure">
    <summary>{{ t('Technical details', 'Détails techniques') }}</summary>
    <dl v-if="expanded">
      <div v-if="paymentReference">
        <dt>{{ t('Full payment reference', 'Référence complète du paiement') }}</dt>
        <dd><PaymentReferenceCopy :reference="paymentReference" :label="t('Copy full payment reference', 'Copier la référence complète du paiement')" /></dd>
      </div>
      <div v-if="providerReference && providerReference !== paymentReference">
        <dt>{{ t('Provider transaction reference', 'Référence de transaction du prestataire') }}</dt>
        <dd><PaymentReferenceCopy :reference="providerReference" :label="t('Copy provider transaction reference', 'Copier la référence de transaction du prestataire')" /></dd>
      </div>
      <div v-if="eventId">
        <dt>{{ t('Payment update ID', 'Identifiant de la mise à jour du paiement') }}</dt>
        <dd><PaymentReferenceCopy :reference="eventId" :label="t('Copy payment update ID', 'Copier l’identifiant de la mise à jour du paiement')" /></dd>
      </div>
    </dl>
  </details>
</template>

<style scoped>
.payment-technical-details {
  margin-block: 0.5rem;
  color: var(--ink-soft);
}

summary {
  cursor: pointer;
  width: fit-content;
}

dl {
  margin: 0.5rem 0 0;
  padding-inline-start: 0.75rem;
  border-inline-start: 1px solid var(--line);
}

dl > div + div {
  margin-top: 0.5rem;
}

dt {
  font-size: 0.875rem;
  font-weight: 600;
}

dd {
  margin: 0;
  min-width: 0;
}
</style>
