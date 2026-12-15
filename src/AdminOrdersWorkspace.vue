<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { localDeadline, useVisibleDeadline } from './adminVisibleDeadline'
import { orderStatusMessage } from './orderStatusCopy'
import { describeOrderSignals, type OrderQueuePage, type OrderQueueRow, type OrderQueueView } from './orderQueues'
import { revealStackedRecord } from './recordPreview'
import { workspaceText as w } from './workspaceFrench'

const props = defineProps<{ request: AdminControlRequest; active: boolean; online: boolean }>()
const emit = defineEmits<{ openOrder: [order: OrderQueueRow] }>()
const id = useId()
const tabId = (view: OrderQueueView) => id + '-orders-tab-' + view
const panelId = (view: OrderQueueView) => id + '-orders-panel-' + view
const criteria = ref({ view: 'all' as OrderQueueView, page: 0, query: '' })
const search = ref('')
const tabFocus = ref<OrderQueueView>()
const selectedId = ref('')
const data = ref<OrderQueuePage>()
const loadedCriteria = ref<typeof criteria.value>()
const loading = ref(false)
const failure = ref<unknown>()
const nextDeadline = ref<string>()
let loadVersion = 0
let inFlightCriteria: typeof criteria.value | undefined
let reloadAfterRead = false

const currentView = computed(() => criteria.value.view)
const queueTabs = computed(() => [
  { view: 'all', label: t('All orders', 'Toutes les commandes') },
  { view: 'pending', label: t('Pending', 'En cours'), count: data.value?.pendingCount },
  { view: 'attention', label: t('Needs attention', 'À traiter'), count: data.value?.attentionCount },
] as const)
const inactiveTabs = computed(() => queueTabs.value.filter(tab => tab.view !== currentView.value))
const showingPage = computed(() => loadedCriteria.value?.view === currentView.value &&
  loadedCriteria.value.page === criteria.value.page)
const rows = computed(() => showingPage.value ? data.value?.rows ?? [] : [])
const selectedOrder = computed(() => rows.value.find(order => order.id === selectedId.value) ?? rows.value[0])
const rowSignals = computed(() => new Map(rows.value.map(order =>
  [order.id, describeOrderSignals(order.queueSignals, data.value?.evaluatedAt)])))
const selectedSignals = computed(() => selectedOrder.value ? rowSignals.value.get(selectedOrder.value.id) ?? [] : [])
const showingLatestPage = computed(() => showingPage.value && loadedCriteria.value?.query === criteria.value.query)
const stale = computed(() => Boolean(failure.value && showingPage.value))
const pages = computed(() => data.value ? Math.max(1, Math.ceil(data.value.total / data.value.pageSize)) : 1)
const exportRows = computed(() => showingLatestPage.value ? rows.value.map(({ queueSignals: _, ...order }) => order) : [])
const number = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
const emptyMessage = computed(() => {
  if (criteria.value.query) return t('No orders match that reference.', 'Aucune commande ne correspond à cette référence.')
  if (currentView.value === 'pending') return t('No pending orders in this queue.', 'Aucune commande dans cette file.')
  if (currentView.value === 'attention') return t('No orders need attention.', 'Aucune commande à traiter.')
  return w('No orders to display.')
})

function changeView(view: OrderQueueView) {
  if (view === currentView.value) return
  criteria.value = { view, page: 0, query: search.value.trim() }
}

function moveTabFocus(event: KeyboardEvent, index: number) {
  const tabs = queueTabs.value
  const positions: Record<string, number> = {
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  event.preventDefault()
  const tab = tabs[positions[event.key]!]
  if (tab) document.getElementById(tabId(tab.view))?.focus()
}

function resetTabFocus(event: FocusEvent) {
  const tablist = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !tablist.contains(event.relatedTarget)) tabFocus.value = undefined
}

