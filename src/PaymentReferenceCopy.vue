<script setup lang="ts">
import { ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'

const props = defineProps<{ reference: string; label?: string }>()
const value = ref<HTMLElement>()
const copyStatus = ref<'copied' | 'manual'>()
watch(() => props.reference, () => { copyStatus.value = undefined })

async function copyReference() {
  const reference = props.reference
  try {
    await navigator.clipboard.writeText(reference)
    if (props.reference === reference) copyStatus.value = 'copied'
  } catch {
    if (props.reference !== reference) return
    const selection = window.getSelection()
    if (selection && value.value) {
      const range = document.createRange()
      range.selectNodeContents(value.value)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    copyStatus.value = 'manual'
  }
}
</script>

<template>
  <span class="payment-reference">
    <code ref="value">{{ reference }}</code>
    <button class="icon-button" type="button" :aria-label="label ?? t('Copy reference', 'Copier la référence')"
      :title="label ?? t('Copy reference', 'Copier la référence')" @click="copyReference">
      <AdminIcon :name="copyStatus === 'copied' ? 'check' : 'copy'" :size="16" />
    </button>
    <span v-if="copyStatus === 'manual'" class="payment-copy-help" role="status">
      {{ t('Copy the reference manually.', 'Copiez la référence manuellement.') }}
    </span>
    <span v-else class="sr-only" role="status">{{ copyStatus === 'copied' ? t('Reference copied.', 'Référence copiée.') : '' }}</span>
  </span>
</template>

<style scoped>
.payment-reference {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 100%;
}

code {
  color: inherit;
  overflow-wrap: anywhere;
  user-select: all;
}

.payment-copy-help {
  width: 100%;
  color: var(--muted);
  font-size: 0.875rem;
}
</style>
