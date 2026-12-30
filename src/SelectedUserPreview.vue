<script setup lang="ts">
import CopyableReference from './CopyableReference.vue'
import { computed, useId } from 'vue'
import AccountProviderCard from './AccountProviderCard.vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { referenceText } from './adminReferences'
import type { AdminUserRow } from './adminDirectory'
import { userDisplayName, userInitials, userRoleLabel, userState } from './adminUserDisplay'

const props = defineProps<{ user: AdminUserRow; disabled?: boolean }>()
const emit = defineEmits<{ 'open-details': [userId: string] }>()
const titleId = useId()
const name = computed(() => userDisplayName(props.user))
const initials = computed(() => userInitials(props.user))
const state = computed(() => userState(props.user))
const roles = computed(() => props.user.roles.map(userRoleLabel).join(', '))
const publicReference = computed(() => referenceText({
  userId: props.user.id, userReference: props.user.publicReference,
}, 'userId', ''))
</script>

<template>
  <aside class="record-preview record-preview--body-scroll selected-user-preview" tabindex="-1" :aria-labelledby="titleId">
    <header class="user-summary-heading">
      <p class="user-summary-caption">{{ t('Selected account', 'Compte sélectionné') }}</p>
      <div class="user-summary-identity">
        <span class="user-directory-avatar user-directory-avatar--large" aria-hidden="true">
          <template v-if="initials">{{ initials }}</template>
          <AdminIcon v-else name="person" :size="19" />
        </span>
        <div>
          <h3 :id="titleId">{{ name }}</h3>
          <p class="user-summary-reference">
            <CopyableReference plain :reference="publicReference"
              :label="t('Copy account reference', 'Copier la référence du compte')">
              <template #empty>{{ t('Reference unavailable', 'Référence indisponible') }}</template>
            </CopyableReference>
          </p>
        </div>
      </div>
      <span class="status-pill" :class="state.tone">{{ state.label }}</span>
      <button class="user-summary-action" type="button" :disabled="disabled" @click="emit('open-details', user.id)">
        {{ t('Open full profile', 'Ouvrir le profil complet') }}
        <AdminIcon name="arrow_forward" :size="16" />
      </button>
    </header>
    <div class="record-preview-body user-summary-body">
      <div class="user-summary-provider">
        <p>{{ t('Sign-in method', 'Méthode de connexion') }}</p>
        <AccountProviderCard :provider="user.provider" compact />
      </div>
      <dl class="user-summary-details">
        <div v-if="user.email">
          <dt>{{ t('Email', 'E-mail') }}</dt>
          <dd><CopyableReference plain :reference="user.email" :label="t('Copy email address', 'Copier l’adresse e-mail')" /></dd>
        </div>
        <div v-if="user.phoneNumber">
          <dt>{{ t('Phone', 'Téléphone') }}</dt>
          <dd><CopyableReference plain :reference="user.phoneNumber" :label="t('Copy phone number', 'Copier le numéro de téléphone')" /></dd>
        </div>
        <div>
          <dt>{{ t('Roles', 'Rôles') }}</dt>
          <dd>{{ roles || t('No roles', 'Aucun rôle') }}</dd>
        </div>
      </dl>
    </div>
  </aside>
</template>

<style scoped>
.selected-user-preview { border: 1px solid var(--line); border-top: 3px solid var(--dispatch-bar, var(--ink)); border-radius: var(--dispatch-card-radius); background: var(--surface); box-shadow: var(--dispatch-card-shadow); }
.selected-user-preview :is(h3, p, dd) { margin: 0; overflow-wrap: anywhere; }
.user-summary-heading { flex: 0 0 auto; display: grid; justify-items: start; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--line); background: var(--dispatch-header-wash); }
.user-summary-caption { padding: 2px 6px; border-radius: 4px; background: var(--dispatch-selected); color: var(--ink-soft); font-size: 10px; font-weight: 680; text-transform: uppercase; }
.user-summary-identity { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 9px; min-width: 0; }
.user-summary-identity h3 { margin: 0 0 1px; color: var(--ink); font-size: 15px; line-height: 1.3; }
.user-summary-reference { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.user-summary-heading .status-pill { padding: 1px 7px; border-radius: 999px; font-size: 11px; }
.selected-user-preview .user-summary-action {
  justify-content: center;
  gap: 8px;
  min-height: 34px;
  width: 100%;
  padding: 5px 9px;
  background: var(--dispatch-bar);
  color: #fffdfa;
  text-align: start;
}
.selected-user-preview .user-summary-action:hover { background: var(--ink-soft); }
.user-summary-body { padding: 0 14px 4px; }
.user-summary-provider { padding-block: 9px; border-bottom: 1px solid var(--line); }
.user-summary-provider > p { margin-bottom: 3px; color: var(--muted); font-size: 11px; }
.user-summary-details > div { grid-template-columns: minmax(3.75rem, auto) minmax(0, 1fr); gap: 8px; padding-block: 8px; border-color: var(--line); }
.user-summary-details > div:last-child { border-bottom: 0; }
.user-summary-details dt { color: var(--muted); }
.user-summary-details dd { color: var(--ink-soft); }
</style>
