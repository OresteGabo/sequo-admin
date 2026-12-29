<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { displayAdminError } from './adminErrors'
import { t } from './adminLocale'
import { referenceText } from './adminReferences'
import { describeOrderSignals, type OrderQueuePage } from './orderQueues'
import type { AdminControlRequest } from './adminControls'

const props = defineProps<{ request: AdminControlRequest; online: boolean; refreshKey: number }>()
const emit = defineEmits<{ openOrder: [orderId: string] }>()
const page = ref(0)
const loadedPage = ref<number>()
const data = shallowRef<OrderQueuePage>()
const loading = ref(false)
const failure = ref<unknown>()
const pageCount = computed(() => data.value ? Math.max(1, Math.ceil(data.value.total / data.value.pageSize)) : 1)
const number = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
const rows = computed(() => loadedPage.value === page.value ? (data.value?.rows ?? []).map(order => ({
  id: order.id,
  reference: referenceText(order),
  signals: describeOrderSignals(order.queueSignals, data.value?.evaluatedAt).filter(signal => signal.attention),
})) : [])

watch([page, () => props.refreshKey, () => props.online], async ([requestedPage, , online], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  loading.value = false
  if (!online) return
  loading.value = true
  failure.value = undefined
  try {
    const result = await props.request<OrderQueuePage>(
      `/api/admin/web/orders/queue?view=attention&page=${requestedPage}&includeMerchantContacts=true`,
    )
    if (!current) return
    if (!Array.isArray(result?.rows) || !Number.isInteger(result.total) || result.total < 0 ||
        !Number.isInteger(result.pageSize) || result.pageSize < 1) throw new Error('Invalid attention queue')
    const lastPage = Math.max(0, Math.ceil(result.total / result.pageSize) - 1)
    if (requestedPage > lastPage) {
      page.value = lastPage
      return
    }
    data.value = result
    loadedPage.value = requestedPage
  } catch (error) {
    if (current) failure.value = error
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })

type Signal = ReturnType<typeof describeOrderSignals>[number]
function followUp(reason: Signal['reason']) {
  switch (reason) {
    case 'MERCHANT_REVIEW':
      return t('Check the issue with the merchant before deciding what to do next.', 'Vérifiez le problème avec le commerçant avant de décider de la suite.')
    case 'PREPARATION':
      return t('Ask the merchant when the order will be ready.', 'Demandez au commerçant quand la commande sera prête.')
    case 'MERCHANT_RESPONSE':
      return t('Ask the merchant whether they can fulfill the order.', 'Demandez au commerçant s’il peut honorer la commande.')
    default:
      return ''
  }
}

function businessPhone(value: unknown): string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value) ? value : ''
}
</script>

