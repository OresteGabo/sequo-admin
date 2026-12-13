<script setup lang="ts">
import { adminLanguage, t } from './adminLocale'
import { translateAdminControlCopy } from './adminControlCopy'
import type { AdminReadGroup } from './adminReads'
import { workspaceText } from './workspaceFrench'

defineProps<{ groups: AdminReadGroup[]; parameterInventory?: boolean }>()

function label(value: string) {
  return translateAdminControlCopy(workspaceText(value), adminLanguage.value)
}
</script>

<template>
  <section v-for="group in groups" :key="group.title" class="settings-grid"
    :class="{ 'parameter-inventory': parameterInventory }">
    <h3>{{ label(group.title) }}</h3>
    <p v-if="group.summary">{{ group.summary }}</p>
    <p v-if="!group.rows.length" role="status">{{ t('No records to display.', 'Aucun résultat à afficher.') }}</p>
    <div v-else class="table" role="table" :aria-label="label(group.title)">
      <div class="table-row table-head" role="row">
        <span v-for="column in group.columns" :key="column" role="columnheader">{{ label(column) }}</span>
      </div>
      <div v-for="row in group.rows" :key="row.id" class="table-row" role="row">
        <span v-for="(cell, index) in row.cells" :key="index" role="cell">{{ cell }}</span>
      </div>
    </div>
  </section>
</template>
