<script setup lang="ts">
import CopyableReference from './CopyableReference.vue'
import { computed, useId } from 'vue'
import AccountProviderCard from './AccountProviderCard.vue'
import AdminIcon from './AdminIcon.vue'
import { adminLanguage, t } from './adminLocale'
import { formatAdminCode } from './adminControlCopy'
import { referenceText } from './adminReferences'
import { workspaceText } from './workspaceFrench'

const props = defineProps<{
  user: {
    id: string
    displayName?: string | null
    email?: string | null
    phoneNumber?: string | null
    publicReference?: string | null
    provider?: string | null
    status: string
    active: boolean
    roles: readonly string[]
  }
  disabled?: boolean
}>()
const emit = defineEmits<{ 'open-details': [userId: string] }>()
const titleId = useId()
const name = computed(() =>
  props.user.displayName?.trim() || props.user.email || props.user.phoneNumber || t('Unnamed user', 'Utilisateur sans nom'),
)
const initials = computed(() => props.user.displayName?.trim().split(/\s+/u).slice(0, 2)
  .map(word => [...word][0]?.toLocaleUpperCase()).join('') || '')
const publicReference = computed(() => referenceText({
  userId: props.user.id, userReference: props.user.publicReference,
}, 'userId', ''))

const state = computed(() => {
  const { active, status } = props.user
  switch (status) {
    case 'ACTIVE': return active
      ? { label: t('Active', 'Actif'), tone: 'positive' }
      : { label: t('Inactive', 'Inactif'), tone: 'warning' }
    case 'LOCKED': return { label: t('Locked', 'Verrouillé'), tone: 'warning' }
    case 'SUSPENDED': return { label: t('Suspended', 'Suspendu'), tone: 'negative' }
    case 'DELETED': return { label: t('Deleted', 'Supprimé'), tone: 'negative' }
    case 'PENDING': return { label: t('Pending', 'En attente'), tone: 'warning' }
    default: return { label: t('Status unavailable', 'Statut indisponible'), tone: 'neutral' }
  }
})
const roleLabels = new Map([
  ['CUSTOMER', 'Customer'],
  ['COURIER', 'Courier'],
  ['MERCHANT_OWNER', 'Merchant owner'],
  ['MERCHANT_STAFF', 'Merchant staff'],
  ['RELAY_PARTNER', 'Relay partner'],
  ['SUPPORT_AGENT', 'Legacy support (read only)'],
  ['ADMIN', 'Operations (support included)'],
  ['STAFF_MANAGER', 'Staff manager'],
  ['SUPER_ADMIN', 'Owner'],
])
const roles = computed(() => props.user.roles.map(role =>
  roleLabels.has(role) ? workspaceText(roleLabels.get(role)!) : formatAdminCode(role, adminLanguage.value),
).join(', '))
</script>

<template>
  <aside class="detail-card selected-user-preview" :aria-labelledby="titleId">
    <p class="eyebrow">{{ t('Selected account', 'Compte sélectionné') }}</p>
    <div class="user-summary-identity">
      <span class="user-summary-avatar" aria-hidden="true">
        <template v-if="initials">{{ initials }}</template>
        <AdminIcon v-else name="account_circle" :size="19" />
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
    <AccountProviderCard :provider="user.provider" />
    <dl class="user-summary-details">
      <div v-if="user.email && user.email !== name">
        <dt>{{ t('Email', 'E-mail') }}</dt>
        <dd><CopyableReference plain :reference="user.email" :label="t('Copy email address', 'Copier l’adresse e-mail')" /></dd>
      </div>
      <div v-if="user.phoneNumber && user.phoneNumber !== name">
        <dt>{{ t('Phone', 'Téléphone') }}</dt>
        <dd><CopyableReference plain :reference="user.phoneNumber" :label="t('Copy phone number', 'Copier le numéro de téléphone')" /></dd>
      </div>
      <div v-if="roles">
        <dt>{{ t('Roles', 'Rôles') }}</dt>
        <dd>{{ roles }}</dd>
      </div>
    </dl>
    <button class="secondary user-summary-action" type="button" :disabled="disabled" @click="emit('open-details', user.id)">
      {{ t('See more', 'Voir plus') }}
      <AdminIcon name="chevron_right" :size="16" />
    </button>
  </aside>
</template>

<style scoped>
.selected-user-preview {
  display: grid;
  align-content: start;
  align-self: start;
  justify-items: start;
  gap: 11px;
  min-width: 0;
  border-top: 3px solid var(--dispatch-row-marker, var(--green));
}
.selected-user-preview :is(h3, p) { margin: 0; overflow-wrap: anywhere; }
.user-summary-identity { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; min-width: 0; }
.user-summary-identity h3 { margin-bottom: 2px; line-height: 1.3; }
.user-summary-reference { color: var(--muted); font-variant-numeric: tabular-nums; }
.user-summary-avatar {
  display: grid;
  place-items: center;
  width: 39px;
  height: 39px;
  color: var(--green-ink);
  background: var(--dispatch-attention, var(--surface));
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  font-size: 15px;
  font-weight: 700;
}
.selected-user-preview :deep(.account-provider-card), .user-summary-details, .user-summary-action { width: 100%; }
.user-summary-details > div { grid-template-columns: minmax(3.75rem, auto) minmax(0, 1fr); gap: 8px; }
.user-summary-action { justify-content: space-between; }
</style>
