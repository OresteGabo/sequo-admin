<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { activityActionLabel, activityActorLabel, activityResultLabel, isAccountToolActivity } from './activityHistory'
import { adminControlPendingKey, adminControlCatalog, adminControlsFor, permitsControlRole, readAdminControl, type AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'

type Labels = readonly [english: string, french: string]
const groups = {
  all: ['All tools', 'Tous les outils'],
  provisioning: ['Provisioning', 'Création de comptes'],
  access: ['Access & roles', 'Accès et rôles'],
  privacy: ['Privacy', 'Confidentialité'],
  activity: ['Activity', 'Activité'],
} as const
type Group = keyof typeof groups

const props = defineProps<{
  roles: readonly string[]
  actorId: string
  request: AdminControlRequest
  online: boolean
  refreshKey: number
}>()
const group = defineModel<Group>('group', { default: 'all' })
const emit = defineEmits<{ open: [controlId: string] }>()

const toolCopy: Record<string, { group: Exclude<Group, 'all'>; icon: string; title: Labels; description: Labels; action: Labels }> = {
  users: {
    group: 'access', icon: 'groups', title: ['Accounts', 'Comptes'],
    description: ['Find an account by name, contact or reference and check its sign-in status.', 'Recherchez un compte par nom, contact ou référence et vérifiez son état de connexion.'],
    action: ['Browse accounts', 'Parcourir les comptes'],
  },
  'owner-create-personnel': {
    group: 'provisioning', icon: 'person', title: ['Add personnel account', 'Ajouter un compte de personnel'],
    description: ['Create a staff or partner account with an approved contact and role.', 'Créez un compte de personnel ou de partenaire avec un contact et un rôle approuvés.'],
    action: ['Add personnel', 'Ajouter un membre du personnel'],
  },
  'owner-accounts': {
    group: 'provisioning', icon: 'person', title: ['Personnel profile', 'Profil du personnel'],
    description: ['Look up a personnel profile, update its display name and review recorded changes.', 'Retrouvez un profil du personnel, modifiez son nom affiché et consultez les changements enregistrés.'],
    action: ['Open profile tools', 'Ouvrir les outils de profil'],
  },
  'user-access-management': {
    group: 'access', icon: 'shield', title: ['Account access and roles', 'Accès et rôles du compte'],
    description: ['Inspect roles, sign-in access and account history. Authorized staff can record changes.', 'Consultez les rôles, l’accès à la connexion et l’historique. Le personnel autorisé peut enregistrer des modifications.'],
    action: ['Review account access', 'Examiner l’accès au compte'],
  },
  'merchant-memberships': {
    group: 'access', icon: 'storefront', title: ['Merchant membership and scope', 'Membres et accès commerçants'],
    description: ['Check who has access to a shop and review recorded membership changes.', 'Vérifiez qui a accès à une boutique et consultez les changements de membres enregistrés.'],
    action: ['Open merchant memberships', 'Ouvrir les accès commerçants'],
  },
  'account-deletion-requests': {
    group: 'privacy', icon: 'receipt_long', title: ['Account deletion requests', 'Demandes de suppression de compte'],
    description: ['Browse deletion requests by status and open a request for review.', 'Parcourez les demandes de suppression par état et ouvrez un dossier pour l’examiner.'],
    action: ['View deletion requests', 'Voir les demandes de suppression'],
  },
  'account-deletion-case': {
    group: 'privacy', icon: 'assignment_return', title: ['Account deletion case', 'Dossier de suppression de compte'],
    description: ['Look up a specific case and review its status, decisions and completion evidence.', 'Recherchez un dossier et consultez son état, les décisions et les preuves de traitement.'],
    action: ['Find a deletion case', 'Rechercher un dossier de suppression'],
  },
  'activity-journal': {
    group: 'activity', icon: 'history', title: ['Activity history', 'Historique des activités'],
    description: ['Review recorded account changes and Admin sign-in events.', 'Consultez les changements de compte et les événements de connexion Admin enregistrés.'],
    action: ['View account activity', 'Voir l’activité des comptes'],
  },
}
const activity = adminControlCatalog.find(tool => tool.id === 'activity-journal')
const canReadActivity = computed(() => Boolean(activity && permitsControlRole(activity, props.roles)))
const permitted = computed(() => [
  ...adminControlsFor('users', props.roles),
  ...(canReadActivity.value && activity ? [activity] : []),
])
const tools = computed(() => permitted.value.flatMap(tool => {
  const copy = toolCopy[tool.id]
  return copy ? [{ tool, ...copy }] : []
}))
const visibleTools = computed(() => tools.value.filter(item => group.value === 'all' || item.group === group.value))
const availableGroups = computed(() => (Object.keys(groups) as Group[]).filter(key => key === 'all' || tools.value.some(tool => tool.group === key)))
watch(availableGroups, value => {
  if (!value.includes(group.value)) group.value = 'all'
})
function open(controlId: string) {
  if (tools.value.some(({ tool }) => tool.id === controlId && tool.supported)) emit('open', controlId)
}
function awaitingReview(controlId: string): boolean {
  try {
    return sessionStorage.getItem(adminControlPendingKey(props.actorId, controlId)) !== null
  } catch {
    return false
  }
}

const rows = shallowRef<Record<string, unknown>[]>([])
const loading = ref(false)
const loaded = ref(false)
const failure = ref<unknown>()
const refresh = ref(0)
watch([() => props.refreshKey, () => props.online, canReadActivity, refresh], async ([, online, allowed], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  loading.value = false
  if (!allowed) {
    rows.value = []
    loaded.value = false
    return
  }
  if (!online) return
  loading.value = true
  failure.value = undefined
  try {
    const result = await readAdminControl('activity-journal', {
      page: 0, limit: 6, operationalOnly: true, accountOnly: true,
    }, props.request)
    if (!current) return
    rows.value = result.rows.filter(isAccountToolActivity)
    loaded.value = true
  } catch (error) {
    if (current) failure.value = error
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })

function recordedAt(value: unknown): string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? formatAdminDateTime(value) : '—'
}
function phaseTone(phase: unknown): string {
  if (phase === 'HTTP_SUCCEEDED') return 'positive'
  if (phase === 'HTTP_FAILED') return 'negative'
  return 'neutral'
}
</script>

<template>
  <div class="account-tools-workspace">
    <div class="account-tools-toolbar">
      <div class="account-tools-heading-text">
        <slot name="heading" />
        <p>{{ t('Manage account provisioning, access and recorded activity.', 'Gérez la création des comptes, les accès et l’activité enregistrée.') }}</p>
      </div>
      <div class="account-tools-actions">
        <label class="workspace-tool-picker account-tools-picker">
          <AdminIcon name="settings" :size="15" />
          <span class="sr-only">{{ t('Choose a tool', 'Choisir un outil') }}</span>
          <select value="" @change="open(($event.target as HTMLSelectElement).value)">
            <option value="" disabled>{{ t('All tools & utilities', 'Tous les outils') }}</option>
            <option v-for="item in tools" :key="item.tool.id" :value="item.tool.id" :disabled="!item.tool.supported">{{ t(item.title[0], item.title[1]) }}</option>
          </select>
        </label>
        <button v-if="canReadActivity" type="button" class="secondary" @click="open('activity-journal')">
          <AdminIcon name="audit" :size="15" />{{ t('View audit log', 'Voir le journal d’audit') }}
        </button>
      </div>
    </div>

    <div class="account-tools-tabs" role="group" :aria-label="t('Account tool groups', 'Groupes d’outils de compte')">
      <button v-for="key in availableGroups" :key="key" type="button" :aria-pressed="group === key" @click="group = key">
        {{ t(groups[key][0], groups[key][1]) }}
        <span v-if="key === 'all'">{{ tools.length }}</span>
      </button>
    </div>

    <div class="account-tools-grid">
      <article v-for="item in visibleTools" :key="item.tool.id" class="account-tool-card">
        <div class="account-tool-heading">
          <span class="account-tool-icon"><AdminIcon :name="item.icon" :size="17" /></span>
          <h2>{{ t(item.title[0], item.title[1]) }}</h2>
        </div>
        <p>{{ t(item.description[0], item.description[1]) }}</p>
        <span v-if="awaitingReview(item.tool.id)" class="status-pill warning">{{ t('Pending action', 'Action en attente') }}</span>
        <button type="button" class="secondary account-tool-action" :class="{ 'account-tool-action--primary': item.tool.id === 'owner-create-personnel' }"
          :disabled="!item.tool.supported" @click="open(item.tool.id)">
          {{ t(item.action[0], item.action[1]) }}<AdminIcon name="arrow_forward" :size="14" />
        </button>
      </article>
    </div>

    <section v-if="canReadActivity" class="account-tools-activity" :aria-label="t('Recent tool activity', 'Activité récente des outils')">
      <div class="account-activity-heading">
        <h2>{{ t('Recent tool activity', 'Activité récente des outils') }}</h2>
        <div>
          <button type="button" class="icon-button secondary" :disabled="!online || loading"
            :aria-label="t('Refresh recent activity', 'Actualiser l’activité récente')" @click="refresh++">
            <AdminIcon name="refresh" :size="15" :class="{ spinning: loading }" />
          </button>
          <button type="button" class="text-button" @click="open('activity-journal')">
            {{ t('View full history', 'Voir tout l’historique') }}<AdminIcon name="arrow_forward" :size="14" />
          </button>
        </div>
      </div>
      <p v-if="failure" class="account-activity-state" role="status">{{ displayAdminError(failure, t('Could not refresh account activity.', 'Impossible d’actualiser l’activité des comptes.')) }}</p>
      <p v-else-if="!online" class="account-activity-state" role="status">{{ t('Reconnect to refresh account activity.', 'Reconnectez-vous pour actualiser l’activité des comptes.') }}</p>
      <p v-else-if="loading && !loaded" class="account-activity-state" role="status">{{ t('Loading account activity…', 'Chargement de l’activité des comptes…') }}</p>
      <p v-else-if="loaded && !rows.length" class="account-activity-state" role="status">{{ t('No recent account activity.', 'Aucune activité récente des comptes.') }}</p>

      <div v-if="rows.length" class="resource-table-wrap" role="region" tabindex="0" :aria-label="t('Recent account events', 'Événements récents des comptes')">
        <table class="resource-table">
          <thead>
            <tr>
              <th scope="col">{{ t('Activity', 'Activité') }}</th>
              <th scope="col">{{ t('Date and time', 'Date et heure') }}</th>
              <th scope="col">{{ t('Performed by', 'Effectuée par') }}</th>
              <th scope="col">{{ t('Result', 'Résultat') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="String(row.id)">
              <td>{{ activityActionLabel(row.action, adminLanguage) }}</td>
              <td>{{ recordedAt(row.createdAt) }}</td>
              <td>{{ activityActorLabel(row, adminLanguage) }}</td>
              <td><span class="status-pill" :class="phaseTone(row.phase)">{{ activityResultLabel(row.phase, adminLanguage, row.action) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.account-tools-toolbar, .account-tools-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 12px; }
.account-tools-toolbar { justify-content: space-between; }
.account-tools-heading-text :slotted(h1) { margin: 0 0 3px; font-size: 25px; letter-spacing: -.025em; }
.account-tools-toolbar p { margin: 0; color: var(--muted); font-size: 13px; }
.account-tools-actions .workspace-tool-picker { width: auto; margin: 0; }
.account-tools-actions .account-tools-picker { position: relative; }
.account-tools-picker > .admin-icon { position: absolute; inset-block-start: 50%; inset-inline-start: 9px; transform: translateY(-50%); pointer-events: none; color: var(--muted); }
.account-tools-actions select { max-width: 100%; padding-inline-start: 29px; }
.account-tools-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 6px;
  margin: 10px 0 14px;
  border-bottom: 1px solid var(--line);
}
.account-tools-tabs button {
  min-height: 36px;
  padding: 5px 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
}
.account-tools-tabs button:hover { background: var(--dispatch-tint); }
.account-tools-tabs button[aria-pressed="true"] { border-color: var(--ink); color: var(--ink); font-weight: 700; }
.account-tools-tabs span { display: inline-block; padding: 1px 5px; border-radius: 5px; background: var(--dispatch-tint); font-size: 11px; }
.account-tools-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.account-tool-card {
  display: flex;
  flex-direction: column;
  align-items: start;
  gap: 8px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: var(--dispatch-card-radius);
  background: var(--dispatch-header-wash);
  box-shadow: var(--dispatch-card-shadow);
}
.account-tool-heading { display: flex; align-items: center; gap: 8px; }
.account-tool-heading h2, .account-activity-heading h2 { margin: 0; color: var(--ink); font-size: 14px; font-weight: 680; }
.account-tool-icon { display: grid; place-items: center; flex: 0 0 29px; width: 29px; height: 29px; border-radius: 6px; background: var(--surface); color: var(--ink-soft); }
.account-tool-card p { margin: 0 0 3px; color: var(--ink-soft); font-size: 13px; }
.account-tool-card .account-tool-action { justify-content: center; gap: 8px; width: 100%; margin-top: auto; min-height: 31px; padding: 4px 8px; text-align: center; }
.account-tool-card .account-tool-action--primary { border-color: var(--dispatch-bar); background: var(--dispatch-bar); color: #fffdfa; }
.account-tool-card .account-tool-action--primary:hover:not(:disabled) { background: var(--ink-soft); color: #fffdfa; }
.account-tools-activity { margin-top: 16px; border: 1px solid var(--line); border-radius: var(--dispatch-card-radius); background: var(--surface); box-shadow: var(--dispatch-card-shadow); }
.account-activity-heading { border-radius: var(--dispatch-card-radius) var(--dispatch-card-radius) 0 0; background: var(--dispatch-header-wash); }
.account-activity-heading, .account-activity-heading > div { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 9px; }
.account-activity-heading { justify-content: space-between; padding: 7px 11px; }
.account-activity-heading button { min-height: 29px; padding: 3px 6px; font-size: 12px; }
.account-activity-heading .icon-button { height: 29px; width: 29px; }
.account-activity-state { margin: 0; padding: 10px 11px; color: var(--muted); font-size: 12px; }
.account-tools-activity .resource-table-wrap { margin: 0; }
@media (max-width: 1040px) {
  .account-tools-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 580px) {
  .account-tools-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
