<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import AdminOrderQuickView from './AdminOrderQuickView.vue'
import type { AdminControlRequest } from './adminControls'
import type { describeOrderSignals, OrderQueueRow } from './orderQueues'
import { t } from './adminLocale'

type RailTab = 'attention' | 'quick-view'

type AttentionQueue = 'merchant-preparation' | 'return-inspection' | 'merchant-payouts'

type AttentionItem = {
  label: string
  count?: number
  detail: string
  queue: AttentionQueue
  icon: string
}

const props = defineProps<{
  items: readonly AttentionItem[]
  hasOldestOrder: boolean
  canAddMerchant: boolean
  online: boolean
  live: boolean
  lastSync: string
  apiRefreshIncomplete: boolean
  order?: OrderQueueRow
  signals: ReturnType<typeof describeOrderSignals>
  request: AdminControlRequest
  quickViewId: string
}>()

const tab = defineModel<RailTab>('tab', { required: true })
const emit = defineEmits<{
  openOrder: [order: OrderQueueRow]
  closeOrder: []
  queue: [queue: AttentionQueue]
  openOldest: []
  dispatch: []
  addMerchant: []
}>()

const id = useId()
const attentionId = `${id}-attention`
const tabFocus = ref<RailTab>()
const tabs = computed(() => [
  { id: 'attention', label: t('Needs attention', 'À traiter'), panel: attentionId },
  { id: 'quick-view', label: t('Quick view', 'Aperçu'), panel: props.quickViewId },
] as const)

function tabId(value: RailTab) {
  return `${id}-tab-${value}`
}
function moveTabFocus(event: KeyboardEvent, index: number) {
  const count = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + count - 1) % count,
    ArrowRight: (index + 1) % count,
    Home: 0,
    End: count - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  const target = tabs.value[positions[event.key]!]
  if (!target) return
  event.preventDefault()
  document.getElementById(tabId(target.id))?.focus({ preventScroll: true })
}
function resetTabFocus(event: FocusEvent) {
  const tablist = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !tablist.contains(event.relatedTarget)) tabFocus.value = undefined
}
const actionsId = useId()
const statusId = useId()

function validCount(count?: number): count is number {
  return count !== undefined && Number.isSafeInteger(count) && count >= 0
}

const number = (count: number) => count.toLocaleString(t('en-US', 'fr-FR'))
const taskTotal = computed(() => {
  if (!props.items.length || !props.items.every(item => validCount(item.count))) return undefined
  const total = props.items.reduce((sum, item) => sum + (item.count ?? 0), 0)
  return validCount(total) ? total : undefined
})
const taskLabel = computed(() => {
  const total = taskTotal.value
  if (total === undefined) return ''
  const formatted = number(total)
  return t(`${formatted} ${total === 1 ? 'task' : 'tasks'}`, `${formatted} ${total <= 1 ? 'tâche' : 'tâches'}`)
})
</script>

