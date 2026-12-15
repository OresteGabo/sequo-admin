<script setup lang="ts">
import { AdminRequestError, displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from "./adminLocale";
import AdminReferenceInput from './AdminReferenceInput.vue'
import CopyableReference from './CopyableReference.vue'
import PaymentTechnicalDetails from './PaymentTechnicalDetails.vue'
import { formatPaymentCfa, paymentMode, paymentModeLabel, paymentReconciliationLabel, paymentReconciliationReason } from './paymentDisplay'
import { referenceText, referenceField } from "./adminReferences";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { paymentTimeline, readPaymentCheckout, readPaymentCheckoutQueue, type PaymentCheckout, type PaymentInvestigation } from './paymentInvestigationReads'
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
const paymentRows = computed(() => rows.value.map(checkout => ({
  checkout,
  reference: referenceText(checkout, 'checkoutId', ''),
  mode: paymentMode(checkout.paymentReference),
})))
const detailReference = computed(() => referenceText(detail.value?.checkout, 'checkoutId', ''))
const detailMode = computed(() => paymentMode(detail.value?.checkout.paymentReference))
let disposed = false
let generation = 0
let queueReading = false
let detailRefreshing = false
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
function label(value: string | null | undefined) {
  const key = value?.toUpperCase() ?? ''
  return Object.hasOwn(paymentLabels, key) ? t(...paymentLabels[key]!) : t('Unavailable', 'Indisponible')
}
const money = (amount: number, currency?: string | null) => formatPaymentCfa(amount, adminLanguage.value, currency)
const notRecorded = () => t('Not recorded', 'Non enregistré')
const timestamp = (value: string | null | undefined) => value ? formatAdminDateTime(value) : notRecorded()
const message = (caught: unknown) => displayAdminError(caught, t('Payment records could not be read.', 'Impossible de consulter les paiements.'))
async function refreshQueue(quiet = false) {
  if (queueReading) return
  queueReading = true
  if (!quiet) { queueBusy.value = true; queueError.value = null }
  try {
    const read = await readPaymentCheckoutQueue(props.request)
    if (!disposed) { rows.value = read; queueLoaded.value = true; queueError.value = null }
  }
  catch (caught) { if (!disposed) queueError.value = () => message(caught) }
  finally {
    queueReading = false
    if (!disposed && !quiet) queueBusy.value = false
  }
}
async function lookup(id = lookupId.value.trim(), quiet = false) {
  const version = ++generation
  if (quiet) detailRefreshing = true
  else {
    lookupId.value = id
    if (detail.value?.checkout.checkoutId !== id) detail.value = null
    detailError.value = null; failedCheckoutId.value = ''; detailBusy.value = true
  }
  try {
    const read = await readPaymentCheckout(id, props.request)
    if (!disposed && version === generation) {
      detail.value = read
      detailError.value = null; failedCheckoutId.value = ''
      if (!quiet) void nextTick(() => detailHeading.value?.focus())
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
  finally {
    if (quiet) detailRefreshing = false
    else if (!disposed && version === generation) detailBusy.value = false
  }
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
function refreshVisible() {
  if (detailBusy.value || detailRefreshing) return
  const id = detail.value?.checkout.checkoutId
  return id ? lookup(id, true) : refreshQueue(true)
}
defineExpose({ openCheckout: lookup, refreshVisible })
</script>

<template>
  <section class="payment-investigation" :aria-label="t('Payment review', 'Vérification des paiements')">
    <p v-if="detailBusy && !detail" role="status">{{ t('Loading payment session…', 'Chargement de la session…') }}</p>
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
          <h3 ref="detailHeading" tabindex="-1">{{ t('Payment session', 'Session de paiement') }}</h3>
        </div>
        <button type="button" class="secondary" :disabled="detailBusy" @click="lookup(detail.checkout.checkoutId)">{{ t('Refresh payment session', 'Actualiser la session') }}</button>
      </header>
      <dl class="checkout-summary operational-facts">
        <div>
          <dt>{{ t('Payment session reference', 'Référence de la session de paiement') }}</dt>
          <dd>
            <CopyableReference
              v-if="detailReference"
              :reference="detailReference"
              :label="t('Copy payment session reference', 'Copier la référence de la session de paiement')"
            />
            <template v-else>{{ t('Reference unavailable', 'Référence indisponible') }}</template>
          </dd>
        </div>
        <div><dt>{{ t('Status', 'Statut') }}</dt><dd>{{ label(detail.checkout.status) }}</dd></div>
        <div><dt>{{ t('Provider', 'Prestataire') }}</dt><dd>{{ label(detail.checkout.paymentProvider) }}</dd></div>
        <div>
          <dt>{{ t('Amount', 'Montant') }}</dt>
          <dd>{{ money(detail.checkout.amountCfa, detail.checkout.currency) }}</dd>
          <dd v-if="detailMode"><span class="status-pill warning">{{ paymentModeLabel(detailMode, adminLanguage) }}</span></dd>
        </div>
        <div><dt>{{ t('Updated', 'Mis à jour le') }}</dt><dd>{{ timestamp(detail.checkout.updatedAt) }}</dd></div>
        <div>
          <dt>{{ t('Recorded order', 'Commande enregistrée') }}</dt>
          <dd v-if="detail.checkout.orderId">
            <CopyableReference plain :reference="referenceText(detail.checkout, 'orderId', '')"
              :label="t('Copy order reference', 'Copier la référence de la commande')">
              <template #empty>{{ referenceText(detail.checkout, 'orderId') }}</template>
            </CopyableReference>
            <small>{{ label(detail.checkout.orderStatus) }}</small>
            <button type="button" class="secondary" @click="emit('openOrder', detail.checkout.orderId)">{{ t('Open order', 'Ouvrir la commande') }}</button>
          </dd>
          <dd v-else>{{ t('No order linked', 'Aucune commande associée') }}</dd>
        </div>
      </dl>
      <PaymentTechnicalDetails
        :key="detail.checkout.checkoutId"
        :payment-reference="detail.checkout.paymentReference"
        :provider-reference="detail.checkout.providerReference"
      />
      <h4>{{ t('Payment timeline', 'Historique du paiement') }}</h4>
      <p>{{ t('Latest 100 payment updates from the provider.', 'Affiche les 100 dernières mises à jour du prestataire.') }}</p>
      <p v-if="!detail.events.length">{{ t('No updates from the provider.', 'Aucune mise à jour du prestataire.') }}</p>
      <ol class="payment-timeline">
        <li v-for="entry in timeline" :key="entry.kind === 'callback' ? entry.event.id : entry.kind">
          <div class="checkout-event-heading">
            <strong v-if="entry.kind === 'created'">{{ t('Payment session opened', 'Session de paiement créée') }}</strong>
            <strong v-else-if="entry.kind === 'callback'">{{ paymentReconciliationLabel(entry.event.reconciliationStatus, adminLanguage) }}</strong>
            <strong v-else>{{ t('Payment session closed', 'Session de paiement clôturée') }}</strong>
            <time :datetime="entry.at">{{ timestamp(entry.at) }}</time>
          </div>
          <template v-if="entry.kind === 'callback'">
            <dl class="operational-facts">
              <div><dt>{{ t('Provider status', 'Statut du prestataire') }}</dt><dd>{{ label(entry.event.status) }}</dd></div>
              <div><dt>{{ t('Reported amount', 'Montant déclaré') }}</dt><dd>{{ money(entry.event.amountCfa) }}</dd></div>
              <div><dt>{{ t('Provider', 'Prestataire') }}</dt><dd>{{ label(entry.event.provider) }}</dd></div>
              <div v-if="entry.event.occurredAt && entry.event.occurredAt !== entry.at">
                <dt>{{ t('Reported at', 'Heure déclarée') }}</dt><dd>{{ timestamp(entry.event.occurredAt) }}</dd>
              </div>
              <div v-if="entry.event.reconciledAt"><dt>{{ t('Reconciled at', 'Heure de rapprochement') }}</dt><dd>{{ timestamp(entry.event.reconciledAt) }}</dd></div>
            </dl>
            <p v-if="entry.event.reconciliationReason"><strong>{{ t('Reason', 'Motif') }}</strong> {{ paymentReconciliationReason(entry.event.reconciliationReason, adminLanguage) }}</p>
            <PaymentTechnicalDetails
              :payment-reference="entry.event.paymentReference !== detail.checkout.paymentReference ? entry.event.paymentReference : undefined"
              :provider-reference="entry.event.providerReference !== detail.checkout.providerReference ? entry.event.providerReference : undefined"
              :event-id="entry.event.eventId"
            />
          </template>
        </li>
      </ol>
    </article>
    <article v-else class="panel">
      <div class="panel-heading">
        <h3 ref="queueHeading" tabindex="-1">{{ t('Recent payment sessions', 'Sessions de paiement récentes') }}</h3>
        <button class="secondary" type="button" :disabled="queueBusy || detailBusy" @click="refreshQueue()">{{ t('Refresh payment sessions', 'Actualiser les sessions de paiement') }}</button>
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
        <div v-for="{ checkout, reference, mode } in paymentRows" :key="checkout.checkoutId" class="table-row" role="row">
          <span class="checkout-reference-cell" role="cell">
            <CopyableReference
              v-if="reference"
              :reference="reference"
              :label="t(`Copy payment session reference ${reference}`, `Copier la référence de la session de paiement ${reference}`)"
            />
            <span v-else>{{ t('Reference unavailable', 'Référence indisponible') }}</span>
            <button
              class="text-button checkout-open"
              type="button"
              :aria-label="reference ? t(`Open payment session ${reference}`, `Ouvrir la session de paiement ${reference}`) : undefined"
              :disabled="detailBusy"
              @click="lookup(checkout.checkoutId)"
            >{{ t('Open session', 'Ouvrir la session') }}</button>
          </span>
          <span role="cell">
            <strong>{{ money(checkout.amountCfa, checkout.currency) }}</strong>
            <small>{{ label(checkout.paymentProvider) }}</small>
            <span v-if="mode" class="checkout-mode"><span class="status-pill warning">{{ paymentModeLabel(mode, adminLanguage) }}</span></span>
          </span>
          <span role="cell">{{ label(checkout.status) }}<small>{{ timestamp(checkout.updatedAt) }}</small></span>
        </div>
      </div>
    </article>
  </section>
</template>

<style scoped>
.checkout-reference-cell { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .75rem; }
.checkout-mode { display: block; margin-top: .25rem; }
.checkout-summary { margin-block: 1.25rem; }
.checkout-summary small, .checkout-summary button { display: block; margin-top: .2rem; }
.checkout-lookup { margin-block: .75rem; }
.checkout-lookup summary { cursor: pointer; font-weight: 600; }
.payment-timeline { display: grid; gap: 1rem; margin: .75rem 0 1.25rem; padding: 0 0 0 1rem; list-style: none; border-inline-start: 2px solid var(--line, #d7dedb); }
.checkout-event-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem 1rem; }
.payment-timeline p { margin: .3rem 0 0; }
input { display: block; width: 100%; box-sizing: border-box; }
li, p, dd, button { overflow-wrap: anywhere; }

</style>