function changePage(page: number) {
  if (loading.value || page < 0 || page >= pages.value) return
  criteria.value = { ...criteria.value, page }
}

watch(search, (text, _, onCleanup) => {
  const query = text.trim()
  const timeout = window.setTimeout(() => {
    if (criteria.value.query !== query) criteria.value = { ...criteria.value, page: 0, query }
  }, 250)
  onCleanup(() => window.clearTimeout(timeout))
})

async function loadOrders(reloadIfInFlight = false) {
  const scope = criteria.value
  if (!props.active || !props.online) return
  if (scope === inFlightCriteria) {
    reloadAfterRead ||= reloadIfInFlight
    return
  }
  const version = ++loadVersion
  inFlightCriteria = scope
  reloadAfterRead = false
  loading.value = true
  const params = new URLSearchParams({ view: scope.view, page: String(scope.page) })
  if (scope.query) params.set('q', scope.query)
  try {
    const page = await props.request<OrderQueuePage>('/api/admin/web/orders/queue?' + params)
    if (version !== loadVersion || scope !== criteria.value) return
    if (!page || !Array.isArray(page.rows) || !Number.isInteger(page.pageSize) || page.pageSize <= 0 ||
      !Number.isInteger(page.total) || !Number.isInteger(page.page) || page.page < 0) throw new Error('Invalid Orders page')
    const lastPage = Math.max(0, Math.ceil(page.total / page.pageSize) - 1)
    if (page.page < scope.page || scope.page > lastPage) {
      criteria.value = { ...scope, page: Math.min(page.page, lastPage) }
      return
    }
    if (!selectedId.value) selectedId.value = page.rows[0]?.id ?? ''
    data.value = page
    loadedCriteria.value = scope
    failure.value = undefined
    nextDeadline.value = localDeadline(page.nextDeadlineAt, page.evaluatedAt)
  } catch (cause) {
    if (version === loadVersion && scope === criteria.value &&
      !(cause instanceof DOMException && cause.name === 'AbortError')) failure.value = cause
  } finally {
    if (version === loadVersion) {
      inFlightCriteria = undefined
      loading.value = false
      if (reloadAfterRead && scope === criteria.value) void loadOrders()
    }
  }
}

watch(criteria, () => {
  failure.value = undefined
  void loadOrders()
})
watch([() => props.active, () => props.online], ([active, online]) => {
  if (active && online && loadedCriteria.value !== criteria.value) void loadOrders()
})
useVisibleDeadline(() => [nextDeadline.value], () => void loadOrders(true), () => props.active && props.online)
onMounted(() => void loadOrders())
onUnmounted(() => { loadVersion++ })
defineExpose({ loading, stale, exportRows, refreshQuietly: () => loadOrders(true) })
</script>

