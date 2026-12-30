<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import { formatAdminCode } from './adminControlCopy'
import { readAdminControl, type AdminControlRequest } from './adminControls'
import { adminLanguage, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { orderStatusMessage } from './orderStatusCopy'
import type { describeOrderSignals, OrderQueueRow } from './orderQueues'

type RecordData = Record<string, unknown>
const props = defineProps<{
  order: OrderQueueRow
  signals: ReturnType<typeof describeOrderSignals>
  request: AdminControlRequest
  active: boolean
  online: boolean
}>()
const emit = defineEmits<{ open: []; close: [] }>()

const snapshot = shallowRef<{ orderId: string; record: RecordData }>()
const loading = ref(false)
const failed = ref(false)
const retry = ref(0)
const details = computed(() => snapshot.value?.orderId === props.order.id ? snapshot.value.record : undefined)
watch([() => props.order.id, () => props.active, () => props.online, retry], async ([orderId, active, online], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  if (snapshot.value?.orderId !== orderId) snapshot.value = undefined
  loading.value = false
  failed.value = false
  if (!active || !online || snapshot.value) return

  loading.value = true
  try {
    const { rows } = await readAdminControl('order-detail', { orderId }, props.request)
    if (current && rows[0]) snapshot.value = { orderId, record: rows[0] }
  } catch {
    if (current) failed.value = true
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })

function object(value: unknown): RecordData | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : undefined
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function money(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString(t('en-US', 'fr-FR')) + ' CFA'
    : '—'
}

const formatCode = (value: string) => value ? formatAdminCode(value, adminLanguage.value) : '—'
const service = computed(() => [...new Set([formatCode(props.order.serviceLevel), formatCode(props.order.fulfillmentPriority)])].join(' · '))
const orderReference = computed(() => referenceText(props.order, 'id', ''))
const customerReference = computed(() => referenceText(props.order, 'customerId'))
const orderNote = computed(() => orderStatusMessage(props.order.customerFacingStatus, props.order.orderStatus))
const dateFormat = computed(() => new Intl.DateTimeFormat(t('en-US', 'fr-FR'), { dateStyle: 'medium', timeStyle: 'short' }))
const placedAt = computed(() => {
  const instant = Date.parse(props.order.createdAt ?? '')
  return Number.isFinite(instant) ? dateFormat.value.format(instant) : ''
})
const tone = computed(() => {
  if (props.order.orderStatus === 'CANCELLED') return 'negative'
  if (props.order.orderStatus === 'DELIVERED') return 'positive'
  return 'neutral'
})
const home = computed(() => object(details.value?.homeDestination))
const relay = computed(() => object(details.value?.relayDestination))
const lines = computed(() => {
  const items = details.value?.lines
  return Array.isArray(items) ? items.map(object).filter(line => line !== undefined) : []
})
const merchants = computed(() => [...new Set(lines.value.map(line => text(line.sellerName)).filter(Boolean))])
const destinationLabel = computed(() => text(relay.value?.name) || text(home.value?.label))
const destinationArea = computed(() => [
  relay.value ? text(relay.value.neighborhood) : text(home.value?.area),
  relay.value ? text(relay.value.city) : text(home.value?.city),
].filter(Boolean).join(', '))
const contact = computed(() => text(home.value?.recipientName))

const body = ref<HTMLElement>()
const content = ref<HTMLElement>()
const scrollable = ref(false)
let observer: ResizeObserver | undefined
function measureBody() {
  const element = body.value
  scrollable.value = !!element && element.scrollHeight - element.clientHeight > 1
}
onMounted(() => {
  measureBody()
  if (typeof ResizeObserver === 'undefined' || !body.value || !content.value) return
  observer = new ResizeObserver(measureBody)
  observer.observe(body.value)
  observer.observe(content.value)
})
onUnmounted(() => observer?.disconnect())
watch(() => props.order.id, () => {
  if (body.value) body.value.scrollTop = 0
}, { flush: 'post' })
</script>

<template>
  <aside class="record-preview record-preview--body-scroll order-quick-view" tabindex="-1"
    :aria-label="t('Order quick view', 'Aperçu de la commande')">
    <header class="order-quick-heading">
      <div class="order-quick-caption">
        <span>{{ t('Quick view', 'Aperçu') }}</span>
        <button type="button" class="icon-button" :aria-label="t('Close order quick view', 'Fermer l’aperçu de la commande')" @click="emit('close')">
          <AdminIcon name="close" :size="16" />
        </button>
      </div>
      <h2>
        {{ t('Order', 'Commande') }}
        <CopyableReference v-if="orderReference && orderReference !== '—'" plain :reference="orderReference"
          :label="t('Copy order reference', 'Copier la référence de la commande')" />
      </h2>
      <div class="order-quick-meta">
        <span class="status-pill" :class="tone">{{ formatCode(order.orderStatus) }}</span>
        <time v-if="placedAt" :datetime="order.createdAt">{{ t('Placed', 'Passée le') }} {{ placedAt }}</time>
      </div>
      <button class="order-quick-open" type="button" @click="emit('open')">
        {{ t('View order details', 'Voir le détail de la commande') }}<AdminIcon name="arrow_forward" :size="15" />
      </button>
    </header>

    <div ref="body" class="record-preview-body order-quick-body" :tabindex="scrollable ? 0 : undefined"
      :role="scrollable ? 'region' : undefined" :aria-label="scrollable ? t('Order recap', 'Récapitulatif de la commande') : undefined">
      <div ref="content" class="order-quick-content">
        <ul v-if="signals.length" class="order-quick-signals">
          <li v-for="signal in signals" :key="signal.key">
            <strong :class="{ 'order-quick-alert': signal.attention }">{{ signal.label }}</strong>
            <time v-if="signal.dateTime" :datetime="signal.dateTime">{{ signal.detailTiming }}</time>
          </li>
        </ul>
        <p v-else-if="orderNote" class="order-quick-note">{{ orderNote }}</p>

        <section>
          <h3>{{ t('Customer & delivery', 'Client et livraison') }}</h3>
          <div class="order-quick-fact">
            <AdminIcon name="person" :size="16" />
            <div>
              <strong>{{ t('Customer reference', 'Référence client') }}</strong>
              <span>{{ customerReference }}</span>
            </div>
          </div>
          <div class="order-quick-fact">
            <AdminIcon name="location_on" :size="16" />
            <div>
              <strong>{{ formatCode(order.route) }}</strong>
              <span v-if="destinationLabel">{{ destinationLabel }}</span>
              <span v-if="destinationArea">{{ destinationArea }}</span>
              <span v-if="contact">{{ t('Recipient', 'Destinataire') }} · {{ contact }}</span>
              <span v-if="details && !destinationLabel && !destinationArea">
                {{ details.snapshotState === 'UNAVAILABLE_LEGACY'
                  ? t('Saved destination unavailable for this older order.', 'Destination enregistrée indisponible pour cette ancienne commande.')
                  : t('No destination recorded.', 'Aucune destination enregistrée.') }}
              </span>
            </div>
          </div>
        </section>

        <section>
          <h3>{{ t('Items', 'Articles') }}<span v-if="lines.length" class="order-quick-count">{{ lines.length }}</span></h3>
          <ul v-if="lines.length" class="order-quick-items">
            <li v-for="(line, index) in lines" :key="text(line.id) || index">
              <span class="order-quick-item-icon"><AdminIcon name="inventory_2" :size="15" /></span>
              <div>
                <strong>{{ text(line.productName) || t('Product name unavailable', 'Nom du produit indisponible') }}</strong>
                <small v-if="text(line.optionLabel)">{{ line.optionLabel }}</small>
                <small v-if="typeof line.quantity === 'number'">{{ t('Qty', 'Qté') }} {{ line.quantity }}</small>
              </div>
              <span class="order-quick-price">{{ money(line.lineTotalCfa) }}</span>
            </li>
          </ul>
          <p v-else-if="loading" class="order-quick-message" role="status">{{ t('Loading saved order details…', 'Chargement du détail enregistré…') }}</p>
          <p v-else-if="details" class="order-quick-message">
            {{ details.snapshotState === 'UNAVAILABLE_LEGACY'
              ? t('Saved items unavailable for this older order.', 'Articles enregistrés indisponibles pour cette ancienne commande.')
              : t('No items recorded.', 'Aucun article enregistré.') }}
          </p>
          <div v-else-if="failed || !online" class="order-quick-message">
            <p role="status">{{ online
              ? t('Could not load saved items and destination.', 'Impossible de charger les articles et la destination enregistrés.')
              : t('Reconnect to load saved items and destination.', 'Reconnectez-vous pour charger les articles et la destination enregistrés.') }}</p>
            <button v-if="online" type="button" class="text-button" @click="retry++">{{ t('Try again', 'Réessayer') }}</button>
          </div>
          <dl class="order-quick-totals">
            <div><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(order.itemSubtotalCfa) }}</dd></div>
            <div><dt>{{ t('Delivery fee', 'Frais de livraison') }}</dt><dd>{{ money(order.deliveryFeeCfa) }}</dd></div>
            <div class="order-quick-total"><dt>{{ t('Total', 'Total') }}</dt><dd>{{ money(order.totalCfa) }}</dd></div>
          </dl>
        </section>

        <section>
          <h3>{{ t('Fulfillment & payment', 'Traitement et paiement') }}</h3>
          <dl>
            <div v-if="merchants.length">
              <dt>{{ merchants.length === 1 ? t('Merchant', 'Commerçant') : t('Merchants', 'Commerçants') }}</dt>
              <dd>{{ merchants.join(' · ') }}</dd>
            </div>
            <div><dt>{{ t('Provider', 'Prestataire') }}</dt><dd>{{ formatCode(order.paymentProvider) }}</dd></div>
            <div><dt>{{ t('Payment status', 'État du paiement') }}</dt><dd>{{ formatCode(order.paymentStatus) }}</dd></div>
            <div><dt>{{ t('Service', 'Service') }}</dt><dd>{{ service }}</dd></div>
          </dl>
        </section>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.order-quick-view {
  border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius);
  background: var(--surface);
  box-shadow: var(--dispatch-card-shadow);
}
.order-quick-heading {
  flex: 0 0 auto;
  padding: 11px 14px 13px;
  border-block-end: 1px solid var(--line);
  background: var(--dispatch-header-wash);
  border-radius: var(--dispatch-card-radius) var(--dispatch-card-radius) 0 0;
}
.order-quick-caption { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.order-quick-caption > span { color: var(--muted); font-size: 11px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.order-quick-caption .icon-button { min-height: 28px; width: 28px; height: 28px; padding: 5px; }
.order-quick-heading h2 { margin: 3px 0 5px; color: var(--ink); font-size: 19px; line-height: 1.3; letter-spacing: -.025em; }
.order-quick-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 8px; color: var(--muted); font-size: 11px; }
.order-quick-meta .status-pill { padding: 1px 6px; font-size: 11px; }
.order-quick-view .order-quick-open {
  justify-content: center;
  gap: 8px;
  min-height: 33px;
  width: 100%;
  margin-top: 11px;
  padding: 5px 10px;
  background: var(--dispatch-selected);
  border-color: var(--line-strong);
  color: var(--ink);
  text-align: start;
}
.order-quick-view .order-quick-open:hover { background: var(--dispatch-row-selected); }
.order-quick-body:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.order-quick-content { padding-inline: 14px; }
.order-quick-content > section { padding-block: 11px; }
.order-quick-content > section + section { border-block-start: 1px solid var(--line); }
.order-quick-content h3 { margin: 0 0 7px; color: var(--ink); font-size: 13px; font-weight: 680; }
.order-quick-fact { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 7px; color: var(--muted); }
.order-quick-fact + .order-quick-fact { margin-top: 7px; }
.order-quick-fact div { display: grid; min-width: 0; gap: 1px; overflow-wrap: anywhere; }
.order-quick-fact strong { color: var(--ink-soft); }
.order-quick-fact, .order-quick-note, .order-quick-message, .order-quick-signals { font-size: 12px; }
.order-quick-note, .order-quick-signals {
  margin: 10px 0 0;
  padding: 6px 8px;
  list-style: none;
  border-inline-start: 2px solid var(--dispatch-row-marker);
  background: var(--dispatch-tint);
}
.order-quick-signals li { display: grid; gap: 1px; }
.order-quick-signals li + li { margin-top: 6px; }
.order-quick-signals time, .order-quick-message { color: var(--muted); }
.order-quick-alert { color: var(--green-dark); }
.order-quick-count {
  margin-inline-start: 6px;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--dispatch-tint);
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 550;
}
.order-quick-items { margin: 0; padding: 0; list-style: none; }
.order-quick-items li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) max-content;
  align-items: start;
  gap: 6px;
  padding-block: 5px;
  color: var(--ink-soft);
  font-size: 12px;
}
.order-quick-items div { min-width: 0; overflow-wrap: anywhere; }
.order-quick-items small { display: block; color: var(--muted); }
.order-quick-item-icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 5px;
  background: var(--dispatch-tint);
}
.order-quick-price { white-space: nowrap; font-variant-numeric: tabular-nums; }
.order-quick-content dl > div {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 8px;
  padding: 2px 0;
  border: 0;
}
.order-quick-content dt { color: var(--muted); }
.order-quick-content dd { color: var(--ink-soft); text-align: end; overflow-wrap: anywhere; }
.order-quick-totals { margin-top: 6px; padding-top: 5px; border-top: 1px dashed var(--line); }
.order-quick-content dl > .order-quick-total { margin-top: 4px; padding-top: 5px; border-top: 1px solid var(--line); font-weight: 700; }
.order-quick-total :is(dt, dd) { color: var(--ink); }
.order-quick-message p { margin: 0; }
.order-quick-message .text-button { padding: 2px 0; }
</style>
