<script setup lang="ts">
import { AdminRequestError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { referenceText, referenceField } from "./adminReferences";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { paymentTimeline, readPaymentCheckout, readPaymentCheckoutQueue, reconciliationLabel, type PaymentCheckout, type PaymentInvestigation } from './paymentInvestigationReads'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest; initialCheckoutId?: string }>()
const emit = defineEmits<{ openOrder: [orderId: string] }>()
const rows = ref<PaymentCheckout[]>([])
const queueLoaded = ref(false)
const queueBusy = ref(false)
const queueError = ref<(() => string) | null>(null)
const lookupId = ref('')
const detail = ref<PaymentInvestigation | null>(null)
const detailBusy = ref(false)
const detailError = ref<(() => string) | null>(null)
const failedCheckoutId = ref('')
const queueHeading = ref<HTMLElement | null>(null)
const detailHeading = ref<HTMLElement | null>(null)
const timeline = computed(() => detail.value ? paymentTimeline(detail.value) : [])
let disposed = false
let generation = 0
onUnmounted(() => { disposed = true; generation++ })
const paymentLabels: Record<string, readonly [string, string]> = {
  PENDING: ['Pending', 'En attente'], AWAITING_WEBHOOK: ['Waiting for provider', 'En attente du prestataire'],
  VALIDATED: ['Verified', 'Vérifié'], PAID: ['Paid', 'Payé'], COMPLETED: ['Completed', 'Terminé'],
  FULFILLED: ['Order recorded', 'Commande enregistrée'], FAILED: ['Failed', 'Échec'],
  CANCELLED: ['Cancelled', 'Annulé'], EXPIRED: ['Expired', 'Expiré'], SUCCEEDED: ['Succeeded', 'Réussi'],
  REFUNDED: ['Refunded', 'Remboursé'], DELIVERED: ['Delivered', 'Livrée'],
  ACCEPTED_FOR_FULFILLMENT: ['Accepted for preparation', 'Acceptée pour préparation'],
  RETURN_REQUESTED: ['Return requested', 'Retour demandé'], BLOCKED_BY_POLICY: ['Payment blocked', 'Paiement bloqué'],
  YAS_TOGO: ['Mixx by Yas', 'Mixx by Yas'], MOOV_AFRICA: ['Moov Money Flooz', 'Moov Money Flooz'],
  KKIAPAY: ['KKiaPay', 'KKiaPay'],
}
const reconciliationCopy: Record<string, readonly [string, string]> = {
  'Reconciliation pending': ['Verification pending', 'Vérification en attente'],
  'Fulfillment recorded': ['Order recorded', 'Commande enregistrée'],
  'No state change': ['No change', 'Aucun changement'],
  'Operator review required': ['Needs review', 'À examiner'],
  'Processing failed': ['Processing failed', 'Échec du traitement'],
  'Legacy outcome requires review': ['Older payment needs review', 'Ancien paiement à examiner'],
  'Outcome unavailable': ['Outcome unavailable', 'Résultat indisponible'],
}
const reasonLabels: Record<string, readonly [string, string]> = {
  pending_checkout_not_found: ['Payment session unavailable', 'Session de paiement introuvable'],
  test_checkout_is_not_provider_payment: ['Test payment', 'Paiement de test'],
  currency_mismatch: ['Currency differs from the order', 'La devise ne correspond pas à la commande'],
  provider_mismatch: ['Provider differs from the order', 'Le prestataire ne correspond pas à la commande'],
  payment_reference_mismatch: ['Payment references differ', 'Les références de paiement diffèrent'],
  amount_mismatch: ['Amount differs from the order', 'Le montant ne correspond pas à la commande'],
  terminal_event_after_completion: ['Provider status conflicts with the completed payment', 'Le statut du prestataire diffère du paiement terminé'],
  completed_checkout_provider_reference_mismatch: ['Provider references differ', 'Les références du prestataire diffèrent'],
  completed_checkout_without_order: ['No order found for this completed payment', 'Aucune commande trouvée pour ce paiement terminé'],
  provider_transaction_reference_already_used: ['Provider reference already used', 'Référence du prestataire déjà utilisée'],
  validated_payment_after_failed_checkout: ['Payment was verified after the session failed', 'Paiement vérifié après l’échec de la session'],
  validated_payment_after_cancelled_checkout: ['Payment was verified after cancellation', 'Paiement vérifié après l’annulation'],
  pending_after_completion: ['Provider still reports pending after completion', 'Le prestataire indique encore un paiement en attente après confirmation'],
  already_fulfilled: ['Order already recorded', 'Commande déjà enregistrée'],
  checkout_not_awaiting_webhook: ['This session no longer awaits a provider update', 'Cette session n’attend plus de mise à jour du prestataire'],
  webhook_still_pending: ['Provider confirmation pending', 'Confirmation du prestataire en attente'],
  payment_failed: ['Payment failed', 'Échec du paiement'],
  payment_cancelled: ['Payment cancelled', 'Paiement annulé'],
  order_fulfilled: ['Order recorded', 'Commande enregistrée'],
  processing_failed: ['The payment update could not be processed', 'La mise à jour du paiement n’a pas pu être traitée'],
  terminal_checkout_conflict: ['Provider status conflicts with the closed payment session', 'Le statut du prestataire diffère de la session de paiement clôturée'],
  verified_receipt_not_due: ['Waiting for the next payment check', 'En attente de la prochaine vérification du paiement'],
  verified_receipt_not_found: ['Payment update unavailable', 'Mise à jour de paiement introuvable'],
  receipt_already_processed: ['Payment update already processed', 'Mise à jour de paiement déjà traitée'],
  legacy_event_review_required: ['Older payment update needs review', 'Ancienne mise à jour de paiement à examiner'],
}
function label(value: string | null | undefined) {
  const key = value?.toUpperCase() ?? ''
  return Object.hasOwn(paymentLabels, key) ? t(...paymentLabels[key]!) : t('Unavailable', 'Indisponible')
}
function reconciliationReason(reason: string) {
  return Object.hasOwn(reasonLabels, reason) ? t(...reasonLabels[reason]!) : t('Reason unavailable', 'Motif indisponible')
}
const formatAmount = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
const money = (row: PaymentCheckout) => `${formatAmount(row.amountCfa)} ${row.currency ?? 'XOF'}`
const notRecorded = () => t('Not recorded', 'Non enregistré')
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : notRecorded()
const message = (caught: unknown) => displayAdminError(caught, t('Payment records could not be read.', 'Impossible de consulter les paiements.'))
function reconciliationStatus(status: string | null | undefined) {
  const english = reconciliationLabel(status)
  return t(...(reconciliationCopy[english] ?? ['Outcome unavailable', 'Résultat indisponible']))
}
async function refreshQueue() {
  if (queueBusy.value) return
  queueBusy.value = true; queueError.value = null
  try {
    const read = await readPaymentCheckoutQueue(props.request)
    if (!disposed) { rows.value = read; queueLoaded.value = true }
  }
  catch (caught) { if (!disposed) queueError.value = () => message(caught) }
  finally { if (!disposed) queueBusy.value = false }
}
async function lookup(id = lookupId.value.trim()) {
  lookupId.value = id
  const version = ++generation
  if (detail.value?.checkout.checkoutId !== id) detail.value = null
  detailError.value = null; failedCheckoutId.value = ''; detailBusy.value = true
  try {
    const read = await readPaymentCheckout(id, props.request)
    if (!disposed && version === generation) {
      detail.value = read
      void nextTick(() => detailHeading.value?.focus())
    }
  }
  catch (caught) {
    if (!disposed && version === generation) {
      failedCheckoutId.value = id
      detailError.value = () => caught instanceof AdminRequestError && caught.status === 404
        ? displayAdminError(caught, t('This payment session could not be found. Check the reference.', 'Cette session de paiement est introuvable. Vérifiez la référence.'))
        : message(caught)
    }
  }
  finally { if (!disposed && version === generation) detailBusy.value = false }
}
function closeCheckout() {
  generation++
  detail.value = null
  detailError.value = null
  failedCheckoutId.value = ''
  detailBusy.value = false
  lookupId.value = ''
  void nextTick(() => queueHeading.value?.focus())
}
onMounted(() => { void refreshQueue() })
watch(() => props.initialCheckoutId, id => { if (id) void lookup(id) }, { immediate: true })
</script>

