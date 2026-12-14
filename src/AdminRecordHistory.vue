<script lang="ts">
export type AdminHistoryEntry = {
  id: string
  title: string
  at?: string | null
  actor?: string | null
  note?: string | null
  facts?: readonly { label: string; value: string }[]
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { t } from './adminLocale'

const props = defineProps<{ entries: readonly AdminHistoryEntry[] }>()
const recordedTime = computed(() => new Intl.DateTimeFormat(t('en-GB', 'fr-FR'), {
  dateStyle: 'medium',
  timeStyle: 'short',
}))
const history = computed(() => props.entries.map(entry => {
  const millis = entry.at ? Date.parse(entry.at) : NaN
  return { entry, millis: Number.isFinite(millis) ? millis : null }
}).sort((first, second) => (first.millis ?? Number.MAX_SAFE_INTEGER) - (second.millis ?? Number.MAX_SAFE_INTEGER)))
</script>

<template>
  <ol v-if="history.length" class="record-history-list" role="list">
    <li v-for="{ entry, millis } in history" :key="entry.id">
      <div class="record-history-heading">
        <strong>{{ entry.title }}</strong>
        <time v-if="millis !== null" :datetime="entry.at || undefined">{{ recordedTime.format(millis) }}</time>
      </div>
      <p v-if="entry.actor" class="record-history-actor">{{ t('Recorded by', 'Enregistré par') }} {{ entry.actor }}</p>
      <dl v-if="entry.facts?.length" class="operational-facts">
        <div v-for="fact in entry.facts" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
      </dl>
      <p v-if="entry.note" class="record-history-note">{{ entry.note }}</p>
    </li>
  </ol>
</template>

<style scoped>
.record-history-list { border-inline-start: 2px solid var(--line); display: grid; gap: .85rem; list-style: none; margin-block: .9rem; padding: 0 0 0 1rem; }
.record-history-list > li { position: relative; overflow-wrap: anywhere; }
.record-history-list > li::before { background: var(--line); border-radius: 50%; content: ""; height: .45rem; width: .45rem; inset-inline-start: -1.275rem; position: absolute; top: .45rem; }
.record-history-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .75rem; }
.record-history-heading time, .record-history-actor { color: var(--muted); font-size: .875em; }
.record-history-list p { margin: .25rem 0 0; }
.record-history-list .operational-facts { max-width: 48rem; }
.record-history-note { white-space: pre-wrap; }
</style>
