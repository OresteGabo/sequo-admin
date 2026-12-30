<script setup lang="ts">
import CopyableReference from './CopyableReference.vue'
import AdminIcon from './AdminIcon.vue'
import OrderCancellationReviews from './OrderCancellationReviews.vue'
import { computed, ref, useId, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { formatAdminCode } from './adminControlCopy'
import { merchantCancellationReviewMessage, orderStatusMessage } from './orderStatusCopy'

type RecordData = Record<string, unknown>
type Label = readonly [english: string, french: string]

const props = defineProps<{
  record: RecordData
  request: AdminControlRequest
  canReadCancellation: boolean
  canDecideCancellation: boolean
  refreshing: boolean
  refreshFailed: boolean
  lastReadTime: string
}>()
const emit = defineEmits<{ refresh: []; reviewCancellation: [operationId: string] }>()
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
  const key = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toUpperCase()
  return Object.hasOwn(labels, key) ? t(...labels[key]!) : formatAdminCode(name, adminLanguage.value)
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
function visibleReference(row: RecordData, field: string): string {
  const reference = referenceText(row, field, '')
  return reference === '—' ? '' : reference
}

const customerReference = computed(() => visibleReference(order.value, 'customerId') || '—')
const lines = computed(() => records(props.record.lines))
const history = computed(() => records(props.record.history).reverse())
const home = computed(() => object(props.record.homeDestination))
const relay = computed(() => object(props.record.relayDestination))
const snapshotUnavailable = computed(() => props.record.snapshotState === 'UNAVAILABLE_LEGACY')
const cancellationReviews = ref<InstanceType<typeof OrderCancellationReviews>>()
const orderNote = computed(() => {
  if (props.canReadCancellation && cancellationReviews.value?.hasOpenReviews &&
      string(order.value.customerFacingStatus) === merchantCancellationReviewMessage) return ''
  return orderStatusMessage(order.value.customerFacingStatus, order.value.orderStatus)
})
const orderId = computed(() => string(order.value.id))
const orderStatusKey = computed(() => string(order.value.orderStatus).toUpperCase())
const paymentVerified = computed(() => string(order.value.paymentStatus).toUpperCase() === 'VALIDATED')
const orderComplete = computed(() => ['ACCEPTED_FOR_FULFILLMENT', 'DELIVERED'].includes(orderStatusKey.value))

const tabs = [
  { id: 'overview', name: ['Overview', 'Vue d’ensemble'] },
  { id: 'items', name: ['Items', 'Articles'] },
  { id: 'payment', name: ['Payment & billing', 'Paiement et facturation'] },
  { id: 'delivery', name: ['Delivery', 'Livraison'] },
  { id: 'history', name: ['History', 'Historique'] },
] as const
type OrderTab = typeof tabs[number]['id']
const tabPrefix = useId()
const activeTab = ref<OrderTab>('overview')
const query = ref('')
const tabList = ref<HTMLElement>()
const tabId = (tab: OrderTab) => `${tabPrefix}-${tab}`
const tabPanelId = `${tabPrefix}-panel`
const matches = (values: string[]) => !query.value.trim() || values.join(' ').toLocaleLowerCase(adminLanguage.value)
  .includes(query.value.trim().toLocaleLowerCase(adminLanguage.value))
const visibleLines = computed(() => lines.value.filter(line => matches([
  string(line.productName), string(line.sellerName), options(line), visibleReference(line, 'productId'),
  visibleReference(line, 'sellerId'), label(line.category, categories),
])))
const visibleHistory = computed(() => history.value.filter(event => matches([
  label(event.eventType, historyEvents), event.sourceType ? label(event.sourceType, eventSources) : '',
  visibleReference(event, 'actorUserId'), date(event.createdAt),
])))
const canSearch = computed(() => ['overview', 'items', 'history'].includes(activeTab.value))

watch(orderId, () => {
  activeTab.value = 'overview'
  query.value = ''
})

function tabCount(id: OrderTab): number | undefined {
  if (id === 'items') return lines.value.length
  if (id === 'history') return history.value.length
}

function show(id: OrderTab): boolean {
  return activeTab.value === 'overview' || activeTab.value === id
}

function moveTabs(event: KeyboardEvent) {
  const index = tabs.findIndex(tab => tab.id === activeTab.value)
  const target = event.key === 'Home' ? 0
    : event.key === 'End' ? tabs.length - 1
    : event.key === 'ArrowRight' ? (index + 1) % tabs.length
    : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : -1
  const tab = tabs[target]
  if (!tab) return
  event.preventDefault()
  activeTab.value = tab.id
  tabList.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus()
}
</script>

<template>
  <section class="order-details" :aria-label="t('Order information', 'Informations de la commande')">
    <header class="order-heading">
      <div class="order-heading-row">
        <div class="order-heading-main">
          <div class="order-title-row">
            <h2>
              {{ t('Order', 'Commande') }}
              <CopyableReference v-if="orderReference && orderReference !== '—'" plain :reference="orderReference"
                :label="t('Copy order reference', 'Copier la référence de la commande')" />
            </h2>
            <span class="order-state" :class="{ 'order-state--positive': orderComplete, 'order-state--cancelled': orderStatusKey === 'CANCELLED' }">
              <AdminIcon v-if="orderComplete" name="check_circle" :size="13" />
              {{ label(order.orderStatus, orderStatuses) }}
            </span>
          </div>
          <div class="order-heading-meta">
            <span v-if="order.createdAt" class="order-created">
              {{ t('Placed', 'Passée le') }} <time :datetime="string(order.createdAt)">{{ date(order.createdAt) }}</time>
            </span>
            <span v-if="refreshFailed" role="status">
              {{ t('Refresh failed. Showing last loaded data.', 'Échec de l’actualisation. Affichage des dernières données chargées.') }}
            </span>
            <span v-else-if="lastReadTime">{{ t('Updated', 'Mis à jour à') }} {{ lastReadTime }}</span>
          </div>
          <p v-if="orderNote" class="order-note">{{ orderNote }}</p>
          <div class="order-heading-actions">
            <button class="secondary order-refresh-button" type="button" :disabled="refreshing" @click="emit('refresh')">
              <AdminIcon name="refresh" :size="15" :class="{ spinning: refreshing }" />{{ t('Refresh', 'Actualiser') }}
            </button>
            <slot name="lookup" />
          </div>
        </div>
        <OrderCancellationReviews v-if="canReadCancellation" ref="cancellationReviews" class="order-heading-review" :order-id="orderId"
          :events="history" :request="request" :can-decide="canDecideCancellation" @review="emit('reviewCancellation', $event)" />
      </div>
    </header>

    <div class="order-toolbar">
      <div ref="tabList" class="order-tabs" role="tablist" :aria-label="t('Order sections', 'Sections de la commande')" @keydown="moveTabs">
        <button v-for="tab in tabs" :id="tabId(tab.id)" :key="tab.id" type="button" role="tab"
          :aria-controls="tabPanelId" :aria-selected="activeTab === tab.id" :tabindex="activeTab === tab.id ? 0 : -1"
          @click="activeTab = tab.id">
          {{ t(tab.name[0], tab.name[1]) }}<template v-if="tabCount(tab.id) !== undefined"> ({{ tabCount(tab.id) }})</template>
        </button>
      </div>
      <label v-if="canSearch && (lines.length || history.length)" class="search-field order-search">
        <AdminIcon name="search" :size="15" />
        <input v-model="query" type="search" :aria-label="t('Find an item or event', 'Rechercher un article ou un événement')"
          :placeholder="t('Find an item or event…', 'Rechercher un article ou un événement…')" />
      </label>
    </div>

    <div :id="tabPanelId" class="order-tab-content" role="tabpanel" :aria-labelledby="tabId(activeTab)" tabindex="0">
      <div v-if="show('payment') || show('delivery')" class="order-facts" :class="{ 'order-facts--overview': activeTab === 'overview' }">
        <section v-if="activeTab === 'overview'" class="order-card">
          <h3>{{ t('Summary', 'Récapitulatif') }}</h3>
          <dl>
            <div>
              <dt>{{ t('Customer reference', 'Référence client') }}</dt>
              <dd><CopyableReference plain :reference="customerReference" :label="t('Copy customer reference', 'Copier la référence client')" /></dd>
            </div>
            <div><dt>{{ t('Service', 'Service') }}</dt><dd>{{ label(order.serviceLevel, serviceLevels) }}</dd></div>
            <div><dt>{{ t('Fulfillment priority', 'Priorité de traitement') }}</dt><dd>{{ label(order.fulfillmentPriority, priorities) }}</dd></div>
            <div><dt>{{ t('Created', 'Créée le') }}</dt><dd>{{ date(order.createdAt) }}</dd></div>
            <div><dt>{{ t('Last updated', 'Dernière mise à jour') }}</dt><dd>{{ date(order.updatedAt) }}</dd></div>
          </dl>
        </section>

        <section v-if="show('payment')" class="order-card">
          <h3>{{ t('Payment', 'Paiement') }}</h3>
          <dl>
            <div>
              <dt>{{ t('Status', 'État') }}</dt>
              <dd :class="{ 'payment-verified': paymentVerified }">
                <span v-if="paymentVerified" class="payment-dot" aria-hidden="true" />
                {{ label(order.paymentStatus, paymentStatuses) }}
              </dd>
            </div>
            <div><dt>{{ t('Provider', 'Prestataire') }}</dt><dd>{{ label(order.paymentProvider, providers) }}</dd></div>
            <div><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(order.itemSubtotalCfa) }}</dd></div>
            <div><dt>{{ t('Delivery fee', 'Frais de livraison') }}</dt><dd>{{ money(order.deliveryFeeCfa) }}</dd></div>
            <div class="order-total"><dt>{{ t('Total', 'Total') }}</dt><dd>{{ money(order.totalCfa) }}</dd></div>
          </dl>
        </section>

        <section v-if="show('delivery')" class="order-card order-destination-card">
          <h3>{{ t('Destination', 'Destination') }}</h3>
          <p class="order-route">{{ label(order.route, routes) }}</p>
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
            <CopyableReference v-if="string(home.phoneNumber)" plain :reference="string(home.phoneNumber)"
              :label="t('Copy recipient phone number', 'Copier le numéro du destinataire')" />
            <span v-if="home.area || home.city">{{ [home.area, home.city].filter(Boolean).join(', ') }}</span>
            <span v-if="home.streetHint">{{ home.streetHint }}</span>
            <span v-if="coordinates(home)" class="order-quiet">{{ coordinates(home) }}</span>
          </div>
        </section>
      </div>

      <section v-if="show('items')" class="order-card order-list-card">
        <header class="order-card-header"><h3>{{ t('Items', 'Articles') }} ({{ lines.length }})</h3></header>
        <p v-if="!visibleLines.length" class="order-empty">
          {{ lines.length ? t('No items match your search.', 'Aucun article ne correspond à la recherche.')
            : t('No items recorded.', 'Aucun article enregistré.') }}
        </p>
        <div v-else class="resource-table-wrap" role="region" :aria-label="t('Items table', 'Tableau des articles')" tabindex="0">
          <table class="resource-table order-items" :aria-label="t('Order items', 'Articles de la commande')">
            <thead>
              <tr>
                <th scope="col">{{ t('Product', 'Produit') }}</th>
                <th scope="col">{{ t('Merchant', 'Commerçant') }}</th>
                <th scope="col" class="order-number">{{ t('Qty', 'Qté') }}</th>
                <th scope="col" class="order-number">{{ t('Unit price', 'Prix unitaire') }}</th>
                <th scope="col" class="order-number">{{ t('Line total', 'Total de la ligne') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(line, index) in visibleLines" :key="String(line.id ?? index)">
                <td>
                  <div class="order-item">
                    <span class="order-item-icon"><AdminIcon name="inventory_2" :size="16" /></span>
                    <div class="order-item-name">
                      <strong>{{ available(line.productName) }}</strong>
                      <small>{{ [options(line), visibleReference(line, 'productId'), label(line.category, categories)].filter(Boolean).join(' · ') }}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <span>{{ available(line.sellerName) }}</span>
                  <small v-if="visibleReference(line, 'sellerId')">{{ visibleReference(line, 'sellerId') }}</small>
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

      <section v-if="show('history')" class="order-card order-list-card">
        <header class="order-card-header"><h3>{{ t('Order history', 'Historique de la commande') }}</h3></header>
        <p v-if="!visibleHistory.length" class="order-empty">
          {{ history.length ? t('No events match your search.', 'Aucun événement ne correspond à la recherche.')
            : t('No events recorded.', 'Aucun événement enregistré.') }}
        </p>
        <ol v-else class="order-timeline">
          <li v-for="(event, index) in visibleHistory" :key="String(event.id ?? index)"
            :class="{ 'order-event--positive': ['ACCEPTED_FOR_FULFILLMENT', 'DELIVERED'].includes(string(event.eventType)) }">
            <strong>{{ label(event.eventType, historyEvents) }}</strong>
            <span class="order-event-meta">
              <time :datetime="string(event.createdAt) || undefined">{{ date(event.createdAt) }}</time>
              <span v-if="event.sourceType">{{ label(event.sourceType, eventSources) }}</span>
              <span v-if="visibleReference(event, 'actorUserId')">
                {{ t('Actor', 'Intervenant') }} {{ visibleReference(event, 'actorUserId') }}
              </span>
            </span>
          </li>
        </ol>
      </section>
    </div>
  </section>
</template>

<style scoped>
.order-details { min-width: 0; container-type: inline-size; }
.order-heading {
  position: relative;
  padding: clamp(12px, 2cqw, 18px);
  border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius);
  background: var(--surface);
  box-shadow: var(--dispatch-card-shadow);
}
.order-heading-row { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 12px 18px; }
.order-heading-main { display: grid; gap: 6px; min-width: 0; }
@container (min-width: 740px) {
  .order-heading-row:has(> .order-heading-review) { grid-template-columns: minmax(0, 1fr) minmax(290px, 36%); }
}
.order-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 12px; }
.order-title-row h2 { margin: 0; color: var(--ink); font-size: clamp(20px, 3cqw, 27px); letter-spacing: -.025em; font-weight: 720; }
.order-state {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px;
  background: var(--surface-soft); color: var(--ink-soft); font-size: 11px; font-weight: 660;
}
.order-state--positive { background: #e8f1e9; border-color: #d3e2d5; color: #355b42; }
.order-state--cancelled { background: #fbefed; border-color: #efdbd8; color: #8d3430; }
.order-heading-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 9px; color: var(--muted); font-size: 12px; }
.order-heading-meta > :not(:first-child)::before { content: "·"; margin-inline-end: 9px; }
.order-note { margin: 1px 0 0; color: var(--ink-soft); font-size: 13px; overflow-wrap: anywhere; }
.order-heading-actions { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 7px; margin-block-start: 4px; }
.order-refresh-button.secondary { min-height: 34px; padding: 5px 9px; font-size: 12px; }
.order-toolbar {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 7px 16px;
  margin-top: 10px; border-bottom: 1px solid var(--line-strong);
}
.order-tabs { display: flex; min-width: 0; max-width: 100%; gap: 3px 7px; overflow-x: auto; }
.order-tabs button {
  flex: 0 0 auto; min-height: 40px; padding: 6px 10px;
  background: transparent; border: 0; border-bottom: 2px solid transparent;
  border-radius: 0; color: var(--muted); font: inherit; white-space: nowrap; cursor: pointer;
}
.order-tabs button:hover { color: var(--ink); }
.order-tabs button:focus-visible { outline-offset: -3px; }
.order-tabs button[aria-selected="true"] { border-bottom-color: var(--ink); color: var(--ink); font-weight: 700; }
.order-search { width: min(100%, 220px); margin-block: 4px 6px; }
.order-search input { min-width: 0; }
.order-tab-content { display: grid; gap: 14px; padding-top: 14px; }
.order-facts { display: grid; gap: 12px; }
.order-facts--overview { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.order-facts:not(.order-facts--overview) { grid-template-columns: minmax(0, 560px); }
.order-card {
  min-width: 0; padding: 13px 15px; border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius); background: var(--surface); box-shadow: var(--dispatch-card-shadow); overflow-wrap: anywhere;
}
.order-card h3 { margin: 0 0 8px; color: var(--ink); font-size: 14px; font-weight: 690; }
.order-card dl { margin: 0; }
.order-card dl > div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 8px 12px; align-items: center; padding: 4px 0; border: 0; }
.order-card dt { color: var(--muted); font-size: 12px; }
.order-card dd { margin: 0; color: var(--ink); font-size: 12px; text-align: end; font-variant-numeric: tabular-nums; }
.order-card dd.payment-verified { color: #355b42; font-weight: 620; }
.payment-dot { display: inline-block; width: 7px; height: 7px; margin-inline-end: 4px; background: #548260; border-radius: 50%; }
.order-card dl .order-total { margin-top: 5px; padding-top: 8px; border-top: 1px solid var(--line); }
.order-total dt, .order-total dd { color: var(--ink); font-size: 14px; font-weight: 700; }
.order-route { margin: 0 0 5px; font-weight: 620; }
.order-destination { display: grid; gap: 2px; justify-items: start; color: var(--ink-soft); font-size: 12px; }
.order-destination strong { font-weight: 660; color: var(--ink); }
.order-destination + .order-destination { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
.order-quiet { color: var(--muted); font-size: 12px; }
.order-destination-card p.order-quiet { margin: 0; }
.order-list-card { padding: 0; }
.order-card-header { display: flex; align-items: center; padding: 10px 15px; }
.order-card-header h3 { margin: 0; }
.order-list-card .resource-table-wrap { border-top: 1px solid var(--line); border-radius: 0 0 8px 8px; }
.order-items { min-width: 530px; }
.order-items td { vertical-align: middle; }
.order-items small { display: block; color: var(--muted); margin-top: 2px; }
.order-item { display: flex; align-items: center; gap: 9px; }
.order-item-icon {
  display: grid; place-items: center; flex: 0 0 30px; width: 30px; height: 30px;
  color: var(--muted); background: var(--surface-soft); border: 1px solid var(--line); border-radius: 6px;
}
.order-item-name { min-width: 0; }
.order-number { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
.order-empty { margin: 0; padding: 0 15px 12px; color: var(--muted); font-size: 12px; }
.order-timeline { margin: 0; padding: 0 15px 12px; list-style: none; }
.order-timeline li { position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding: 4px 0 4px 17px; }
.order-timeline li::before {
  content: ""; position: absolute; inset-block-start: 10px; inset-inline-start: 1px;
  width: 8px; height: 8px; border: 1px solid var(--line-strong); border-radius: 50%; background: var(--surface-soft);
}
.order-timeline li.order-event--positive::before { border-color: #548260; background: #e8f1e9; }
.order-timeline li:not(:last-child)::after {
  content: ""; position: absolute; inset-block-start: 18px; inset-block-end: -10px;
  inset-inline-start: 4.5px; width: 1px; background: var(--line);
}
.order-timeline strong { font-weight: 650; color: var(--ink); }
.order-event-meta { display: inline-flex; flex-wrap: wrap; gap: 2px 8px; color: var(--muted); font-size: 12px; }
.order-event-meta > :not(:first-child)::before { content: "·"; margin-inline-end: 8px; }
@container (max-width: 800px) {
  .order-facts--overview { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .order-facts--overview .order-destination-card { grid-column: 1 / -1; }
}
@container (max-width: 490px) {
  .order-facts--overview, .order-facts:not(.order-facts--overview) { grid-template-columns: minmax(0, 1fr); }
  .order-tabs { flex-wrap: wrap; overflow: visible; }
  .order-search { width: 100%; }
}
</style>