<template>
  <section class="payment-investigation" :aria-label="t('Payment review', 'Vérification des paiements')">
    <p v-if="detailBusy" role="status">{{ t('Loading payment session…', 'Chargement de la session…') }}</p>
    <div v-if="detailError">
      <p class="error-text" role="alert">
        {{ detailError() }}
        <template v-if="detail">{{ t('Showing the last loaded payment session.', 'La dernière session chargée reste affichée.') }}</template>
      </p>
      <button v-if="!detail && failedCheckoutId" type="button" class="secondary" @click="lookup(failedCheckoutId)">
        {{ t('Retry payment lookup', 'Réessayer la recherche de la session') }}
      </button>
    </div>
    <article v-if="detail" class="checkout-detail panel">
      <header class="panel-heading">
        <div>
          <button type="button" class="secondary" :disabled="detailBusy" @click="closeCheckout">{{ t('Back to payments', 'Retour aux sessions de paiement') }}</button>
          <h3 ref="detailHeading" tabindex="-1">{{ referenceText(detail.checkout, 'checkoutId') }} · {{ label(detail.checkout.status) }}</h3>
        </div>
        <button type="button" class="secondary" :disabled="detailBusy" @click="lookup(detail.checkout.checkoutId)">{{ t('Refresh payment session', 'Actualiser la session') }}</button>
      </header>
      <dl class="checkout-summary">
        <div><dt>{{ t('Provider / amount', 'Prestataire / montant') }}</dt><dd>{{ label(detail.checkout.paymentProvider) }} · {{ money(detail.checkout) }}</dd></div>
        <div><dt>{{ t('Payment reference', 'Référence de paiement') }}</dt><dd>{{ detail.checkout.paymentReference }}</dd></div>
        <div><dt>{{ t('Provider reference', 'Référence du prestataire') }}</dt><dd>{{ detail.checkout.providerReference ?? notRecorded() }}</dd></div>
        <div><dt>{{ t('Updated', 'Mis à jour le') }}</dt><dd>{{ timestamp(detail.checkout.updatedAt) }}</dd></div>
        <div>
          <dt>{{ t('Recorded order', 'Commande enregistrée') }}</dt>
          <dd v-if="detail.checkout.orderId">
            {{ referenceText(detail.checkout, 'orderId') }} · {{ label(detail.checkout.orderStatus) }}
            <button type="button" class="secondary" @click="emit('openOrder', detail.checkout.orderId)">{{ t('Open order', 'Ouvrir la commande') }}</button>
          </dd>
          <dd v-else>{{ t('No order linked', 'Aucune commande associée') }}</dd>
        </div>
      </dl>
      <h4>{{ t('Payment timeline', 'Historique du paiement') }}</h4>
      <p>{{ t('Latest 100 payment updates from the provider.', 'Affiche les 100 dernières mises à jour du prestataire.') }}</p>
      <p v-if="!detail.events.length">{{ t('No updates from the provider.', 'Aucune mise à jour du prestataire.') }}</p>
      <ol class="payment-timeline">
        <li v-for="entry in timeline" :key="entry.kind === 'callback' ? entry.event.id : entry.kind">
          <div class="checkout-event-heading">
            <strong v-if="entry.kind === 'created'">{{ t('Payment session opened', 'Session de paiement créée') }}</strong>
            <strong v-else-if="entry.kind === 'callback'">{{ reconciliationStatus(entry.event.reconciliationStatus) }}</strong>
            <strong v-else>{{ t('Payment session closed', 'Session de paiement clôturée') }}</strong>
            <time :datetime="entry.at">{{ timestamp(entry.at) }}</time>
          </div>
          <template v-if="entry.kind === 'callback'">
            <p>{{ t('Provider status', 'Statut du prestataire') }} · {{ label(entry.event.status) }} · {{ formatAmount(entry.event.amountCfa) }} XOF · {{ label(entry.event.provider) }}</p>
            <p>{{ t('Payment reference', 'Référence de paiement') }} {{ entry.event.paymentReference }} {{ t('· Provider reference', '· Référence du prestataire') }} {{ entry.event.providerReference ?? notRecorded() }}</p>
            <p>{{ t('Time reported by provider', 'Heure indiquée par le prestataire') }} {{ timestamp(entry.event.occurredAt) }} {{ t('· Reconciled', '· Rapproché le') }} {{ timestamp(entry.event.reconciledAt) }}</p>
            <p v-if="entry.event.reconciliationReason">{{ t('Reason', 'Motif') }} · {{ reconciliationReason(entry.event.reconciliationReason) }}</p>
            <p>{{ t('Provider event reference', 'Référence de l’événement chez le prestataire') }} · {{ entry.event.eventId }}</p>
          </template>
        </li>
      </ol>
    </article>
    <article v-else class="panel">
      <div class="panel-heading">
        <h3 ref="queueHeading" tabindex="-1">{{ t('Recent payment sessions', 'Sessions de paiement récentes') }}</h3>
        <button class="secondary" type="button" :disabled="queueBusy || detailBusy" @click="refreshQueue">{{ t('Refresh payment sessions', 'Actualiser les sessions de paiement') }}</button>
      </div>
      <details class="checkout-lookup">
        <summary>{{ t('Find by reference', 'Rechercher par référence') }}</summary>
        <form class="filter-row" @submit.prevent="lookup()">
          <label>{{ t('Payment session reference', 'Référence de la session de paiement') }}
            <AdminReferenceInput v-model="lookupId" :field="referenceField('checkoutId', t('Payment session reference', 'Référence de la session de paiement'))" :request="request" :disabled="detailBusy || queueBusy" />
          </label>
          <button type="submit" :disabled="detailBusy || queueBusy || !lookupId.trim()">{{ t('Open payment session', 'Consulter la session') }}</button>
        </form>
      </details>
      <p v-if="queueError" class="error-text" role="alert">
        {{ queueError() }}
        <template v-if="rows.length">{{ t('Showing the last loaded payment sessions.', 'Les dernières sessions chargées restent affichées.') }}</template>
      </p>
      <p v-else-if="queueBusy" role="status">{{ t('Loading payment sessions…', 'Chargement des sessions de paiement…') }}</p>
      <p v-else-if="queueLoaded && !rows.length" role="status">{{ t('No payment sessions recorded.', 'Aucune session de paiement enregistrée.') }}</p>
      <div v-if="rows.length" class="table" role="table" :aria-label="t('Recent payment sessions', 'Sessions de paiement récentes')">
        <div class="table-row table-head" role="row">
          <span role="columnheader">{{ t('Payment session', 'Session de paiement') }}</span>
          <span role="columnheader">{{ t('Provider / amount', 'Prestataire / montant') }}</span>
          <span role="columnheader">{{ t('Status / updated', 'Statut / mise à jour') }}</span>
        </div>
        <div v-for="row in rows" :key="row.checkoutId" class="table-row" role="row">
          <span role="cell"><button class="secondary" type="button" :disabled="detailBusy" @click="lookup(row.checkoutId)">{{ referenceText(row, 'checkoutId') }}</button></span>
          <span role="cell">{{ label(row.paymentProvider) }} · {{ money(row) }}</span>
          <span role="cell">{{ label(row.status) }}<small>{{ timestamp(row.updatedAt) }}</small></span>
        </div>
      </div>
    </article>
  </section>
</template>

<style scoped>
.checkout-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .75rem 1rem; margin-block: 1.25rem; }
.checkout-lookup { margin-block: .75rem; }
.checkout-lookup summary { cursor: pointer; font-weight: 600; }
.payment-timeline { display: grid; gap: 1rem; margin: .75rem 0 1.25rem; padding: 0 0 0 1rem; list-style: none; border-inline-start: 2px solid var(--line, #d7dedb); }
.checkout-event-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem 1rem; }
.payment-timeline p { margin: .3rem 0 0; }
input { display: block; width: 100%; box-sizing: border-box; }
li, p, dd, button { overflow-wrap: anywhere; }
dt { font-weight: 600; margin-top: .5rem; } dd { margin-left: 0; }
</style>
