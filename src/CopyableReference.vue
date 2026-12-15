<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'

const props = defineProps<{ reference: string; label?: string; plain?: boolean }>()
const value = ref<HTMLElement>()
const copyStatus = ref<'copied' | 'manual'>()
const hasReference = computed(() => Boolean(props.reference.trim()) && props.reference !== '—')
const copyLabel = computed(() => props.label ?? t('Copy reference', 'Copier la référence'))
let attempt = 0
watch(() => props.reference, () => {
  attempt++
  copyStatus.value = undefined
}, { flush: 'sync' })

async function copyReference() {
  const current = ++attempt
  copyStatus.value = undefined
  try {
    await navigator.clipboard.writeText(props.reference)
    if (current === attempt) copyStatus.value = 'copied'
  } catch {
    if (current !== attempt) return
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
  <span v-if="hasReference" class="copyable-reference">
    <component :is="plain ? 'span' : 'code'" ref="value" class="copyable-reference-value">{{ reference }}</component>
    <button class="icon-button copy-reference-button" type="button" :aria-label="copyLabel"
      :title="copyStatus === 'copied' ? t('Copied', 'Copié') : copyLabel" @click.stop="copyReference">
      <AdminIcon :name="copyStatus === 'copied' ? 'check' : 'copy'" :size="16" />
    </button>
    <span role="status" :class="copyStatus === 'manual' ? 'copy-reference-help' : 'sr-only'">
      {{ copyStatus === 'manual' ? t('Copy the value manually.', 'Copiez la valeur manuellement.')
        : copyStatus === 'copied' ? t('Copied to clipboard.', 'Copié dans le presse-papiers.') : '' }}
    </span>
  </span>
  <slot v-else name="empty">{{ reference }}</slot>
</template>

<style scoped>
.copyable-reference {
  display: inline-grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 3px;
  max-width: 100%;
  vertical-align: middle;
}
.copyable-reference-value {
  min-width: 0;
  color: inherit;
  overflow-wrap: anywhere;
  user-select: all;
}
.icon-button.copy-reference-button {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 5px;
  margin: 0;
  box-shadow: none;
}
.copy-reference-help {
  grid-column: 1 / -1;
  color: var(--muted);
  font-size: 0.875rem;
}
</style>
