<script setup lang="ts">
import { computed } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'

const props = defineProps<{
  name: string
  city: string
  area: string
  lead: string
  members: number
  ready: boolean
}>()
const emit = defineEmits<{ cancel: [] }>()
const steps = computed(() => [
  {
    key: 'name', label: t('Cooperative basics', 'Informations de base'), complete: Boolean(props.name),
    fields: [
      { label: t('Name', 'Nom'), value: props.name || t('Required', 'Obligatoire'), missing: !props.name },
      { label: t('Code', 'Code'), value: t('Assigned upon creation', 'Attribué à la création') },
    ],
    task: t('Enter cooperative name', 'Saisir le nom de la coopérative'),
  },
  {
    key: 'city', label: t('Location', 'Localisation'), complete: Boolean(props.city),
    fields: [
      { label: t('City', 'Ville'), value: props.city || t('Required', 'Obligatoire'), missing: !props.city },
      { label: t('Neighborhood', 'Quartier'), value: props.area || t('Optional', 'Facultatif') },
    ],
    task: t('Select a city', 'Sélectionner une ville'),
  },
  {
    key: 'lead', label: t('Merchants & lead', 'Commerçants et responsable'), complete: Boolean(props.lead),
    fields: [
      { label: t('Lead merchant', 'Commerçant responsable'), value: props.lead || t('Required', 'Obligatoire'), missing: !props.lead },
      { label: t('Additional members', 'Autres membres'), value: String(props.members) },
    ],
    task: t('Choose a lead merchant', 'Choisir un commerçant responsable'),
  },
])
const missing = computed(() => steps.value.filter(step => !step.complete))
</script>

<template>
  <aside class="record-preview record-preview--body-scroll cooperative-progress" :aria-label="t('Cooperative creation progress', 'Progression de la création de la coopérative')">
    <header class="cooperative-progress-header">
      <h2>{{ t('Progress & summary', 'Progression et résumé') }}</h2>
      <span class="status-pill" :class="ready ? 'positive' : 'warning'" role="status">
        {{ ready ? t('Ready to create', 'Prête à être créée') : t('Draft incomplete', 'Brouillon incomplet') }}
      </span>
    </header>
    <div class="record-preview-body cooperative-progress-body">
      <ol class="cooperative-progress-steps">
        <li v-for="(step, index) in steps" :key="step.key" :class="{ 'is-complete': step.complete }">
          <span class="cooperative-step-marker" aria-hidden="true">
            <AdminIcon v-if="step.complete" name="check" :size="13" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <div class="cooperative-step-content">
            <h3>{{ step.label }}</h3>
            <dl>
              <div v-for="field in step.fields" :key="field.label">
                <dt>{{ field.label }}</dt>
                <dd :class="{ 'cooperative-field-missing': field.missing }">
                  <AdminIcon v-if="field.missing" name="warning" :size="13" />{{ field.value }}
                </dd>
              </div>
            </dl>
          </div>
        </li>
      </ol>
      <div v-if="missing.length" class="cooperative-missing-list" aria-live="polite">
        <h3>
          <AdminIcon name="warning" :size="14" />
          {{ t(
            missing.length === 1 ? '1 item missing before creation' : `${missing.length} items missing before creation`,
            missing.length === 1 ? '1 élément manquant avant la création' : `${missing.length} éléments manquants avant la création`,
          ) }}
        </h3>
        <ul>
          <li v-for="step in missing" :key="step.key">{{ step.task }}</li>
        </ul>
      </div>
    </div>
    <footer class="cooperative-progress-actions">
      <button type="button" class="secondary" @click="emit('cancel')">{{ t('Cancel', 'Annuler') }}</button>
      <button type="submit" :disabled="!ready">{{ t('Create cooperative', 'Créer la coopérative') }}</button>
    </footer>
  </aside>
</template>

<style scoped>
.cooperative-progress { border: 1px solid var(--line); border-radius: var(--dispatch-card-radius); background: var(--surface); box-shadow: var(--dispatch-card-shadow); }
.cooperative-progress-header, .cooperative-progress-actions {
  display: flex; flex: 0 0 auto; align-items: center; flex-wrap: wrap; padding: 11px 12px; gap: 7px 10px;
}
.cooperative-progress-header { justify-content: space-between; border-bottom: 1px solid var(--line); }
.cooperative-progress-header h2, .cooperative-step-content h3, .cooperative-missing-list h3 {
  margin: 0; color: var(--ink); font-size: 13px; font-weight: 680;
}
.cooperative-progress-header h2 { font-size: 14px; }
.cooperative-progress-header .status-pill { padding-block: 1px; }
.cooperative-progress-body { padding: 12px; }
.cooperative-progress-steps { margin: 0; padding: 0; list-style: none; }
.cooperative-progress-steps li { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 8px; }
.cooperative-progress-steps li:not(:last-child) { padding-bottom: 10px; }
.cooperative-progress-steps li:not(:last-child)::after {
  content: ""; position: absolute; inset-block: 23px 4px; inset-inline-start: 9px;
  border-inline-start: 1px dashed var(--line-strong);
}
.cooperative-step-marker {
  display: grid; place-items: center; inline-size: 19px; block-size: 19px; border: 1px solid var(--line);
  border-radius: 50%; border-color: #e5cea0; background: #fbf2da; color: #765523; font-size: 11px; font-weight: 700;
}
.is-complete .cooperative-step-marker { background: #e8f3eb; border-color: #cfe0d4; color: #355b42; }
.is-complete:not(:last-child)::after { border-inline-start-color: #a6c2ae; }
.cooperative-step-content dl { margin-top: 3px; }
.cooperative-step-content dl > div {
  grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 7px; align-items: baseline; padding-block: 2px; border: 0;
}
.cooperative-step-content dt { color: var(--muted); font-size: 12px; }
.cooperative-step-content dd { color: var(--ink-soft); text-align: end; font-size: 12px; overflow-wrap: anywhere; }
.cooperative-step-content dd.cooperative-field-missing { display: inline-flex; align-items: center; justify-self: end; gap: 4px; color: #765523; font-weight: 650; }
.cooperative-missing-list { margin-top: 10px; padding: 9px; border: 1px solid #e8d8ae; border-radius: 6px; background: #fcf7e8; }
.cooperative-missing-list h3 { display: flex; gap: 5px; align-items: center; color: #654214; font-size: 12px; }
.cooperative-missing-list ul { display: grid; gap: 3px; margin: 5px 0 0; padding: 0; list-style: none; color: var(--ink-soft); font-size: 12px; }
.cooperative-missing-list li { display: flex; align-items: baseline; gap: 7px; }
.cooperative-missing-list li::before { content: ''; flex: 0 0 10px; height: 10px; border: 1px solid #ab946e; border-radius: 2px; }
.cooperative-progress-actions { justify-content: flex-end; border-top: 1px solid var(--line); }
.cooperative-progress-actions button { min-height: 33px; padding: 5px 9px; }
.cooperative-progress-actions button[type="submit"] { background: #315746; border-color: #315746; color: #fffdfa; }
.cooperative-progress-actions button[type="submit"]:hover:not(:disabled) { background: #244737; }
.cooperative-progress-actions button[type="submit"]:disabled { background: #e6ede8; border-color: #d6e1d8; color: #53675b; opacity: 1; }
</style>
