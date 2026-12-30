<script setup lang="ts">
import { computed } from 'vue'
import AdminIcon from './AdminIcon.vue'
import AccountProviderCard from './AccountProviderCard.vue'
import SelectedUserPreview from './SelectedUserPreview.vue'
import { t } from './adminLocale'
import { referenceText } from './adminReferences'
import { userDirectoryRoles, userGroups, type AdminUserRow, type RoleCode, type UserDirectoryCounts, type UserGroup, type UserStateFilter } from './adminDirectory'
import { userDisplayName, userInitials, userRoleLabel, userState } from './adminUserDisplay'
import { revealStackedRecord } from './recordPreview'
import { workspaceText as w } from './workspaceFrench'

const props = defineProps<{
  users: AdminUserRow[]
  counts?: UserDirectoryCounts
  loading: boolean
  loaded: boolean
  error: string
  page: number
  hasNext: boolean
}>()
const query = defineModel<string>('query', { required: true })
const activeGroup = defineModel<UserGroup>('group', { required: true })
const stateFilter = defineModel<UserStateFilter>('state', { required: true })
const roleFilter = defineModel<'ALL' | RoleCode>('role', { required: true })
const selectedId = defineModel<string>('selectedId', { required: true })
const emit = defineEmits<{ openDetails: [id: string]; changePage: [page: number] }>()

const selected = computed(() => props.users.find(user => user.id === selectedId.value) ?? props.users[0])
const rows = computed(() => props.users.map(user => ({
  user,
  name: userDisplayName(user),
  initials: userInitials(user),
  secondary: user.displayName?.trim() && (user.email || user.phoneNumber) || referenceText(user, 'id', ''),
  state: userState(user),
})))
const groupLabels: Record<UserGroup, readonly [string, string]> = {
  all: ['All users', 'Tous les utilisateurs'],
  customers: ['Customers', 'Clients'],
  relay: ['Relay operators', 'Opérateurs de point relais'],
  merchants: ['Merchants', 'Commerçants'],
  admins: ['Admins', 'Administrateurs'],
}
const stateOptions = [
  { id: 'all', label: ['All states', 'Tous les états'] },
  { id: 'active', label: ['Active', 'Actif'] },
  { id: 'inactive', label: ['Inactive', 'Inactif'] },
  { id: 'pending', label: ['Pending', 'En attente'] },
  { id: 'locked', label: ['Locked', 'Verrouillé'] },
  { id: 'suspended', label: ['Suspended', 'Suspendu'] },
  { id: 'deleted', label: ['Deleted', 'Supprimé'] },
] as const
const groupRoles: Record<Exclude<UserGroup, 'all'>, readonly RoleCode[]> = {
  customers: ['CUSTOMER'],
  relay: ['RELAY_PARTNER'],
  merchants: ['MERCHANT_OWNER', 'MERCHANT_STAFF'],
  admins: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
}
const roleOptions = computed(() => activeGroup.value === 'all' ? userDirectoryRoles : groupRoles[activeGroup.value])
const number = (value: number) => value.toLocaleString(t('en-US', 'fr-FR'))
function selectGroup(group: UserGroup) {
  if (activeGroup.value === group) return
  activeGroup.value = group
  roleFilter.value = 'ALL'
}
function selectUser(id: string, event: Event) {
  selectedId.value = id
  void revealStackedRecord(event)
}
</script>

