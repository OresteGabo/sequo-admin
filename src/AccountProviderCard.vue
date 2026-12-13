<script setup lang="ts">
import { computed } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import googleMark from './assets/providers/google.svg'
import appleMark from './assets/providers/apple.svg'
import facebookMark from './assets/providers/facebook.svg'

const props = defineProps<{
  provider?: string | null
  compact?: boolean
}>()

const providerDetails = computed(() => {
  switch (props.provider?.trim().toUpperCase()) {
    case 'GOOGLE': return { label: 'Google', mark: googleMark }
    case 'APPLE': return { label: 'Apple', mark: appleMark }
    case 'FACEBOOK': return { label: 'Facebook', mark: facebookMark }
    case 'EMAIL': return { label: t('Email', 'E-mail'), icon: 'mail' }
    case 'PASSKEY': return { label: t('Passkey', 'Clé d’accès'), icon: 'lock' }
    default: return { label: t('Sign-in method unavailable', 'Méthode de connexion indisponible'), icon: 'help' }
  }
})
</script>

<template>
  <div class="account-provider-card" :class="{ 'is-compact': compact }">
    <span class="provider-mark" aria-hidden="true">
      <img v-if="providerDetails.mark" :src="providerDetails.mark" alt="" width="24" height="24" />
      <AdminIcon v-else-if="providerDetails.icon" :name="providerDetails.icon" :size="compact ? 14 : 20" />
    </span>
    <span class="provider-copy">
      <span v-if="!compact" class="provider-label">{{ t('Sign-in method', 'Méthode de connexion') }}</span>
      <span class="provider-name">{{ providerDetails.label }}</span>
    </span>
  </div>
</template>

<style scoped>
.account-provider-card {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 6px;
  color: var(--ink);
  background: var(--surface);
}
.provider-mark {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 5px;
  color: var(--green-ink);
  background: #fff;
}
.provider-mark img { width: 21px; height: 21px; object-fit: contain; }
.provider-copy { display: grid; min-width: 0; gap: 2px; overflow-wrap: anywhere; }
.provider-label { color: var(--muted); font-size: 11px; }
.provider-name { font-size: 14px; font-weight: 650; }
.account-provider-card.is-compact {
  display: inline-flex;
  max-width: 100%;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
}
.is-compact .provider-mark { width: 23px; height: 23px; border-radius: 4px; }
.is-compact .provider-mark img { width: 14px; height: 14px; }
.is-compact .provider-name { font-size: 12px; font-weight: 550; }
</style>
