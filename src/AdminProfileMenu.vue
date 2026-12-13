<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import AccountProviderCard from './AccountProviderCard.vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { adminTierLabel } from './adminPermissions'
import { workspaceText } from './workspaceFrench'

defineProps<{
  account: {
    displayName?: string | null
    email?: string | null
    phoneNumber?: string | null
    provider?: string | null
    roles: readonly string[]
  }
  initials: string
}>()
const emit = defineEmits<{ signOut: [] }>()
const menuId = useId()
const container = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const open = ref(false)

function toggle() {
  open.value = !open.value
  if (open.value) trigger.value?.focus()
}

function closeOnOutsideClick(event: PointerEvent) {
  if (event.target instanceof Node && !container.value?.contains(event.target)) open.value = false
}

function closeOnFocusLeave(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !container.value?.contains(event.relatedTarget)) open.value = false
}

function closeOnEscape(event: KeyboardEvent) {
  if (!open.value || event.key !== 'Escape') return
  event.stopPropagation()
  open.value = false
  trigger.value?.focus()
}

watch(open, (visible, _previous, onCleanup) => {
  if (!visible) return
  document.addEventListener('pointerdown', closeOnOutsideClick)
  document.addEventListener('keydown', closeOnEscape)
  onCleanup(() => {
    document.removeEventListener('pointerdown', closeOnOutsideClick)
    document.removeEventListener('keydown', closeOnEscape)
  })
})
</script>

<template>
  <div ref="container" class="account-menu" @focusout="closeOnFocusLeave">
    <button
      ref="trigger"
      type="button"
      class="topbar-avatar"
      :aria-label="t('Account menu', 'Menu du compte')"
      :title="t('Account menu', 'Menu du compte')"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      @click="toggle"
    >
      {{ initials }}
    </button>
    <section v-if="open" :id="menuId" class="account-popover" :aria-label="t('Your account', 'Votre compte')">
      <header class="account-popover-heading">
        <h2>{{ account.displayName || workspaceText('Administrator') }}</h2>
        <p v-if="account.email || account.phoneNumber">{{ account.email || account.phoneNumber }}</p>
      </header>
      <dl class="account-popover-data">
        <div>
          <dt>{{ t('Access level', 'Niveau d’accès') }}</dt>
          <dd>{{ workspaceText(adminTierLabel(account.roles)) }}</dd>
        </div>
        <div v-if="account.provider">
          <dt>{{ t('Sign-in provider', 'Fournisseur de connexion') }}</dt>
          <dd><AccountProviderCard :provider="account.provider" compact /></dd>
        </div>
      </dl>
      <slot name="release" />
      <footer class="account-popover-actions">
        <slot name="actions" />
        <button type="button" class="text-button" @click="emit('signOut')">
          <AdminIcon name="logout" :size="17" />{{ workspaceText('Sign out') }}
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.account-menu { position: relative; }
.topbar-avatar {
  display: grid;
  place-items: center;
  inline-size: 34px;
  min-block-size: 34px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: #575247;
  color: #fffdf7;
  font-size: 12px;
  font-weight: 650;
}
.topbar-avatar:hover,
.topbar-avatar[aria-expanded='true'] {
  background: #686153;
  border-color: #9c946e;
}
.account-popover {
  position: absolute;
  inset-block-start: calc(100% + 10px);
  inset-inline-end: 0;
  inline-size: min(292px, calc(100vw - 32px));
  max-block-size: calc(100dvh - 74px);
  overflow: auto;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  box-shadow: 0 8px 26px #26232126;
}
.account-popover-heading { padding: 14px 16px 10px; }
.account-popover-heading h2 { font-size: 15px; line-height: 1.3; overflow-wrap: anywhere; }
.account-popover-heading p { margin-top: 3px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.account-popover-data { display: grid; gap: 8px; margin: 0; padding: 0 16px 14px; }
.account-popover-data > div { display: grid; grid-template-columns: 1fr 1.2fr; align-items: center; gap: 8px; }
.account-popover-data dt { color: var(--muted); font-size: 12px; }
.account-popover-data dd { margin: 0; font-size: 12px; font-weight: 550; overflow-wrap: anywhere; }
.account-popover-actions { display: grid; border-top: 1px solid var(--line); background: var(--dispatch-tint); padding: 5px 9px; }
.account-popover-actions button,
.account-popover-actions :deep(.apple-link-trigger) {
  justify-content: flex-start;
  margin: 0;
  padding: 6px 7px;
  color: var(--ink-soft);
  gap: 8px;
  text-align: start;
}
</style>