<template>
  <section class="users-directory" :aria-label="w('Users and roles')">
    <div class="users-directory-tabs" role="group" :aria-label="t('User groups', 'Groupes d’utilisateurs')">
      <button v-for="group in userGroups" :key="group" type="button" class="users-directory-tab"
        :aria-pressed="activeGroup === group" @click="selectGroup(group)">
        {{ t(groupLabels[group][0], groupLabels[group][1]) }}
        <span v-if="counts">{{ number(counts[group]) }}</span>
      </button>
    </div>

    <div class="split-panel users-split-panel record-split-view" :class="{ 'users-split-panel--preview': selected }">
      <div class="users-directory-main">
        <div class="filters users-directory-filters">
          <label class="search-field users-search">
            <AdminIcon name="search" :size="16" />
            <input v-model="query" type="search" maxlength="160" :aria-label="w('Search all users')"
              :placeholder="w('Search by name, email, phone or reference')" />
          </label>
          <select v-model="stateFilter" :aria-label="t('Filter users by state', 'Filtrer les utilisateurs par état')">
            <option v-for="state in stateOptions" :key="state.id" :value="state.id">{{ t(state.label[0], state.label[1]) }}</option>
          </select>
          <select v-model="roleFilter" :aria-label="w('Filter users by role')">
            <option value="ALL">{{ w('All roles') }}</option>
            <option v-for="role in roleOptions" :key="role" :value="role">{{ userRoleLabel(role) }}</option>
          </select>
        </div>

        <p v-if="error && !loaded" class="error-text" role="alert">{{ error }}</p>
        <p v-else-if="loading && !loaded" class="users-directory-empty" role="status">{{ w('Loading users…') }}</p>
        <div v-else-if="!rows.length" class="users-directory-empty" role="status">
          <AdminIcon name="groups" :size="24" />
          <p>{{ w('No users match this search.') }}</p>
        </div>

        <div v-if="rows.length" class="resource-table-wrap users-table" role="region" tabindex="0"
          :aria-label="t('User directory results', 'Résultats de l’annuaire')">
          <table class="resource-table" :aria-label="w('Users and roles')">
            <thead>
              <tr>
                <th scope="col">{{ w('User') }}</th>
                <th scope="col">{{ w('Provider') }}</th>
                <th scope="col">{{ w('Roles') }}</th>
                <th scope="col" class="user-state-cell">{{ w('State') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.user.id" :class="{ 'row-selected': selected?.id === row.user.id }"
                @click="selectUser(row.user.id, $event)">
                <th scope="row">
                  <button class="text-button user-row-select" type="button" :aria-pressed="selected?.id === row.user.id"
                    @click.stop="selectUser(row.user.id, $event)">
                    <span class="user-directory-avatar" aria-hidden="true">
                      <template v-if="row.initials">{{ row.initials }}</template>
                      <AdminIcon v-else name="person" :size="15" />
                    </span>
                    <span class="user-row-identity">
                      <strong>{{ row.name }}</strong>
                      <small v-if="row.secondary !== row.name">{{ row.secondary }}</small>
                    </span>
                  </button>
                </th>
                <td><AccountProviderCard :provider="row.user.provider" compact /></td>
                <td>
                  <span v-if="!row.user.roles.length" class="users-no-roles">{{ t('No roles', 'Aucun rôle') }}</span>
                  <div v-else class="user-role-list">
                    <span v-for="role in row.user.roles" :key="role" class="user-role-chip">{{ userRoleLabel(role) }}</span>
                  </div>
                </td>
                <td class="user-state-cell"><span class="user-directory-state" :class="row.state.tone">{{ row.state.label }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <nav v-if="page || hasNext" class="users-directory-pages" :aria-label="w('User pages')">
          <button type="button" class="secondary" :disabled="page === 0" :aria-disabled="loading"
            @click="!loading && emit('changePage', page - 1)">{{ w('Previous') }}</button>
          <span aria-live="polite">{{ w('Page') }} {{ number(page + 1) }}</span>
          <button type="button" class="secondary" :disabled="!hasNext" :aria-disabled="loading"
            @click="!loading && emit('changePage', page + 1)">{{ w('Next') }}</button>
        </nav>
      </div>
      <SelectedUserPreview v-if="selected" :user="selected" @open-details="emit('openDetails', $event)" />
    </div>
  </section>
</template>

<style scoped>
.users-directory-tabs { display: flex; flex-wrap: wrap; gap: 3px 8px; border-bottom: 1px solid var(--line); }
.users-directory-tabs .users-directory-tab {
  gap: 6px;
  min-height: 38px;
  padding: 6px 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
}
.users-directory-tab:hover { background: var(--dispatch-tint); }
.users-directory-tab[aria-pressed="true"] { border-bottom-color: var(--ink); color: var(--ink); font-weight: 700; }
.users-directory-tab span {
  padding: 1px 5px;
  border-radius: 7px;
  background: var(--dispatch-tint);
  color: var(--ink-soft);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.users-directory-tabs .users-directory-tab[aria-pressed="true"] span { background: var(--dispatch-selected); }
.users-directory-main { min-width: 0; }
.users-directory-filters { display: grid; grid-template-columns: minmax(0, 1fr) max-content minmax(0, max-content); gap: 8px; margin: 0 0 12px; }
.users-directory .users-search { min-width: 0; }
.users-directory .users-search input { width: 100%; min-width: 0; }
.users-directory-filters select { max-width: 20ch; height: 36px; }
.users-table { border: 1px solid var(--line); border-radius: var(--dispatch-card-radius); background: var(--surface); box-shadow: var(--dispatch-card-shadow); }
.users-table thead th { background: var(--dispatch-header-wash); }
.users-table tbody tr:nth-child(even):not(.row-selected, :hover) { background: var(--dispatch-table-wash); }
.users-table th[scope="row"] { border-top: 0; text-align: start; white-space: normal; }
.users-table th, .users-table td { vertical-align: middle; }
.users-table tbody tr:last-child > * { border-bottom: 0; }
.users-table .user-row-select {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 0;
  color: var(--ink);
  text-align: start;
}
.user-row-identity { display: grid; gap: 2px; min-width: 0; }
.user-row-identity strong { font-weight: 650; }
.user-row-identity small { color: var(--muted); font-weight: 400; }
.user-role-list { display: flex; flex-wrap: wrap; gap: 3px; align-items: baseline; }
.user-role-chip { padding: 2px 6px; border: 1px solid var(--line); border-radius: 999px; background: var(--dispatch-paper); font-size: 11px; line-height: 1.25; }
.users-no-roles { color: var(--muted); }
.users-table :deep(.account-provider-card.is-compact) {
  gap: 4px;
  padding: 1px 5px;
  border: 1px solid var(--line);
  border-radius: 5px;
  background: var(--surface);
}
.users-table :deep(.is-compact .provider-mark) { width: 15px; height: 16px; border: 0; background: transparent; }
.users-table .user-state-cell { text-align: end; }
.user-directory-state { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; }
.user-directory-state::before { content: ""; flex: 0 0 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--muted); }
.user-directory-state.positive::before { background: var(--dispatch-positive); }
.user-directory-state.warning::before { background: #a8833d; }
.user-directory-state.negative::before { background: #aa5754; }
.users-directory-empty {
  display: grid;
  place-items: center;
  gap: 7px;
  min-height: 115px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 6px;
  color: var(--muted);
  background: var(--surface);
  text-align: center;
}
.users-directory-pages { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 10px; }
@media (max-width: 680px) {
  .users-directory-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .users-directory .users-search { grid-column: 1 / -1; }
  .users-directory-filters select { max-width: 100%; }
}
</style>
