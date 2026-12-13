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
const queueError = ref('')
const lookupId = ref('')
const detail = ref<PaymentInvestigation | null>(null)
const detailBusy = ref(false)
const detailError = ref('')
const failedCheckoutId = ref('')
const queueHeading = ref<HTMLElement | null>(null)
const detailHeading = ref<HTMLElement | null>(null)
const timeline = computed(() => detail.value ? paymentTimeline(detail.value) : [])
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
const message = (caught: unknown) => displayAdminError(caught, t('Payment records could not be read.', 'Impossible de consulter les paiements.'))
function reconciliationStatus(status: string | null | undefined) {
  const english = reconciliationLabel(status)
  return t(english, frenchCheckoutLabels[english] ?? english)
}
async function refreshQueue() {
  if (queueBusy.value) return
  queueBusy.value = true; queueError.value = ''
  try {
    const read = await readPaymentCheckoutQueue(props.request)
    if (!disposed) { rows.value = read; queueLoaded.value = true }
  }
  catch (caught) { if (!disposed) queueError.value = message(caught) }
  finally { if (!disposed) queueBusy.value = false }
}
async function lookup(id = lookupId.value.trim()) {
  lookupId.value = id
  const version = ++generation
  if (detail.value?.checkout.checkoutId !== id) detail.value = null
  detailError.value = ''; failedCheckoutId.value = ''; detailBusy.value = true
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
      detailError.value = caught instanceof AdminRequestError && caught.status === 404
        ? displayAdminError(caught, t('This checkout could not be found. Check the reference.', 'Cette session de paiement est introuvable. Vérifiez la référence.'))
        : message(caught)
    }
  }
  finally { if (!disposed && version === generation) detailBusy.value = false }
}
function closeCheckout() {
  generation++
  detail.value = null
  detailError.value = ''
  failedCheckoutId.value = ''
  detailBusy.value = false
  lookupId.value = ''
  void nextTick(() => queueHeading.value?.focus())
}
onMounted(() => { void refreshQueue() })
watch(() => props.initialCheckoutId, id => { if (id) void lookup(id) }, { immediate: true })
</script>

<template>
  <section class="payment-investigation" :aria-label="t('Checkout payment investigation', 'Vérification des paiements')">
    <p v-if="detailBusy" role="status">{{ t('Reading checkout…', 'Chargement de la session…') }}</p>
    <div v-if="detailError">
      <p class="error-text" role="alert">
        {{ detailError }}
        <template v-if="detail">{{ t('Showing the last loaded checkout.', 'La dernière session chargée reste affichée.') }}</template>
      </p>
      <button v-if="!detail && failedCheckoutId" type="button" class="secondary" @click="lookup(failedCheckoutId)">
        {{ t('Retry checkout lookup', 'Réessayer la recherche de la session') }}
      </button>
    </div>
    <article v-if="detail" class="checkout-detail panel">
      <header class="panel-heading">
        <div>
          <button type="button" class="secondary" :disabled="detailBusy" @click="closeCheckout">{{ t('Back to checkouts', 'Retour aux sessions de paiement') }}</button>
          <h3 ref="detailHeading" tabindex="-1">{{ referenceText(detail.checkout, 'checkoutId') }} · {{ label(detail.checkout.status) }}</h3>
        </div>
        <button type="button" class="secondary" :disabled="detailBusy" @click="lookup(detail.checkout.checkoutId)">{{ t('Refresh checkout', 'Actualiser la session') }}</button>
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
      <h4>{{ t('Checkout timeline', 'Chronologie de la session') }}</h4>
      <p>{{ t('Shows up to 100 recorded provider events and their reconciliation outcomes.', 'Affiche jusqu’à 100 événements du prestataire et leurs résultats de rapprochement.') }}</p>
      <p v-if="!detail.events.length">{{ t('No provider events recorded for this checkout.', 'Aucun événement du prestataire enregistré pour cette session.') }}</p>
      <ol class="payment-timeline">
        <li v-for="entry in timeline" :key="entry.kind === 'callback' ? entry.event.id : entry.kind">
          <div class="checkout-event-heading">
            <strong v-if="entry.kind === 'created'">{{ t('Checkout created', 'Session de paiement créée') }}</strong>
            <strong v-else-if="entry.kind === 'callback'">{{ entry.event.eventId }} · {{ reconciliationStatus(entry.event.reconciliationStatus) }}</strong>
            <strong v-else>{{ t('Checkout closed', 'Session de paiement clôturée') }}</strong>
            <time :datetime="entry.at">{{ timestamp(entry.at) }}</time>
          </div>
          <template v-if="entry.kind === 'callback'">
            <p>{{ t('Provider status', 'Statut du prestataire') }} · {{ label(entry.event.status) }} · {{ formatAmount(entry.event.amountCfa) }} XOF · {{ label(entry.event.provider) }}</p>
            <p>{{ t('Payment reference', 'Référence de paiement') }} {{ entry.event.paymentReference }} {{ t('· Provider reference', '· Référence du prestataire') }} {{ entry.event.providerReference ?? notRecorded() }}</p>
            <p>{{ t('Provider time', 'Horodatage du prestataire') }} {{ timestamp(entry.event.occurredAt) }} {{ t('· Reconciled', '· Rapproché le') }} {{ timestamp(entry.event.reconciledAt) }}</p>
            <p>{{ t('Reason', 'Motif') }} · {{ label(entry.event.reconciliationReason) }}</p>
          </template>
        </li>
      </ol>
    </article>
    <article v-else class="panel">
      <div class="panel-heading">
        <h3 ref="queueHeading" tabindex="-1">{{ t('Recent checkouts', 'Sessions de paiement récentes') }}</h3>
        <button class="secondary" type="button" :disabled="queueBusy || detailBusy" @click="refreshQueue">{{ t('Refresh checkouts', 'Actualiser les sessions de paiement') }}</button>
      </div>
      <details class="checkout-lookup">
        <summary>{{ t('Find by reference', 'Rechercher par référence') }}</summary>
        <form class="filter-row" @submit.prevent="lookup()">
          <label>{{ t('Checkout reference', 'Référence de la session de paiement') }}
            <AdminReferenceInput v-model="lookupId" :field="referenceField('checkoutId', t('Checkout reference', 'Référence de la session de paiement'))" :request="request" :disabled="detailBusy || queueBusy" />
          </label>
          <button type="submit" :disabled="detailBusy || queueBusy || !lookupId.trim()">{{ t('Read checkout', 'Consulter la session') }}</button>
        </form>
      </details>
      <p v-if="queueError" class="error-text" role="alert">
        {{ queueError }}
        <template v-if="rows.length">{{ t('Showing the last loaded checkouts.', 'Les dernières sessions chargées restent affichées.') }}</template>
      </p>
      <p v-else-if="queueBusy" role="status">{{ t('Loading checkouts…', 'Chargement des sessions de paiement…') }}</p>
      <p v-else-if="queueLoaded && !rows.length" role="status">{{ t('No checkouts recorded.', 'Aucune session de paiement enregistrée.') }}</p>
      <div v-if="rows.length" class="table" role="table" :aria-label="t('Recent checkouts', 'Sessions de paiement récentes')">
        <div class="table-row table-head" role="row">
          <span role="columnheader">{{ t('Checkout', 'Session de paiement') }}</span>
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
