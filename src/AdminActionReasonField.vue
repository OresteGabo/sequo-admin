<script setup lang="ts">
import { t } from './adminLocale'
import type { AdminReasonSuggestion } from './adminActionReasons'

defineProps<{
  modelValue: string
  label: string
  suggestions: readonly AdminReasonSuggestion[]
  required?: boolean
  maxLength?: number
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

function chooseSuggestion(event: Event) {
  const picker = event.target as HTMLSelectElement
  if (picker.value) emit('update:modelValue', picker.value)
  picker.value = ''
}
</script>

<template>
  <div class="admin-action-reason">
    <label>
      <span>{{ t('Reason suggestions (optional)', 'Motifs proposés (facultatif)') }}</span>
      <select @change="chooseSuggestion">
        <option value="">{{ t('Choose a suggestion or write your own', 'Choisir un motif ou rédiger le vôtre') }}</option>
        <option v-for="[english, french] in suggestions" :key="english" :value="t(english, french)">
          {{ t(english, french) }}
        </option>
      </select>
    </label>
    <label>
      <span>{{ label }}<small v-if="required"> *</small></span>
      <textarea
        name="reason"
        :value="modelValue"
        :required="required"
        :maxlength="maxLength"
        rows="2"
        @input="$emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
    </label>
  </div>
</template>

<style scoped>
.admin-action-reason {
  display: grid;
  gap: 12px;
  grid-column: 1 / -1;
  max-width: 32rem;
  min-width: 0;
  width: 100%;
}
.admin-action-reason textarea { min-height: 4.5rem; resize: vertical; }
</style>
