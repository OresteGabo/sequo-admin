<script setup lang="ts">
import { computed } from 'vue'
import { adminLanguage, t } from './adminLocale'
import { localizeAdminReadGroup, type AdminReadGroup } from './adminReads'

const props = defineProps<{ groups: AdminReadGroup[] }>()
const shown = computed(() => props.groups.map(group => ({
  key: group.key ?? group.title,
  copy: localizeAdminReadGroup(group, adminLanguage.value),
})))
</script>

<template>
  <section v-for="{ key, copy: group } in shown" :key="key" class="settings-grid">
    <h3>{{ group.title }}</h3>
    <p v-if="group.summary">{{ group.summary }}</p>
    <p v-if="!group.rows.length" role="status">{{ t('No records to display.', 'Aucun résultat à afficher.') }}</p>
    <div v-else class="table" role="table" :aria-label="group.title">
      <div class="table-row table-head" role="row">
        <span v-for="column in group.columns" :key="column" role="columnheader">{{ column }}</span>
      </div>
      <div v-for="row in group.rows" :key="row.id" class="table-row" role="row">
        <span v-for="(cell, index) in row.cells" :key="index" role="cell">{{ cell }}</span>
      </div>
    </div>
  </section>
</template>
