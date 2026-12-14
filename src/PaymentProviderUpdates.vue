<script setup lang="ts">
import { computed } from 'vue'
import { adminLanguage, t } from './adminLocale'
import { paymentUpdateSummary, type AdminReadGroup } from './adminReads'
import PaymentReferenceCopy from './PaymentReferenceCopy.vue'
import PaymentTechnicalDetails from './PaymentTechnicalDetails.vue'

const props = defineProps<{ report: AdminReadGroup }>()
const emit = defineEmits<{ openPayment: [checkoutId: string] }>()
const rows = computed(() => (props.report.paymentUpdates ?? []).map(event => ({
  event,
  summary: paymentUpdateSummary(event, adminLanguage.value),
})))
</script>

<template>
  <section class="payment-provider-updates" :aria-label="t('Payment provider updates', 'Mises à jour des prestataires de paiement')">
    <p v-if="!rows.length" role="status">{{ t('No payment updates recorded.', 'Aucune mise à jour de paiement enregistrée.') }}</p>
    <template v-else>
      <p>{{ t('Open a payment session to check whether an order was recorded.', 'Consultez une session de paiement pour vérifier si une commande a été enregistrée.') }}</p>
      <div class="table" role="table" :aria-label="t('Payment provider updates', 'Mises à jour des prestataires de paiement')">
        <div class="table-row table-head" role="row">
          <span role="columnheader">{{ t('Payment session', 'Session de paiement') }}</span>
          <span role="columnheader">{{ t('Provider / amount', 'Prestataire / montant') }}</span>
          <span role="columnheader">{{ t('Provider status', 'Statut du prestataire') }}</span>
          <span role="columnheader">{{ t('Order update', 'Mise à jour de la commande') }}</span>
          <span role="columnheader">{{ t('Received', 'Reçu le') }}</span>
        </div>
        <div v-for="{ event, summary } in rows" :key="event.id" class="table-row" role="row">
          <span role="cell">
            <PaymentReferenceCopy v-if="summary.checkoutReference && summary.checkoutReference !== '—'"
              :reference="summary.checkoutReference" :label="t('Copy payment session reference', 'Copier la référence de la session de paiement')" />
            <strong v-else>{{ t('Reference unavailable', 'Référence indisponible') }}</strong>
            <small v-if="summary.mode" class="payment-update-mode">{{ summary.mode }}</small>
            <button type="button" class="text-button payment-update-open" @click="emit('openPayment', event.checkoutId)">
              {{ t('Open payment session', 'Consulter la session de paiement') }}
            </button>
          </span>
          <span role="cell"><strong>{{ summary.provider }}</strong><small>{{ summary.amount }}</small></span>
          <span role="cell">{{ summary.providerStatus }}</span>
          <span role="cell">{{ summary.orderUpdate }}<small v-if="summary.reason">{{ summary.reason }}</small></span>
          <span role="cell">
            {{ summary.receivedAt }}
            <PaymentTechnicalDetails :payment-reference="event.paymentReference" :provider-reference="event.providerReference" :event-id="event.eventId" />
          </span>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.table-row {
  grid-template-columns: minmax(11rem, 1.15fr) minmax(8rem, 0.9fr) minmax(6rem, 0.75fr) minmax(8rem, 1fr) minmax(10rem, 1fr);
  min-width: 46rem;
  align-items: start;
}

.payment-update-open {
  display: block;
  margin-top: 0.375rem;
  text-align: start;
}

.payment-update-mode {
  font-weight: 600;
}
</style>
