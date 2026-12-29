<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { readAdminControl, type AdminControlRequest } from './adminControls'
import { formatAdminDateTime, t } from './adminLocale'

type Review = {
  id: string
  reason: string
  createdAt: string
  actionable: boolean
}

const props = defineProps<{
  orderId: string
  events: Record<string, unknown>[]
  request: AdminControlRequest
  canDecide: boolean
}>()
const emit = defineEmits<{ review: [operationId: string] }>()

const reviews = ref<Review[]>([])
const unavailable = ref(false)
const retry = ref(0)
defineExpose({ hasOpenReviews: computed(() => reviews.value.length > 0) })

watch(() => [props.orderId, props.events, retry.value] as const, async ([orderId, events], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  reviews.value = []
  unavailable.value = false
  if (!orderId) return

  const caseIds = new Set<string>()
  for (const event of events) {
    if (event.eventType === 'MERCHANT_CANCELLATION_REVIEW_REQUESTED' &&
        event.sourceType === 'MERCHANT_CANCELLATION' && typeof event.sourceId === 'string') {
      const id = event.sourceId.trim()
      if (id) caseIds.add(id)
    }
  }

  const openReviews: Review[] = []
  let failed = false
  for (const id of caseIds) {
    try {
      const { rows } = await readAdminControl('merchant-cancellation-case', { operationId: id }, props.request)
      if (!current) return
      const record = rows[0]
      if (!record || record.orderId !== orderId) {
        failed = true
        continue
      }
      if (record.reviewStatus === 'OPEN') {
        openReviews.push({
          id,
          reason: typeof record.requestedReason === 'string' ? record.requestedReason.trim() : '',
          createdAt: typeof record.createdAt === 'string' && Number.isFinite(Date.parse(record.createdAt))
            ? record.createdAt : '',
          actionable: Array.isArray(record.availableReviewDecisions) && record.availableReviewDecisions.length > 0,
        })
      }
    } catch {
      if (!current) return
      failed = true
    }
  }
  reviews.value = openReviews
  unavailable.value = failed
}, { immediate: true })
</script>

<template>
  <aside v-if="reviews.length || unavailable" class="cancellation-reviews"
    :aria-label="t('Cancellation review', 'Examen de l’annulation')">
    <article v-for="review in reviews" :key="review.id" class="cancellation-task">
      <span class="task-icon"><AdminIcon name="pending_actions" :size="17" /></span>
      <div class="task-details">
        <div class="task-heading">
          <h3>{{ t('Cancellation review', 'Examen de l’annulation') }}</h3>
          <span class="task-status">{{ t('Awaiting decision', 'En attente de décision') }}</span>
        </div>
        <div v-if="review.reason || review.createdAt" class="task-meta">
          <p v-if="review.reason" class="task-reason">{{ review.reason }}</p>
          <time v-if="review.createdAt" :datetime="review.createdAt">{{ formatAdminDateTime(review.createdAt) }}</time>
        </div>
      </div>
      <button type="button" class="secondary task-button" @click="emit('review', review.id)">
        {{ canDecide && review.actionable ? t('Review cancellation', 'Examiner l’annulation') : t('View case', 'Voir le dossier') }}
        <AdminIcon name="chevron_right" :size="14" />
      </button>
    </article>
    <div v-if="unavailable" class="cancellation-task task-unavailable">
      <span class="task-icon"><AdminIcon name="info" :size="17" /></span>
      <p role="status">{{ t('Some cancellation cases could not be checked.', 'Certains dossiers d’annulation n’ont pas pu être vérifiés.') }}</p>
      <button type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button>
    </div>
  </aside>
</template>

<style scoped>
.cancellation-reviews { display: grid; gap: 9px; margin-block-start: 13px; padding-block-start: 11px; border-block-start: 1px solid var(--line); }
.cancellation-task {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px 11px;
}
.task-icon {
  display: grid;
  place-items: center;
  width: 31px;
  height: 31px;
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--ink-soft);
}
.task-details { min-width: 0; overflow-wrap: anywhere; }
.task-heading, .task-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
.task-heading h3 { margin: 0; color: var(--ink); font-size: 13px; font-weight: 680; }
.task-meta { margin-block-start: 2px; color: var(--muted); font-size: 12px; }
.task-meta > :not(:first-child)::before { content: "·"; margin-inline-end: 8px; }
.task-reason { margin: 0; color: var(--ink-soft); }
.task-status {
  padding: 1px 6px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--ink-soft);
  background: var(--surface-soft);
  font-size: 10px;
  font-weight: 650;
}
.task-button.secondary { min-height: 31px; padding: 4px 8px; color: var(--ink); font-size: 12px; white-space: normal; }
.task-unavailable p { margin: 0; color: var(--muted); font-size: 12px; }
@container (max-width: 560px) {
  .cancellation-task { grid-template-columns: auto minmax(0, 1fr); align-items: start; }
  .cancellation-task button { grid-column: 2; justify-self: start; }
}
</style>
