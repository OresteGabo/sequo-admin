<script setup lang="ts">
import { computed, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'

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
}>()

const emit = defineEmits<{
  queue: [queue: AttentionQueue]
  openOldest: []
  dispatch: []
  addMerchant: []
}>()

const headingId = useId()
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
  <aside class="panel attention-panel" :aria-labelledby="headingId">
    <header class="overview-rail-heading">
      <h2 :id="headingId">{{ t('Needs attention', 'À traiter') }}</h2>
      <span v-if="taskLabel" class="overview-task-total" :class="{ 'has-tasks': taskTotal }">{{ taskLabel }}</span>
    </header>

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
          {{ online ? t('Online', 'En ligne') : t('Offline', 'Hors ligne') }}
        </span>
        <p v-if="online && live">{{ t('Live updates connected', 'Actualisation en direct connectée') }}</p>
        <p v-if="lastSync">{{ lastSync }}</p>
      </div>
    </section>
  </aside>
</template>

<style scoped>
.overview-rail-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 12px;
}
.overview-rail-heading h2 { margin: 0; font-size: 17px; font-weight: 680; letter-spacing: -.2px; }
.overview-task-total {
  padding: 2px 8px;
  border-radius: 12px;
  background: var(--dispatch-tint);
  color: var(--muted);
  font-size: 11px;
  font-weight: 660;
  font-variant-numeric: tabular-nums;
}
.overview-task-total.has-tasks { background: var(--dispatch-attention); color: var(--green-ink); }
.overview-task-list, .overview-rail-actions { gap: 7px; margin: 0; padding: 0; list-style: none; }
.overview-task-list { display: grid; }
.overview-rail-actions { display: flex; flex-wrap: wrap; }
.overview-task-card {
  border: 1px solid var(--line);
  border-radius: 5px;
  background: var(--surface);
}
.overview-task-card.has-tasks { border-color: var(--dispatch-selected); background: var(--dispatch-attention); }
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
  padding: 4px 7px;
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
