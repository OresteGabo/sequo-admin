<script setup lang="ts">
import { computed, defineComponent, nextTick, onErrorCaptured, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { displayAdminError } from './adminErrors'

const props = defineProps<{ resetKey?: string | number; page?: boolean }>()
const emit = defineEmits<{ retry: [] }>()
const failed = ref(false)
const failure = ref<unknown>()
const message = computed(() => displayAdminError(failure.value, t(
  'Try opening this view again.',
  'Réessayez d’ouvrir cette vue.',
)))
const retryButton = ref<HTMLButtonElement>()

// Render the slot in a child so errors in its inline templates reach this boundary too.
const BoundaryContent = defineComponent({
  setup(_, { slots }) {
    return () => slots.default?.()
  },
})

onErrorCaptured((cause) => {
  if (!failed.value) {
    failure.value = cause
    failed.value = true
    void nextTick(() => retryButton.value?.focus())
  }
  return false
})

watch(() => props.resetKey, clearFailure)

function clearFailure() {
  failed.value = false
  failure.value = undefined
}

function retry() {
  clearFailure()
  emit('retry')
}
</script>

<template>
  <section v-if="failed" class="panel empty-state admin-error-boundary" :class="{ 'app-error-boundary': page }">
    <AdminIcon name="warning" :size="26" />
    <div role="alert">
      <h3>{{ page ? t('Sequo Admin could not open', 'Sequo Admin n’a pas pu s’ouvrir') : t('This view could not load', 'Cette vue n’a pas pu se charger') }}</h3>
      <p>{{ message }}</p>
    </div>
    <button ref="retryButton" class="secondary" type="button" @click="retry">
      <AdminIcon name="refresh" :size="16" />{{ t('Try again', 'Réessayer') }}
    </button>
    <slot name="error-actions" />
  </section>
  <BoundaryContent v-else><slot /></BoundaryContent>
</template>

<style scoped>
.admin-error-boundary h3 { margin-bottom: 6px; color: var(--ink); }
.app-error-boundary { margin: 8vh auto; width: min(520px, calc(100% - 32px)); }
</style>
