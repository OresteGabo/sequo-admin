<script setup lang="ts">
import { computed } from 'vue'
import { adminLanguage, t } from './adminLocale'
import { localizeAdminReadGroup, type AdminReadGroup } from './adminReads'

const props = defineProps<{ groups: AdminReadGroup[] }>()
const shown = computed(() => props.groups.map(group => {
  const copy = localizeAdminReadGroup(group, adminLanguage.value)
  return {
    key: group.key ?? group.title,
    copy,
    hasDetails: copy.rows.some(row => row.details?.length),
  }
}))
</script>

<template>
  <section v-for="{ key, copy: group, hasDetails } in shown" :key="key" class="settings-grid">
    <h3>{{ group.title }}</h3>
    <p v-if="group.summary">{{ group.summary }}</p>
    <p v-if="!group.rows.length" role="status">{{ t('No records to display.', 'Aucun résultat à afficher.') }}</p>
    <div v-else class="resource-table-wrap">
      <table class="resource-table summary-table" :aria-label="group.title">
        <thead>
          <tr>
            <th v-for="column in group.columns" :key="column" scope="col">{{ column }}</th>
            <th v-if="hasDetails" scope="col"><span class="sr-only">{{ t('Additional information', 'Informations complémentaires') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in group.rows" :key="row.id">
            <td v-for="(cell, index) in row.cells" :key="index">{{ cell }}</td>
            <td v-if="hasDetails" class="summary-table-details">
              <details v-if="row.details?.length">
                <summary :aria-label="t(`More about ${row.cells[0]}`, `Plus d’informations sur ${row.cells[0]}`)">
                  {{ t('Details', 'Détails') }}
                </summary>
                <dl>
                  <div v-for="detail in row.details" :key="detail.label">
                    <dt>{{ detail.label }}</dt>
                    <dd>{{ detail.value }}</dd>
                  </div>
                </dl>
              </details>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.summary-table td { vertical-align: top; }
.summary-table td:first-child { font-weight: 600; }
.summary-table-details { width: 1%; }
.summary-table-details summary { color: var(--accent); cursor: pointer; white-space: nowrap; }
.summary-table-details details[open] { min-width: 13rem; }
.summary-table-details dl { display: grid; gap: .55rem; margin-block: .6rem 0; }
.summary-table-details dt { font-weight: 600; }
.summary-table-details dd { margin: .15rem 0 0; }
</style>
