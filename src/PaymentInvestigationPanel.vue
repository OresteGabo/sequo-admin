<script setup lang="ts">
import { formatAdminDateTime, t } from "./adminLocale";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { referenceText, referenceField } from "./adminReferences";
import { onMounted, onUnmounted, ref } from 'vue'
import { readPaymentCheckout, readPaymentCheckoutQueue, reconciliationLabel, type PaymentCheckout, type PaymentInvestigation, type PaymentReadRequest } from './paymentInvestigationReads'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest; initialCheckoutId?: string }>()
const rows = ref<PaymentCheckout[]>([])
const queueBusy = ref(false)
const queueError = ref('')
const lookupId = ref('')
const detail = ref<PaymentInvestigation | null>(null)
const detailBusy = ref(false)
const detailError = ref('')
let disposed = false
let generation = 0
onUnmounted(() => { disposed = true; generation++ })
const frenchCheckoutLabels: Record<string, string> = {
  PENDING: 'En attente', AWAITING_WEBHOOK: 'En attente du prestataire', VALIDATED: 'Validé',
  PAID: 'Payé', COMPLETED: 'Terminé', FULFILLED: 'Traité', FAILED: 'Échec',
  CANCELLED: 'Annulé', EXPIRED: 'Expiré', SUCCEEDED: 'Réussi', REFUNDED: 'Remboursé',
  'Reconciliation pending': 'Rapprochement en attente', 'Fulfillment recorded': 'Traitement enregistré',
  'No state change': 'Aucun changement de statut', 'Operator review required': 'Vérification requise',
  'Processing failed': 'Échec du traitement', 'Legacy outcome requires review': 'Ancien résultat à vérifier',
  'Outcome unavailable': 'Résultat indisponible',
}
const label = (value: string | null | undefined) => {
  const english = value ? value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase().replace(/^./, first => first.toUpperCase()) : 'Unavailable'
  return t(english, value ? frenchCheckoutLabels[value.toUpperCase()] ?? english : 'Indisponible')
}
const formatAmount = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
const money = (row: PaymentCheckout) => `${formatAmount(row.amountCfa)} ${row.currency ?? 'XOF'}`
const notRecorded = () => t('Not recorded', 'Non enregistré')
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : notRecorded()
const message = (caught: unknown) => caught instanceof Error ? caught.message : t('Payment records could not be read. Refresh to try again.', 'Impossible de consulter les paiements. Actualisez pour réessayer.')
function reconciliationStatus(status: string | null | undefined) {
  const english = reconciliationLabel(status)
  return t(english, frenchCheckoutLabels[english] ?? english)
}
async function refreshQueue() {
  if (queueBusy.value) return
  generation++; rows.value = []; detail.value = null; detailError.value = ''; detailBusy.value = false
  queueBusy.value = true; queueError.value = ''
  try { const read = await readPaymentCheckoutQueue(props.request); if (!disposed) rows.value = read }
  catch (caught) { if (!disposed) queueError.value = message(caught) }
  finally { if (!disposed) queueBusy.value = false }
}
async function lookup(id = lookupId.value) {
  if (detailBusy.value || queueBusy.value) return
  lookupId.value = id
  const version = ++generation
  detail.value = null; detailError.value = ''; detailBusy.value = true
  try { const read = await readPaymentCheckout(id, props.request); if (!disposed && version === generation) detail.value = read }
  catch (caught) { if (!disposed && version === generation) detailError.value = message(caught) }
  finally { if (!disposed && version === generation) detailBusy.value = false }
}
onMounted(async () => { await refreshQueue(); if (props.initialCheckoutId) await lookup(props.initialCheckoutId) })
</script>