<template>
  <section class="panel order-attention-notifications" :aria-label="t('Order alerts', 'Alertes de commandes')" :aria-busy="loading">
    <div class="order-attention-heading">
      <h2>{{ t('Orders needing attention', 'Commandes à traiter') }}
        <span v-if="data" class="order-attention-count">{{ number(data.total) }}</span>
      </h2>
      <p>{{ t('Alerts clear when the issue is resolved.', 'Les alertes disparaissent une fois le problème résolu.') }}</p>
    </div>
    <p v-if="failure" class="order-attention-state" role="status">
      {{ displayAdminError(failure, t('Could not refresh order alerts. Try refreshing the workspace.', 'Impossible d’actualiser les alertes. Réessayez en actualisant la page.')) }}
    </p>
    <p v-else-if="!online" class="order-attention-state" role="status">{{ t('Reconnect to refresh order alerts.', 'Reconnectez-vous pour actualiser les alertes de commandes.') }}</p>
    <p v-else-if="loading && loadedPage !== page" class="order-attention-state" role="status">{{ t('Loading order alerts…', 'Chargement des alertes de commandes…') }}</p>
    <p v-else-if="loadedPage === page && !rows.length" class="order-attention-state" role="status">{{ t('No orders need attention.', 'Aucune commande à traiter.') }}</p>

    <ol v-if="rows.length" class="order-attention-list">
      <li v-for="order in rows" :key="order.id" class="order-attention-record">
        <div class="order-attention-record-heading">
          <h3>{{ t('Order', 'Commande') }} {{ order.reference }}</h3>
          <button type="button" class="secondary" :disabled="!online" @click="emit('openOrder', order.id)">
            {{ t('View order', 'Voir la commande') }}<AdminIcon name="arrow_forward" :size="15" />
          </button>
        </div>
        <ul class="order-attention-signals">
          <li v-for="signal in order.signals" :key="signal.key" class="order-attention-signal">
            <span class="order-attention-icon"><AdminIcon name="pending_actions" :size="16" /></span>
            <div class="order-attention-info">
              <strong>{{ signal.label }}</strong>
              <time v-if="signal.dateTime" :datetime="signal.dateTime">{{ signal.detailTiming }}</time>
              <p v-if="followUp(signal.reason)">{{ followUp(signal.reason) }}</p>
              <ul v-if="signal.merchantContacts.length" class="order-attention-contacts">
                <li v-for="(contact, index) in signal.merchantContacts" :key="contact.publicReference || index">
                  <span>{{ contact.name }}<small v-if="contact.publicReference"> · {{ contact.publicReference }}</small></span>
                  <a v-if="!failure && online && businessPhone(contact.phoneNumber)" :href="`tel:${businessPhone(contact.phoneNumber)}`"
                    :aria-label="t(`Call ${contact.name} at ${businessPhone(contact.phoneNumber)}`, `Appeler ${contact.name} au ${businessPhone(contact.phoneNumber)}`)">
                    <AdminIcon name="phone" :size="14" />{{ t('Call', 'Appeler') }} {{ businessPhone(contact.phoneNumber) }}
                  </a>
                  <small v-else-if="!failure && online">{{ t('No shop phone on file', 'Aucun numéro de boutique enregistré') }}</small>
                </li>
              </ul>
              <p v-else-if="followUp(signal.reason) && online && !failure" class="order-attention-phone-unavailable">
                {{ t('Merchant contact unavailable. Open the order to review.', 'Coordonnées du commerçant indisponibles. Ouvrez la commande pour vérifier.') }}
              </p>
            </div>
          </li>
        </ul>
      </li>
    </ol>

    <nav v-if="pageCount > 1" class="order-attention-pages" :aria-label="t('Order alert pages', 'Pages des alertes de commandes')">
      <button type="button" class="secondary" :disabled="!online || loading || page === 0" @click="page--">{{ t('Previous', 'Précédent') }}</button>
      <span>{{ t('Page', 'Page') }} {{ number(page + 1) }} / {{ number(pageCount) }}</span>
      <button type="button" class="secondary" :disabled="!online || loading || page + 1 >= pageCount" @click="page++">{{ t('Next', 'Suivant') }}</button>
    </nav>
  </section>
</template>

<style scoped>
.order-attention-notifications { margin-block-end: 16px; }
.order-attention-heading h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 4px;
  color: var(--ink);
  font-size: 19px;
  font-weight: 680;
}
.order-attention-count {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--dispatch-attention);
  color: var(--green-ink);
  font-size: 12px;
}
.order-attention-heading p, .order-attention-state { margin: 0; color: var(--muted); font-size: 13px; }
.order-attention-state { margin-top: 11px; }
.order-attention-list, .order-attention-signals, .order-attention-contacts { margin: 0; padding: 0; list-style: none; }
.order-attention-list { margin-top: 12px; }
.order-attention-record { padding: 10px 0; border-top: 1px solid var(--line); }
.order-attention-record-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.order-attention-record-heading h3 { margin: 0; color: var(--ink); font-size: 14px; }
.order-attention-record-heading button, .order-attention-pages button { min-height: 31px; padding: 4px 8px; }
.order-attention-signals { margin-top: 5px; }
.order-attention-signal { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 8px; padding-block: 4px; }
.order-attention-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: var(--green-ink);
  background: var(--dispatch-tint);
}
.order-attention-info { overflow-wrap: anywhere; }
.order-attention-info strong { display: block; color: var(--ink-soft); }
.order-attention-info time, .order-attention-info p, .order-attention-info small { color: var(--muted); font-size: 12px; }
.order-attention-info p { margin: 3px 0; }
.order-attention-info .order-attention-phone-unavailable { font-size: 11px; }
.order-attention-contacts li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; margin-block-start: 4px; font-size: 12px; }
.order-attention-contacts a { display: inline-flex; gap: 4px; align-items: center; color: var(--green-ink); font-weight: 650; }
.order-attention-pages { display: flex; justify-content: end; align-items: center; gap: 8px; margin-block-start: 7px; color: var(--muted); font-size: 12px; }
</style>