<template>
  <article class="panel order-workspace">
    <div class="record-tablist" role="tablist" :aria-label="t('Order queues', 'Files de commandes')" @focusout="resetTabFocus">
      <button v-for="(tab, index) in queueTabs" :id="tabId(tab.view)" :key="tab.view" class="record-tab" type="button" role="tab"
        :aria-controls="panelId(tab.view)" :aria-selected="currentView === tab.view" :tabindex="(tabFocus ?? currentView) === tab.view ? 0 : -1"
        @focus="tabFocus = tab.view" @keydown="moveTabFocus($event, index)" @click="changeView(tab.view)">
        {{ tab.label }}
        <span v-if="'count' in tab && tab.count !== undefined" class="order-tab-count" :class="{ 'order-tab-alert': tab.view === 'attention' && tab.count > 0 }">
          {{ number(tab.count) }}
        </span>
      </button>
    </div>

    <div v-for="tab in inactiveTabs" :id="panelId(tab.view)" :key="tab.view" role="tabpanel" :aria-labelledby="tabId(tab.view)" hidden />
    <section :id="panelId(currentView)" role="tabpanel" :aria-labelledby="tabId(currentView)">
      <div class="order-queue-toolbar">
        <p v-if="currentView === 'pending'" class="subtle">
          {{ t('Orders in progress with no open issue.', 'Commandes en cours sans incident ouvert.') }}
        </p>
        <p v-else-if="currentView === 'attention'" class="subtle">
          {{ t('Overdue orders and open issues that need follow-up.', 'Commandes en retard et incidents à traiter.') }}
        </p>
        <input v-model="search" type="search" maxlength="128"
          :aria-label="t('Search orders by reference', 'Rechercher des commandes par référence')"
          :placeholder="t('Order or customer reference', 'Référence de commande ou de client')" />
      </div>

      <p v-if="failure && !showingPage" class="error-text" role="alert">
        {{ displayAdminError(failure, t('Could not load orders. Refresh to try again.', 'Impossible de charger les commandes. Actualisez pour réessayer.')) }}
      </p>
      <p v-else-if="!showingPage" class="order-queue-state subtle" role="status">
        {{ online ? w('Loading orders…') : t('Reconnect to load orders.', 'Reconnectez-vous pour charger les commandes.') }}
      </p>
      <p v-else-if="!rows.length" class="order-queue-state subtle" role="status">{{ emptyMessage }}</p>

      <div v-if="rows.length" class="split-panel orders-split-panel record-split-view">
        <div class="table" role="table" :aria-label="w('Order list')">
          <div class="table-row order-row table-head" role="row">
            <span role="columnheader">{{ w('Order') }}</span>
            <span role="columnheader">{{ w('Payment') }}</span>
            <span role="columnheader">{{ t('Total', 'Total') }}</span>
            <span role="columnheader">{{ w('Status') }}</span>
          </div>
          <button v-for="order in rows" :key="order.id" class="table-row order-row selectable-row"
            :class="{ 'row-selected': selectedOrder?.id === order.id }" :aria-current="selectedOrder?.id === order.id ? 'true' : undefined"
            type="button" @click="selectedId = order.id; revealStackedRecord($event)">
            <span>
              <strong>{{ referenceText(order) }}</strong>
              <small>{{ referenceText(order, 'customerId') }} · {{ formatAdminCode(order.route, adminLanguage) }}</small>
            </span>
            <span>{{ formatAdminCode(order.paymentStatus, adminLanguage) }}</span>
            <span>{{ number(order.totalCfa) }} CFA</span>
            <span>
              {{ formatAdminCode(order.orderStatus, adminLanguage) }}
              <small v-for="signal in rowSignals.get(order.id)?.slice(0, 1)" :key="signal.key" class="order-queue-reason"
                :class="{ 'order-queue-alert': signal.attention }">
                {{ signal.label }}
                <span v-if="signal.timing">{{ signal.timing }}</span>
              </small>
            </span>
          </button>

          <nav v-if="showingLatestPage && pages > 1" class="order-queue-pages" :aria-label="t('Order pages', 'Pages de commandes')">
            <button type="button" class="secondary" :aria-disabled="criteria.page === 0 || loading" @click="changePage(criteria.page - 1)">
              {{ t('Previous', 'Précédente') }}
            </button>
            <span aria-live="polite">{{ t('Page', 'Page') }} {{ number(criteria.page + 1) }} / {{ number(pages) }}</span>
            <button type="button" class="secondary" :aria-disabled="criteria.page + 1 >= pages || loading" @click="changePage(criteria.page + 1)">
              {{ t('Next', 'Suivante') }}
            </button>
          </nav>
        </div>

        <aside v-if="selectedOrder" class="detail-card record-preview" tabindex="-1" :aria-label="w('Order detail')">
          <p class="eyebrow">{{ w('Order detail') }}</p>
          <h3>{{ formatAdminCode(selectedOrder.orderStatus, adminLanguage) }}</h3>
          <p v-if="referenceText(selectedOrder, 'id', '')" class="subtle">
            <CopyableReference plain :reference="referenceText(selectedOrder, 'id', '')"
              :label="t('Copy order reference', 'Copier la référence de la commande')" />
          </p>
          <ul v-if="selectedSignals.length" class="order-preview-signals">
            <li v-for="signal in selectedSignals" :key="signal.key">
              <strong :class="{ 'order-queue-alert': signal.attention }">{{ signal.label }}</strong>
              <time v-if="signal.dateTime" :datetime="signal.dateTime">{{ signal.detailTiming }}</time>
            </li>
          </ul>
          <p v-else-if="orderStatusMessage(selectedOrder.customerFacingStatus, selectedOrder.orderStatus)" class="subtle">
            {{ orderStatusMessage(selectedOrder.customerFacingStatus, selectedOrder.orderStatus) }}
          </p>
          <button class="text-button" type="button" @click="emit('openOrder', selectedOrder)">
            {{ t('View order details', 'Voir le détail de la commande') }}<AdminIcon name="chevron_right" :size="14" />
          </button>
          <dl>
            <div>
              <dt>{{ t('Service', 'Service') }}</dt>
              <dd>{{ formatAdminCode(selectedOrder.serviceLevel, adminLanguage) }} · {{ formatAdminCode(selectedOrder.fulfillmentPriority, adminLanguage) }}</dd>
            </div>
            <div><dt>{{ w('Items') }}</dt><dd>{{ number(selectedOrder.itemSubtotalCfa) }} CFA</dd></div>
            <div><dt>{{ w('Delivery') }}</dt><dd>{{ number(selectedOrder.deliveryFeeCfa) }} CFA</dd></div>
            <div><dt>{{ w('Provider') }}</dt><dd>{{ formatAdminCode(selectedOrder.paymentProvider, adminLanguage) }}</dd></div>
          </dl>
        </aside>
      </div>
    </section>
  </article>
