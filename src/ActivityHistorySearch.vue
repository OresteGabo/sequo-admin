<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { t } from './adminLocale'
import AdminIcon from './AdminIcon.vue'
import AdminReferenceInput from './AdminReferenceInput.vue'
import type { AdminControlField, AdminControlRequest, AdminControlValues } from './adminControls'

const props = defineProps<{
  filters: AdminControlValues
  query: string
  actorField?: AdminControlField
  request: AdminControlRequest
  disabled: boolean
}>()
const emit = defineEmits<{ apply: [filters: AdminControlValues, query: string] }>()
const panelId = useId()
const container = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const pageSearch = ref<HTMLInputElement>()
const actorInput = ref<InstanceType<typeof AdminReferenceInput>>()
const open = ref(false)
const draft = reactive<AdminControlValues>({})
const draftQuery = ref('')
const invalidDates = ref(false)
const filterKeys = ['actorUserId', 'targetReference', 'operationId', 'since', 'until'] as const
const hasSearch = computed(() => Boolean(props.query || filterKeys.some(key => props.filters[key])))

async function toggle() {
  if (open.value) {
    close()
    return
  }
  for (const key of filterKeys) draft[key] = props.filters[key]
  draft.limit = props.filters.limit ?? 50
  draftQuery.value = props.query
  invalidDates.value = false
  open.value = true
  await nextTick()
  pageSearch.value?.focus()
}

function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}

function closeOnOutsideClick(event: PointerEvent) {
  if (event.target instanceof Node && !container.value?.contains(event.target)) close()
}

function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  close(true)
}

watch(open, (value) => {
  if (value) document.addEventListener('pointerdown', closeOnOutsideClick)
  else document.removeEventListener('pointerdown', closeOnOutsideClick)
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnOutsideClick))

function apply() {
  if (props.disabled || actorInput.value?.referenceReady === false) return
  const { since, until } = draft
  invalidDates.value = typeof since === 'string' && typeof until === 'string' &&
    Boolean(since && until) && new Date(since) >= new Date(until)
  if (invalidDates.value) return
  emit('apply', { ...draft, limit: draft.limit || 50 }, draftQuery.value.trim())
  close(true)
}

function clearSearch() {
  if (props.disabled) return
  emit('apply', { limit: 50 }, '')
  close(true)
}
</script>

<template>
  <div ref="container" class="activity-search" @keydown.esc="closeOnEscape">
    <button ref="trigger" class="icon-button secondary activity-search-trigger" type="button"
      :aria-label="t('Search activity', 'Rechercher dans l’activité')"
      :title="t('Search activity', 'Rechercher dans l’activité')"
      :aria-expanded="open" :aria-controls="open ? panelId : undefined"
      :aria-describedby="hasSearch ? `${panelId}-active` : undefined" @click="toggle">
      <AdminIcon name="search" :size="17" />
      <span v-if="hasSearch" class="activity-search-indicator" aria-hidden="true" />
    </button>
    <span v-if="hasSearch" :id="`${panelId}-active`" class="sr-only">
      {{ t('Search or filters applied', 'Recherche ou filtres appliqués') }}
    </span>

    <form v-if="open" :id="panelId" class="activity-search-panel" @submit.prevent="apply">
      <label>
        {{ t('Search this page', 'Rechercher sur cette page') }}
        <input ref="pageSearch" v-model="draftQuery" type="search"
          :placeholder="t('Search loaded events…', 'Rechercher dans les événements chargés…')" />
      </label>

      <fieldset class="activity-search-dates">
        <legend>{{ t('Filter by date across all activity', 'Filtrer tout l’historique par date') }}</legend>
        <label>{{ t('From', 'Du') }}<input v-model="draft.since" type="datetime-local" /></label>
        <label>{{ t('Until', 'Au') }}<input v-model="draft.until" type="datetime-local" /></label>
      </fieldset>
      <p v-if="invalidDates" class="error-text" role="alert">
        {{ t('The end date must be after the start date.', 'La date de fin doit être postérieure à la date de début.') }}
      </p>

      <details class="activity-search-advanced">
        <summary>{{ t('Advanced filters', 'Filtres avancés') }}</summary>
        <div class="activity-search-advanced-fields">
          <label v-if="actorField">
            {{ t('Actor reference', 'Référence de l’intervenant') }}
            <AdminReferenceInput ref="actorInput" v-model="draft.actorUserId" :field="actorField" :request="request" />
          </label>
          <label>
            {{ t('Target reference', 'Référence de la cible') }}
            <input v-model="draft.targetReference" type="text" placeholder="userId=…" />
          </label>
          <label>
            {{ t('Operation ID', 'Identifiant d’opération') }}
            <input v-model="draft.operationId" type="text" />
          </label>
          <label>
            {{ t('Rows per page', 'Lignes par page') }}
            <input v-model="draft.limit" type="number" min="1" max="100" step="1" />
          </label>
        </div>
      </details>

      <div class="activity-search-actions">
        <button class="text-button" type="button" :disabled="disabled" @click="clearSearch">
          {{ t('Clear search', 'Effacer la recherche') }}
        </button>
        <button type="submit" :disabled="disabled || actorInput?.referenceReady === false">
          {{ t('Apply', 'Appliquer') }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.activity-search { position: relative; }
.activity-search-indicator {
  position: absolute;
  inset-block-start: 4px;
  inset-inline-end: 4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
}
.activity-search-panel {
  position: absolute;
  inset-block-start: calc(100% + 9px);
  inset-inline-end: 0;
  z-index: 20;
  display: grid;
  gap: 12px;
  box-sizing: border-box;
  width: min(390px, calc(100vw - 106px));
  max-height: 65vh;
  overflow: auto;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface, #fff);
  box-shadow: 0 8px 26px #26232126;
}
.activity-search-dates {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;
}
.activity-search-dates legend {
  margin-bottom: 6px;
  padding: 0;
  font-size: 12px;
  font-weight: 650;
}
.activity-search-panel input { box-sizing: border-box; min-width: 0; width: 100%; }
.activity-search-advanced summary { cursor: pointer; }
.activity-search-advanced-fields {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}
.activity-search-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  flex-wrap: wrap;
}
@media (max-width: 540px) {
  .activity-search-dates { grid-template-columns: minmax(0, 1fr); }
}
</style>
