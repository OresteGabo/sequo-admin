<script setup lang="ts">
import AdminRecordHistory, { type AdminHistoryEntry } from './AdminRecordHistory.vue'
import CopyableReference from './CopyableReference.vue'
import { t } from './adminLocale'
import type { DisplayFact, DisplaySection } from './adminRecordDetails'

defineProps<{ sections: readonly DisplaySection[] }>()

const eventKeys = new Set(['action', 'eventType', 'type', 'offerType', 'decision', 'status', 'kind'])

function timelineEntry(facts: DisplayFact[], index: number): AdminHistoryEntry {
  const title = facts.find(fact => eventKeys.has(fact.key))
  const when = facts.find(fact => fact.at)
  const note = facts.find(fact => ['reason', 'message', 'note'].includes(fact.key))
  return {
    id: String(index),
    title: title?.value ?? t('Recorded change', 'Modification enregistrée'),
    at: when?.at,
    note: note?.value,
    facts: facts.filter(fact => fact !== title && fact !== when && fact !== note),
  }
}
</script>

<template>
  <div v-if="sections.length" class="record-sections">
    <component v-for="section in sections" :is="section.collapsed ? 'details' : 'section'"
      :key="section.title" class="record-section" :class="{ 'record-details': section.collapsed }">
      <component :is="section.collapsed ? 'summary' : 'h4'">{{ section.title }}</component>
      <AdminRecordHistory v-if="section.timeline" :entries="section.rows.map(timelineEntry)" />
      <dl v-for="(row, index) in section.timeline ? [] : section.rows" :key="index" class="operational-facts">
        <div v-for="fact in row" :key="fact.key">
          <dt>{{ fact.label }}</dt>
          <dd>
            <time v-if="fact.at" :datetime="fact.at">{{ fact.value }}</time>
            <CopyableReference v-else-if="fact.copyLabel" :reference="fact.value" :label="fact.copyLabel" plain />
            <template v-else>{{ fact.value }}</template>
          </dd>
        </div>
      </dl>
    </component>
  </div>
</template>

<style scoped>
.record-sections { display: grid; gap: .95rem; margin-block: 1rem; }
.record-section h4 { margin: 0 0 .45rem; color: var(--ink); font-size: .95rem; }
.record-section.record-details { margin: 0; }
.record-section summary { font-size: .9rem; font-weight: 650; }
.record-section .operational-facts + .operational-facts { margin-top: .55rem; }
.record-section > summary + .operational-facts { margin-top: .65rem; }
</style>