</template>

<style scoped>
.record-tablist {
  display: flex;
  max-width: 100%;
  overflow-x: auto;
  border-bottom: 1px solid var(--line);
}
.record-tablist .record-tab {
  flex: 0 0 auto;
  gap: .45rem;
  padding: .5rem .85rem;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--ink-soft);
  white-space: nowrap;
}
.record-tablist .record-tab:hover { background: var(--dispatch-tint); }
.record-tablist .record-tab[aria-selected="true"] {
  border-bottom-color: var(--dispatch-row-marker);
  color: var(--ink);
  font-weight: 700;
}
.record-tablist .record-tab:focus-visible { outline-offset: -4px; }
.order-tab-count {
  min-width: 1.65rem;
  padding: .06rem .4rem;
  border-radius: 1rem;
  background: var(--dispatch-tint);
  font-size: .79em;
  font-variant-numeric: tabular-nums;
}
.order-tab-alert { background: var(--dispatch-attention); color: var(--green-dark); }
.order-queue-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .6rem 1rem;
  margin: .85rem 0;
}
.order-queue-toolbar p { margin: 0; }
.order-queue-toolbar input { width: min(100%, 22rem); }
.order-queue-toolbar p + input { margin-inline-start: auto; }
.order-queue-state { padding: .8rem 0; }
.order-row .order-queue-reason { display: grid; gap: .15rem; }
.order-row .order-queue-alert, .order-preview-signals .order-queue-alert { color: var(--green-dark); font-weight: 700; }
.order-preview-signals {
  display: grid;
  gap: .6rem;
  margin: .8rem 0;
  padding: .65rem .75rem;
  list-style: none;
  border-inline-start: 2px solid var(--dispatch-row-marker);
  background: var(--surface);
}
.order-preview-signals li { display: grid; gap: .15rem; }
.order-preview-signals time { color: var(--muted); font-size: .86em; }
.order-queue-pages {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: .6rem;
  margin-top: .75rem;
  font-size: .88rem;
}
</style>