<template>
  <aside class="overview-rail record-preview" tabindex="-1" :aria-label="t('Overview side panel', 'Panneau de la vue d’ensemble')">
    <div class="overview-tabs" role="tablist" :aria-label="t('Overview panels', 'Panneaux de la vue d’ensemble')" @focusout="resetTabFocus">
      <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" class="overview-tab" type="button" role="tab"
        :aria-controls="item.panel" :aria-selected="tab === item.id" :tabindex="(tabFocus ?? tab) === item.id ? 0 : -1"
        @focus="tabFocus = item.id" @keydown="moveTabFocus($event, index)" @click="tab = item.id">
        {{ item.label }}
        <template v-if="item.id === 'attention'">
          <span class="overview-attention-badge" :class="{ 'has-tasks': taskTotal }" aria-hidden="true">
            {{ taskTotal === undefined ? '—' : number(taskTotal) }}
          </span>
          <span class="sr-only">{{ taskLabel || t('Count unavailable', 'Nombre indisponible') }}</span>
        </template>
      </button>
    </div>

    <div v-show="tab === 'attention'" :id="attentionId" class="overview-rail-panel attention-panel" role="tabpanel"
      :aria-labelledby="tabId('attention')" tabindex="0">
      <ul class="overview-task-list">
        <li v-for="item in items" :key="item.queue" class="overview-task-card"
          :class="{ 'has-tasks': validCount(item.count) && item.count > 0 }">
          <button type="button" class="attention-item overview-task-button" @click="emit('queue', item.queue)">
            <span class="overview-task-copy">
              <strong>{{ item.label }}</strong>
              <small>{{ item.detail }}</small>
            </span>
            <b class="overview-task-count">
              <template v-if="validCount(item.count)">{{ number(item.count) }}</template>
              <template v-else><span aria-hidden="true">—</span><span class="sr-only">{{ t('Count unavailable', 'Nombre indisponible') }}</span></template>
            </b>
            <AdminIcon :name="item.icon" :size="15" />
          </button>
          <button v-if="item.queue === 'merchant-preparation' && hasOldestOrder" type="button" class="overview-task-link"
            @click="emit('openOldest')">
            {{ t('Open oldest order', 'Ouvrir la commande la plus ancienne') }}<AdminIcon name="arrow_forward" :size="14" />
          </button>
        </li>
      </ul>

      <section class="overview-rail-section" :aria-labelledby="actionsId">
        <h3 :id="actionsId">{{ t('Quick actions', 'Raccourcis') }}</h3>
        <ul class="overview-rail-actions">
          <li>
            <button type="button" class="overview-rail-action" @click="emit('dispatch')">
              <AdminIcon name="local_shipping" :size="17" />{{ t('Dispatch queue', 'File de répartition') }}
            </button>
          </li>
          <li>
            <button type="button" class="overview-rail-action" @click="emit('queue', 'return-inspection')">
              <AdminIcon name="assignment_return" :size="17" />{{ t('Inspect returns', 'Inspecter les retours') }}
            </button>
          </li>
          <li v-if="canAddMerchant">
            <button type="button" class="overview-rail-action" @click="emit('addMerchant')">
              <AdminIcon name="storefront" :size="17" />{{ t('Add merchant', 'Ajouter un commerçant') }}
            </button>
          </li>
        </ul>
      </section>

      <section class="overview-rail-section" :aria-labelledby="statusId">
        <h3 :id="statusId">{{ t('Workspace status', 'État de l’espace de travail') }}</h3>
        <div class="overview-rail-connectivity" role="status">
          <span class="overview-connection" :class="{ 'is-online': online }">
            <span aria-hidden="true" />
            {{ online ? t('Browser online', 'Navigateur en ligne') : t('Browser offline', 'Navigateur hors ligne') }}
          </span>
          <p>{{ online && live ? t('Live updates connected', 'Actualisation en direct connectée') : t('Live updates disconnected', 'Actualisation en direct déconnectée') }}</p>
          <p v-if="apiRefreshIncomplete">{{ t('API refresh incomplete', 'Actualisation API incomplète') }}</p>
          <p>{{ lastSync }}</p>
        </div>
      </section>
    </div>

    <div v-show="tab === 'quick-view'" :id="quickViewId" class="overview-rail-panel overview-quick-panel" role="tabpanel"
      :aria-labelledby="tabId('quick-view')" :tabindex="order ? undefined : 0">
      <AdminOrderQuickView v-if="order" :order="order" :signals="signals" :request="request" :active="true" :online="online"
        @open="emit('openOrder', order)" @close="emit('closeOrder')" @keydown.esc.stop="emit('closeOrder')" />
      <div v-else class="empty-state overview-quick-empty">
        <span class="empty-icon"><AdminIcon name="receipt_long" :size="24" /></span>
        <h3>{{ t('No order selected', 'Aucune commande sélectionnée') }}</h3>
        <p>{{ t('Select a recent order to see its details here.', 'Sélectionnez une commande récente pour voir son détail ici.') }}</p>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.overview-tabs {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  border-block-end: 1px solid var(--line);
  background: var(--dispatch-header-wash);
  border-radius: var(--dispatch-card-radius) var(--dispatch-card-radius) 0 0;
}
.overview-tabs .overview-tab {
  justify-content: center;
  flex-wrap: wrap;
  gap: 5px;
  min-height: 44px;
  padding: 8px 6px 6px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 630;
  text-align: center;
}
.overview-tabs .overview-tab:first-child { border-start-start-radius: calc(var(--dispatch-card-radius) - 1px); }
.overview-tabs .overview-tab:last-child { border-start-end-radius: calc(var(--dispatch-card-radius) - 1px); }
.overview-tabs .overview-tab:hover { background: var(--dispatch-tint); }
.overview-tabs .overview-tab[aria-selected="true"] { border-block-end-color: var(--dispatch-bar); background: var(--surface); color: var(--ink); }
.overview-tabs .overview-tab:focus-visible { outline-offset: -3px; }
.overview-attention-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  padding: 1px 5px;
  border-radius: 12px;
  background: var(--dispatch-tint);
  color: var(--muted);
  font-size: 11px;
  font-weight: 670;
  font-variant-numeric: tabular-nums;
}
.overview-attention-badge.has-tasks { background: var(--dispatch-attention); color: var(--green-ink); }
.overview-rail-panel:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -3px; }
.attention-panel { padding: 13px; }
.overview-quick-empty { padding: 24px 12px; }
.overview-quick-empty p { text-align: center; }
.overview-task-list, .overview-rail-actions { gap: 7px; margin: 0; padding: 0; list-style: none; }
.overview-task-list { display: grid; }
.overview-rail-actions { display: flex; flex-wrap: wrap; }
.overview-task-card {
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}
.overview-task-card.has-tasks { border-color: #e8d8ae; background: #fcf7e8; }
.overview-task-card button.attention-item.overview-task-button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: start;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  margin: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  text-align: start;
}
.overview-task-card button.attention-item.overview-task-button:hover { background: var(--dispatch-row-hover); }
.overview-task-button > .admin-icon { align-self: center; color: var(--faint); }
.overview-task-copy { min-width: 0; }
.overview-task-card .overview-task-button .overview-task-copy strong {
  display: block;
  color: var(--ink);
  font-size: 13px;
  font-weight: 660;
  line-height: 1.3;
}
.overview-task-card .overview-task-button .overview-task-copy small {
  display: block;
  margin-top: 2px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.45;
}
button.attention-item.overview-task-button .overview-task-count {
  align-self: center;
  color: var(--muted);
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.has-tasks button.attention-item.overview-task-button .overview-task-count { color: var(--green-ink); }
.overview-task-card .overview-task-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 8px 8px 10px;
  min-height: 28px;
  padding: 3px 7px;
  border: 1px solid var(--dispatch-selected);
  background: var(--surface);
  color: var(--green-ink);
  font-size: 11px;
  font-weight: 660;
  text-align: start;
}
.overview-task-link:hover { text-decoration: underline; }
.overview-rail-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.overview-rail-section h3 { margin: 0 0 8px; color: var(--ink); font-size: 13px; font-weight: 680; }
.overview-rail-section .overview-rail-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 7px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  text-align: start;
  font-size: 12px;
  font-weight: 600;
}
.overview-rail-section .overview-rail-action:hover { border-color: var(--line-strong); background: var(--dispatch-tint); }
.overview-rail-action .admin-icon { color: var(--green-ink); }
.overview-rail-connectivity { display: grid; gap: 4px; color: var(--muted); }
.overview-rail-connectivity p { margin: 0; font-size: 11px; }
.overview-connection { display: inline-flex; align-items: center; gap: 7px; color: var(--ink-soft); font-weight: 660; }
.overview-connection > span { width: 7px; height: 7px; border-radius: 50%; background: var(--faint); }
.overview-connection.is-online > span { background: var(--dispatch-positive); }
.attention-panel button:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
</style>
