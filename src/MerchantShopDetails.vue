<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import { formatAdminCode } from './adminControlCopy'
import type { AdminControlRequest } from './adminControls'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { readMerchantStore, type MerchantStoreState } from './merchantStore'

export type MerchantShopSummary = {
  id: string
  name: string
  status: string
  ownerUserId?: string | null
  supportReference?: string | null
  commissionRateBps: number
  walletProvider?: string | null
  createdAt?: string
  updatedAt?: string
}

const props = defineProps<{
  merchant: MerchantShopSummary
  request: AdminControlRequest
  refreshKey: number
  canManageTeam: boolean
  canAssist: boolean
}>()
const emit = defineEmits<{
  openStore: []
  openTeam: []
  openOwner: [ownerUserId: string]
  openListings: []
  assist: [mode: 'library' | 'custom']
}>()

const shopReference = computed(() => props.merchant.supportReference || referenceText(props.merchant, 'id', ''))
const commission = computed(() => Number.isFinite(props.merchant.commissionRateBps)
  ? new Intl.NumberFormat(adminLanguage.value, { style: 'percent', maximumFractionDigits: 2 }).format(props.merchant.commissionRateBps / 10_000)
  : '—')
const wallet = computed(() => {
  const provider = props.merchant.walletProvider
  if (!provider) return t('Not configured', 'Non configuré')
  const normalized = provider.toUpperCase()
  return ['YAS_TOGO', 'MOOV_AFRICA', 'KKIAPAY'].includes(normalized) ? formatAdminCode(normalized, adminLanguage.value) : provider
})
const store = ref<MerchantStoreState>()
const loading = ref(false)
const retry = ref(0)

watch([() => props.merchant.id, () => props.refreshKey, retry], async ([merchantId], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  if (store.value?.merchantId !== merchantId) store.value = undefined
  loading.value = true
  try {
    const state = await readMerchantStore(merchantId, props.request)
    if (current) store.value = state
  } catch {
    if (current) store.value = undefined
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <aside class="detail-card record-preview merchant-shop-detail" tabindex="-1"
    :aria-label="t('Merchant detail', 'Détail du commerçant')">
    <p class="eyebrow">{{ t('Merchant detail', 'Détail du commerçant') }}</p>
    <h3>{{ merchant.name }}</h3>
    <dl>
      <div>
        <dt>{{ t('Shop support reference', 'Référence assistance') }}</dt>
        <dd>
          <CopyableReference v-if="shopReference" plain :reference="shopReference"
            :label="t('Copy shop support reference', 'Copier la référence assistance')" />
          <span v-else>—</span>
        </dd>
      </div>
      <div>
        <dt>{{ t('Merchant status', 'Statut du commerçant') }}</dt>
        <dd>{{ formatAdminCode(merchant.status, adminLanguage) }}</dd>
      </div>
      <div>
        <dt>{{ t('Orders now', 'Commandes actuellement') }}</dt>
        <dd>
          <span v-if="store">{{ store.canAcceptOrders ? t('Accepting orders', 'Accepte les commandes') : t('Not accepting orders', 'N’accepte pas de commandes') }}</span>
          <span v-else-if="loading" role="status">{{ t('Loading…', 'Chargement…') }}</span>
          <button v-else class="text-button" type="button" @click="retry++">{{ t('Status unavailable · Retry', 'État indisponible · Réessayer') }}</button>
        </dd>
      </div>
      <div v-if="store?.timezone"><dt>{{ t('Time zone', 'Fuseau horaire') }}</dt><dd>{{ store.timezone }}</dd></div>
      <div><dt>{{ t('Commission', 'Commission') }}</dt><dd>{{ commission }}</dd></div>
      <div><dt>{{ t('Wallet', 'Portefeuille') }}</dt><dd>{{ wallet }}</dd></div>
      <div v-if="merchant.createdAt"><dt>{{ t('Shop created', 'Création de la boutique') }}</dt><dd>{{ formatAdminDateTime(merchant.createdAt) }}</dd></div>
    </dl>

    <section class="shop-detail-action-group" :aria-label="t('Shop tools', 'Outils de la boutique')">
      <h4>{{ t('Shop tools', 'Outils de la boutique') }}</h4>
      <button class="text-button" type="button" @click="emit('openListings')">
        {{ t('View shop offers', 'Voir les offres de la boutique') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
      <button class="text-button" type="button" @click="emit('openStore')">
        {{ t('Hours and availability', 'Horaires et disponibilité') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
      <button class="text-button" type="button" @click="emit('openTeam')">
        {{ canManageTeam ? t('Manage team', 'Gérer l’équipe') : t('View team', 'Voir l’équipe') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
      <button v-if="merchant.ownerUserId" class="text-button" type="button" @click="emit('openOwner', merchant.ownerUserId)">
        {{ t('View owner account', 'Voir le compte du propriétaire') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
    </section>

    <section v-if="canAssist" class="shop-detail-action-group" :aria-label="t('Shop support', 'Assistance boutique')">
      <h4>{{ t('Shop support', 'Assistance boutique') }}</h4>
      <button class="secondary" type="button" @click="emit('assist', 'library')">
        {{ t('Add from the Sequo catalog', 'Ajouter depuis le catalogue Sequo') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
      <button class="text-button" type="button" @click="emit('assist', 'custom')">
        {{ t('Create an offer manually', 'Créer une offre manuellement') }}<AdminIcon name="chevron_right" :size="14" />
      </button>
    </section>
  </aside>
</template>

<style scoped>
.shop-detail-action-group {
  display: grid;
  justify-items: start;
  gap: 5px;
  border-top: 1px solid var(--border);
  margin-block-start: 12px;
  padding-block-start: 10px;
}
.shop-detail-action-group h4 { margin: 0 0 3px; }
.shop-detail-action-group button { text-align: start; }
</style>
