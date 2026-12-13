<script setup lang="ts">
import { computed } from 'vue'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'

type RecordData = Record<string, unknown>
type Label = readonly [english: string, french: string]

const props = defineProps<{ record: RecordData }>()
const orderStatuses: Record<string, Label> = {
  ACCEPTED_FOR_FULFILLMENT: ['Accepted for fulfillment', 'Acceptée pour préparation'],
  DELIVERED: ['Delivered', 'Livrée'],
  CANCELLED: ['Cancelled', 'Annulée'],
  RETURN_REQUESTED: ['Return requested', 'Retour demandé'],
  REFUNDED: ['Refunded', 'Remboursée'],
}
const paymentStatuses: Record<string, Label> = {
  PENDING: ['Pending', 'En attente'],
  VALIDATED: ['Payment verified', 'Paiement vérifié'],
  FAILED: ['Payment failed', 'Paiement échoué'],
  CANCELLED: ['Payment cancelled', 'Paiement annulé'],
  BLOCKED_BY_POLICY: ['Payment blocked', 'Paiement bloqué'],
}
const routes: Record<string, Label> = {
  FAST_DELIVERY: ['Express delivery', 'Livraison express'],
  GROUPED_SEQUO: ['Grouped delivery', 'Livraison groupée'],
  PICKUP: ['Pickup', 'Retrait'],
  POINT_DE_RELAI: ['Relay point', 'Point relais'],
}
const serviceLevels: Record<string, Label> = {
  REGULAR: ['Regular', 'Standard'],
  PRIME_MONTHLY: ['Monthly Prime', 'Prime mensuel'],
  PRIME_MULTI_YEAR: ['Multi-year Prime', 'Prime pluriannuel'],
}
const priorities: Record<string, Label> = {
  STANDARD: ['Standard', 'Standard'],
  PRIME: ['Prime', 'Prime'],
}
const providers: Record<string, Label> = {
  YAS_TOGO: ['Mixx by Yas', 'Mixx by Yas'],
  MOOV_AFRICA: ['Moov Money Flooz', 'Moov Money Flooz'],
  KKIAPAY: ['KKiaPay', 'KKiaPay'],
}
const categories: Record<string, Label> = {
  FOOD: ['Food', 'Alimentation'],
  PERISHABLE: ['Perishable', 'Périssable'],
  SENSITIVE: ['Sensitive', 'Sensible'],
  GENERAL_GOODS: ['General goods', 'Articles courants'],
  GENERIC_SEALED_ITEM: ['Sealed item', 'Article scellé'],
}
const historyEvents: Record<string, Label> = {
  ACCEPTED_FOR_FULFILLMENT: orderStatuses.ACCEPTED_FOR_FULFILLMENT!,
  DELIVERED: orderStatuses.DELIVERED!,
  MERCHANT_RESPONSE_EXPIRED: ['Merchant response deadline expired', 'Délai de réponse du commerçant dépassé'],
  MERCHANT_RESPONSE_REJECTED: ['Merchant declined the order', 'Commande refusée par le commerçant'],
  MERCHANT_CANCELLED_ORDER: ['Merchant cancelled the order', 'Commande annulée par le commerçant'],
  MERCHANT_CANCELLATION_REVIEW_REQUESTED: ['Merchant cancellation sent for review', 'Annulation du commerçant à examiner'],
  RETURN_WINDOW_OPENED: ['Return window opened', 'Délai de retour ouvert'],
}
const eventSources: Record<string, Label> = {
  CHECKOUT: ['Checkout', 'Commande client'],
  DELIVERY_MISSION: ['Delivery', 'Livraison'],
  CUSTOMER_PICKUP: ['Customer pickup', 'Retrait par le client'],
  MERCHANT_SUB_ORDER: ['Merchant order', 'Commande commerçant'],
  MERCHANT_CANCELLATION: ['Merchant cancellation', 'Annulation commerçant'],
}
const customerMessages: Record<string, Label> = {
  'Paid, waiting for seller preparation': ['Paid, waiting for seller preparation', 'Payée, en attente de préparation par le commerçant'],
  'Paid, waiting for Sequo consolidation': ['Paid, waiting for Sequo consolidation', 'Payée, en attente de regroupement par Sequo'],
  'Paid, waiting for pickup readiness': ['Paid, waiting for pickup readiness', 'Payée, en attente de mise à disposition pour le retrait'],
  'Paid, waiting for Point de Relai routing': ['Paid, waiting to be routed to the relay point', 'Payée, en attente d’acheminement vers le point relais'],
  'Awaiting SEQUO consolidation': ['Awaiting Sequo consolidation', 'En attente de regroupement par Sequo'],
  'Cancelled by the merchant.': ['Cancelled by the merchant.', 'Annulée par le commerçant.'],
  'SEQUO is reviewing this order.': ['Sequo is reviewing this order.', 'Sequo examine cette commande.'],
  'SEQUO is reviewing a merchant cancellation request.': ['Sequo is reviewing a merchant cancellation request.', 'Sequo examine une demande d’annulation du commerçant.'],
  'Merchant confirmation expired; SEQUO review is required. Payment remains verified; no refund has been executed.': [
    'The merchant did not confirm in time. Sequo must review the order. Payment is still verified. No refund has been issued.',
    'Le commerçant n’a pas confirmé à temps. Sequo doit examiner la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Merchant confirmation was refused; SEQUO review is required. Payment remains verified; no refund has been executed.': [
    'The merchant declined confirmation. Sequo must review the order. Payment is still verified. No refund has been issued.',
    'Le commerçant a refusé la confirmation. Sequo doit examiner la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Cancelled: merchant confirmation expired. Payment remains verified; no refund has been executed.': [
    'The merchant did not confirm in time. Payment is still verified. No refund has been issued.',
    'Le commerçant n’a pas confirmé à temps. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Cancelled: merchant declined confirmation. Payment remains verified; no refund has been executed.': [
    'The merchant declined the order. Payment is still verified. No refund has been issued.',
    'Le commerçant a refusé la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
}

function object(value: unknown): RecordData | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : undefined
}

function records(value: unknown): RecordData[] {
  return Array.isArray(value) ? value.map(object).filter(item => item !== undefined) : []
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function available(value: unknown): string {
  return string(value) || t('Unavailable', 'Indisponible')
}

function label(value: unknown, labels: Record<string, Label>): string {
  const name = string(value)
  if (!name) return t('Unavailable', 'Indisponible')
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
  const translated = labels[words.replaceAll(' ', '_').toUpperCase()]
  return translated ? t(...translated) : words[0]!.toUpperCase() + words.slice(1).toLowerCase()
}

function money(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${value.toLocaleString(adminLanguage.value === 'fr' ? 'fr-FR' : 'en-US')} CFA`
    : t('Unavailable', 'Indisponible')
}

function date(value: unknown): string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? formatAdminDateTime(value)
    : t('Date unavailable', 'Date indisponible')
}

function coordinates(destination: RecordData): string {
  return typeof destination.latitude === 'number' && typeof destination.longitude === 'number'
    ? `${destination.latitude}, ${destination.longitude}`
    : ''
}

function options(line: RecordData): string {
  const optionLabel = string(line.optionLabel)
  if (optionLabel) return optionLabel
  if (line.selections === null || line.selections === undefined) return t('Options unavailable', 'Options indisponibles')
  if (records(line.selections).length) return t('Option details unavailable', 'Détail des options indisponible')
  return t('No options', 'Aucune option')
}

const order = computed(() => object(props.record.order) ?? {})
const orderReference = computed(() => referenceText(order.value, 'id', ''))
const customerReference = computed(() => referenceText(order.value, 'customerId', '') || '—')
const lines = computed(() => records(props.record.lines))
const history = computed(() => records(props.record.history).reverse())
const home = computed(() => object(props.record.homeDestination))
const relay = computed(() => object(props.record.relayDestination))
const snapshotUnavailable = computed(() => props.record.snapshotState === 'UNAVAILABLE_LEGACY')
const orderNote = computed(() => {
  const message = string(order.value.customerFacingStatus)
  if (!message || message.toUpperCase().replaceAll(' ', '_') === order.value.orderStatus) return ''
  return Object.hasOwn(customerMessages, message) ? t(...customerMessages[message]!) : message
})
</script>

<template>
  <section class="order-details" :aria-label="t('Order information', 'Informations de la commande')">
    <header class="order-summary-header">
      <h3>{{ [t('Order', 'Commande'), orderReference].filter(value => value && value !== '—').join(' ') }}</h3>
      <span class="order-state" :class="{ 'order-state--cancelled': order.orderStatus === 'CANCELLED' }">
        {{ label(order.orderStatus, orderStatuses) }}
      </span>
    </header>
    <p v-if="orderNote" class="order-note">{{ orderNote }}</p>

    <div class="order-facts">
      <section>
        <h4>{{ t('Summary', 'Récapitulatif') }}</h4>
        <dl>
          <div><dt>{{ t('Customer reference', 'Référence client') }}</dt><dd>{{ customerReference }}</dd></div>
          <div><dt>{{ t('Service', 'Service') }}</dt><dd>{{ label(order.serviceLevel, serviceLevels) }}</dd></div>
          <div><dt>{{ t('Fulfillment priority', 'Priorité de traitement') }}</dt><dd>{{ label(order.fulfillmentPriority, priorities) }}</dd></div>
          <div><dt>{{ t('Created', 'Créée le') }}</dt><dd>{{ date(order.createdAt) }}</dd></div>
          <div><dt>{{ t('Last updated', 'Dernière mise à jour') }}</dt><dd>{{ date(order.updatedAt) }}</dd></div>
        </dl>
      </section>
      <section>
        <h4>{{ t('Payment', 'Paiement') }}</h4>
        <dl>
          <div><dt>{{ t('Status', 'État') }}</dt><dd>{{ label(order.paymentStatus, paymentStatuses) }}</dd></div>
          <div><dt>{{ t('Provider', 'Prestataire') }}</dt><dd>{{ label(order.paymentProvider, providers) }}</dd></div>
          <div><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(order.itemSubtotalCfa) }}</dd></div>
          <div><dt>{{ t('Delivery fee', 'Frais de livraison') }}</dt><dd>{{ money(order.deliveryFeeCfa) }}</dd></div>
          <div class="order-total"><dt>{{ t('Total', 'Total') }}</dt><dd>{{ money(order.totalCfa) }}</dd></div>
        </dl>
      </section>
      <section>
        <h4>{{ t('Destination', 'Destination') }}</h4>
        <p>{{ label(order.route, routes) }}</p>
        <p v-if="!home && !relay" class="order-quiet">
          {{ snapshotUnavailable
            ? t('The saved destination is unavailable for this older order.', 'La destination enregistrée est indisponible pour cette ancienne commande.')
            : t('No destination recorded.', 'Aucune destination enregistrée.') }}
        </p>
        <div v-if="relay" class="order-destination">
          <strong>{{ available(relay.name) }}</strong>
          <span v-if="relay.city || relay.neighborhood">{{ [relay.neighborhood, relay.city].filter(Boolean).join(', ') }}</span>
          <span v-if="relay.landmark">{{ relay.landmark }}</span>
          <span v-if="coordinates(relay)" class="order-quiet">{{ coordinates(relay) }}</span>
        </div>
        <div v-if="home" class="order-destination">
          <strong>{{ available(home.label) }}</strong>
          <span v-if="home.recipientName">{{ home.recipientName }}</span>
          <span v-if="home.phoneNumber">{{ home.phoneNumber }}</span>
          <span v-if="home.area || home.city">{{ [home.area, home.city].filter(Boolean).join(', ') }}</span>
          <span v-if="home.streetHint">{{ home.streetHint }}</span>
          <span v-if="coordinates(home)" class="order-quiet">{{ coordinates(home) }}</span>
        </div>
      </section>
    </div>

    <section class="order-section">
      <h4>{{ t('Items', 'Articles') }}</h4>
      <p v-if="!lines.length" class="order-quiet">{{ t('No items recorded.', 'Aucun article enregistré.') }}</p>
      <div v-else class="resource-table-wrap">
        <table class="resource-table order-items" :aria-label="t('Order items', 'Articles de la commande')">
          <thead>
            <tr>
              <th scope="col">{{ t('Product', 'Produit') }}</th>
              <th scope="col">{{ t('Merchant', 'Commerçant') }}</th>
              <th scope="col">{{ t('Quantity', 'Quantité') }}</th>
              <th scope="col">{{ t('Unit price', 'Prix unitaire') }}</th>
              <th scope="col">{{ t('Line total', 'Total de la ligne') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(line, index) in lines" :key="String(line.id ?? index)">
              <td>
                <strong>{{ available(line.productName) }}</strong>
                <small>{{ options(line) }}</small>
                <small>{{ [referenceText(line, 'productId', ''), label(line.category, categories)].filter(Boolean).join(' · ') }}</small>
              </td>
              <td>
                <span>{{ available(line.sellerName) }}</span>
                <small v-if="referenceText(line, 'sellerId', '')">{{ referenceText(line, 'sellerId', '') }}</small>
              </td>
              <td class="order-number">{{ typeof line.quantity === 'number' ? line.quantity : '—' }}</td>
              <td class="order-number">
                {{ money(line.effectiveUnitPriceCfa ?? line.unitPriceCfa) }}
                <small v-if="typeof line.unitPriceCfa === 'number' && typeof line.effectiveUnitPriceCfa === 'number' && line.unitPriceCfa !== line.effectiveUnitPriceCfa">
                  {{ t('Original price', 'Prix initial') }} {{ money(line.unitPriceCfa) }}
                </small>
              </td>
              <td class="order-number"><strong>{{ money(line.lineTotalCfa) }}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="order-section">
      <h4>{{ t('History', 'Historique') }}</h4>
      <p v-if="!history.length" class="order-quiet">{{ t('No events recorded.', 'Aucun événement enregistré.') }}</p>
      <ol v-else class="order-timeline">
        <li v-for="(event, index) in history" :key="String(event.id ?? index)">
          <strong>{{ label(event.eventType, historyEvents) }}</strong>
          <span class="order-event-meta">
            <time :datetime="string(event.createdAt) || undefined">{{ date(event.createdAt) }}</time>
            <span v-if="event.sourceType">{{ label(event.sourceType, eventSources) }}</span>
            <span v-if="referenceText(event, 'actorUserId', '') && referenceText(event, 'actorUserId', '') !== '—'">
              {{ t('Actor', 'Intervenant') }} {{ referenceText(event, 'actorUserId', '') }}
            </span>
          </span>
        </li>
      </ol>
    </section>
  </section>
</template>

<style scoped>
.order-details { min-width: 0; border-top: 1px solid var(--line); padding-top: 16px; }
.order-summary-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.order-summary-header h3 { margin: 0; font-size: 19px; }
.order-state { background: var(--surface-soft); border: 1px solid var(--line); border-radius: 4px; padding: 3px 8px; font-size: 12px; font-weight: 650; }
.order-state--cancelled { color: var(--red); }
.order-note { margin: 8px 0 0; color: var(--ink-soft); }
.order-facts { margin-top: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 16px; }
.order-facts section { min-width: 0; border: 1px solid var(--line); border-radius: 4px; padding: 14px; overflow-wrap: anywhere; }
.order-facts h4, .order-section h4 { margin: 0 0 10px; font-size: 14px; }
.order-facts p { margin: 0 0 7px; }
.order-facts dl { margin: 0; }
.order-facts dl > div { display: flex; justify-content: space-between; gap: 8px 14px; padding: 5px 0; border: 0; }
.order-facts dt { color: var(--muted); }
.order-facts dd { margin: 0; text-align: end; color: var(--ink); }
.order-facts .order-total { margin-top: 4px; padding-top: 8px; border-top: 1px solid var(--line); font-weight: 650; }
.order-destination { display: grid; gap: 4px; margin-top: 8px; }
.order-section { margin-top: 20px; }
.order-items td { vertical-align: top; }
.order-items small { display: block; color: var(--muted); margin-top: 4px; }
.order-number { font-variant-numeric: tabular-nums; white-space: nowrap; }
.order-quiet, .order-event-meta { color: var(--muted); font-size: 12px; }
.order-timeline { margin: 0; padding: 0; list-style: none; }
.order-timeline li { padding: 8px 12px; margin-bottom: 4px; border-left: 2px solid var(--line); }
.order-event-meta { display: flex; flex-wrap: wrap; gap: 3px 12px; margin-top: 3px; }
</style>