<template>
  <section class="payment-investigation" :aria-label="t('Checkout payment investigation', 'Vérification des paiements')">
    <h3>{{ t('Checkout payment investigation', 'Vérification des paiements') }}</h3>
    <p>{{ t('Read stored checkouts and callback outcomes. This view cannot confirm a transfer or change payment state. A received validated event does not by itself confirm fulfillment.', 'Consultez les commandes en cours de paiement et les résultats des notifications reçues. Cette page permet uniquement la consultation. La validation d’un événement ne confirme pas à elle seule le traitement de la commande.') }}</p>
    <button class="secondary" type="button" :disabled="queueBusy || detailBusy" @click="refreshQueue">{{ queueBusy ? t('Reading checkouts…', 'Chargement des sessions…') : t('Refresh checkouts', 'Actualiser les sessions de paiement') }}</button>
    <p>{{ t('Latest recorded checkouts (up to 50). Use the exact checkout ID to investigate an older record.', 'Dernières sessions de paiement enregistrées (50 au maximum). Utilisez la référence exacte de la session pour retrouver un enregistrement plus ancien.') }}</p>
    <p v-if="queueError" class="error-text" role="alert">{{ queueError }}</p>
    <p v-else-if="queueBusy" role="status">{{ t('Loading checkouts…', 'Chargement des sessions de paiement…') }}</p>
    <p v-else-if="!rows.length">{{ t('No checkouts recorded.', 'Aucune session de paiement enregistrée.') }}</p>
    <ul v-else class="checkout-queue"><li v-for="row in rows" :key="row.checkoutId">
      <button class="secondary" type="button" :disabled="detailBusy" @click="lookup(row.checkoutId)">{{ referenceText(row, 'checkoutId') }}</button>
      <p>{{ label(row.paymentProvider) }} · {{ money(row) }} · {{ label(row.status) }} {{ t('· Updated', '· Mis à jour le') }} {{ timestamp(row.updatedAt) }}</p>
    </li></ul>
    <form class="filter-row" @submit.prevent="lookup()">
      <label>{{ t('Checkout reference', 'Référence de la session de paiement') }}<AdminReferenceInput v-model="lookupId" :field="referenceField('checkoutId', t('Checkout reference', 'Référence de la session de paiement'))" :request="request" :disabled="detailBusy || queueBusy" /></label>
      <button type="submit" :disabled="detailBusy || queueBusy || !lookupId.trim()">{{ detailBusy ? t('Reading checkout…', 'Chargement de la session…') : t('Read checkout', 'Consulter la session') }}</button>
    </form>
    <p v-if="detailError" class="error-text" role="alert">{{ detailError }}</p>
    <article v-if="detail" class="checkout-detail">
      <h4>{{ referenceText(detail.checkout, 'checkoutId') }} · {{ label(detail.checkout.status) }}</h4>
      <dl><dt>{{ t('Provider / amount', 'Prestataire / montant') }}</dt><dd>{{ label(detail.checkout.paymentProvider) }} · {{ money(detail.checkout) }}</dd>
        <dt>{{ t('Payment reference', 'Référence de paiement') }}</dt><dd>{{ detail.checkout.paymentReference }}</dd><dt>{{ t('Provider reference', 'Référence du prestataire') }}</dt><dd>{{ detail.checkout.providerReference ?? notRecorded() }}</dd>
        <dt>{{ t('Created', 'Créé le') }}</dt><dd>{{ timestamp(detail.checkout.createdAt) }}</dd><dt>{{ t('Updated', 'Mis à jour le') }}</dt><dd>{{ timestamp(detail.checkout.updatedAt) }}</dd>
        <dt>{{ t('Checkout terminal time', 'Fin de la session de paiement') }}</dt><dd>{{ timestamp(detail.checkout.completedAt) }}</dd>
        <dt>{{ t('Persisted order', 'Commande enregistrée') }}</dt><dd>{{ detail.checkout.orderId ? referenceText(detail.checkout, 'orderId') : t('No order linked', 'Aucune commande associée') }}<template v-if="detail.checkout.orderId"> · {{ label(detail.checkout.orderStatus) }}</template></dd></dl>
      <h4>{{ t('Received events and reconciliation outcomes', 'Événements reçus et résultats du rapprochement') }}</h4>
      <p>{{ t('Latest 100 stored events for this checkout. Missing historical outcomes require review; no replay is performed here.', 'Les 100 derniers événements enregistrés pour cette session. Vérifiez les résultats manquants de l’historique. Cette page ne relance aucun événement.') }}</p>
      <p v-if="!detail.events.length">{{ t('No callback events recorded for this checkout.', 'Aucun événement du prestataire enregistré pour cette session.') }}</p>
      <ul v-else><li v-for="event in detail.events" :key="event.id">
        <strong>{{ event.eventId }} · {{ reconciliationStatus(event.reconciliationStatus) }}</strong>
        <p>{{ t('Received normalized status:', 'Statut reçu (normalisé) :') }} {{ label(event.status) }} · {{ formatAmount(event.amountCfa) }} XOF · {{ label(event.provider) }}</p>
        <p>{{ t('Payment reference', 'Référence de paiement') }} {{ event.paymentReference }} {{ t('· Provider reference', '· Référence du prestataire') }} {{ event.providerReference ?? notRecorded() }}</p>
        <p>{{ t('Provider time', 'Horodatage du prestataire') }} {{ timestamp(event.occurredAt) }} {{ t('· Received', '· Reçu le') }} {{ timestamp(event.receivedAt) }} {{ t('· Reconciled', '· Rapproché le') }} {{ timestamp(event.reconciledAt) }}</p>
        <p>{{ t('Reason:', 'Motif :') }} {{ label(event.reconciliationReason) }}</p>
      </li></ul>
    </article>
  </section>
</template>

<style scoped>
.payment-investigation { border-top: 1px solid var(--line, #d7dedb); margin-top: 1rem; padding-top: 1rem; }
.checkout-detail { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
input { display: block; width: 100%; box-sizing: border-box; }
li, p, dd, button { overflow-wrap: anywhere; }
.checkout-queue { max-height: 18rem; overflow: auto; }
dt { font-weight: 600; margin-top: .5rem; } dd { margin-left: 0; }
</style>
