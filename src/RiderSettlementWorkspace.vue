<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import RiderPayHistory from './RiderPayHistory.vue'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { referenceText } from './adminReferences'
import { matchFleetSearch } from './liveFleet'
import { formatPaymentCfa } from './paymentDisplay'
import { revealStackedRecord } from './recordPreview'
import { readRiderSettlements, type ReceivingAccount, type RiderSettlement, type RiderSettlements } from './riderSettlements'

const props = defineProps<{
  request: AdminControlRequest
  online: boolean
  active: boolean
  live: boolean
  canReviewAccounts: boolean
}>()
const emit = defineEmits<{
  openRider: [rider: { id: string; displayName?: string | null }]
  openFinance: []
}>()

type Focus = 'all' | 'accountReview' | 'holds' | 'corrections' | 'reconciliation'
type Tab = 'payout' | 'earnings' | 'history'
type Labels = readonly [string, string]

const data = shallowRef<RiderSettlements>()
const loading = ref(false)
const failed = ref<() => string>()
const search = ref('')
const workforce = ref('')
const focus = ref<Focus>('all')
const selectedId = ref('')
const tab = ref<Tab>('payout')
const focusedTab = ref<Tab>()
const payHistory = ref<InstanceType<typeof RiderPayHistory>>()
const listHeading = useId()
const detailHeading = useId()
let requestVersion = 0

const accountStates: Record<ReceivingAccount['latestStatus'], Labels> = {
  PENDING: ['Account review pending', 'Compte à examiner'],
  VERIFIED: ['Account verified', 'Compte vérifié'],
  REJECTED: ['Account request declined', 'Demande de compte refusée'],
  SUPERSEDED: ['Account request replaced', 'Demande de compte remplacée'],
}
const workforceLabels: Readonly<Record<string, Labels>> = {
  FREELANCER: ['Independent rider', 'Livreur indépendant'],
  SEQUOSALARIED: ['SEQUO employee', 'Salarié SEQUO'],
}
function workforceKey(value?: string | null) {
  return value?.trim().toUpperCase() || 'NOT_SET'
}

function workforceLabel(value: string) {
  const labels = Object.hasOwn(workforceLabels, value) ? workforceLabels[value] : undefined
  return labels ? t(...labels) : t('Employment type unavailable', 'Type de contrat indisponible')
}

function reference(rider: RiderSettlement) {
  return referenceText({ courierId: rider.id, courierReference: rider.publicReference }, 'courierId', '')
}

function riderName(rider: RiderSettlement) {
  return rider.displayName?.trim() || t('Unnamed rider', 'Livreur sans nom')
}

function receivingAccount(rider: RiderSettlement) {
  return props.canReviewAccounts ? rider.payoutAccount ?? undefined : undefined
}

function providerLabel(account: ReceivingAccount) {
  return account.provider === 'YAS_TOGO' ? 'Mixx by Yas' : 'Moov Africa'
}

function money(amount: number) {
  return formatPaymentCfa(amount, adminLanguage.value)
}

function number(value: number) {
  return value.toLocaleString(adminLanguage.value === 'fr' ? 'fr-FR' : 'en-US')
}

function state(rider: RiderSettlement): { label: string; tone: string } {
  const account = receivingAccount(rider)
  if (account?.latestStatus === 'PENDING') return { label: t(...accountStates.PENDING), tone: 'warning' }
  if (rider.reviewRequiredCfa > 0 || rider.unverifiedTransferCfa > 0) return { label: t('Needs reconciliation', 'À rapprocher'), tone: 'warning' }
  if (rider.onHoldCfa > 0) return { label: t('Balance on hold', 'Solde retenu'), tone: 'warning' }
  if (account) {
    return { label: t(...accountStates[account.latestStatus]), tone: account.latestStatus === 'VERIFIED' ? 'positive' : 'neutral' }
  }
  return rider.historyCount
    ? { label: t('Ledger recorded', 'Écritures enregistrées'), tone: 'neutral' }
    : { label: t('No pay entries', 'Aucune écriture'), tone: 'neutral' }
}

const totals = computed(() => data.value?.totals)
const summary = computed(() => [
  { label: t('Available balance', 'Solde disponible'), value: totals.value && money(totals.value.availableBalanceCfa), icon: 'account_balance_wallet' },
  { label: t('Balance on hold', 'Solde retenu'), value: totals.value && money(totals.value.onHoldCfa), icon: 'lock' },
  { label: t('Unconfirmed transfers', 'Versements non confirmés'), value: totals.value && money(totals.value.unverifiedTransferCfa), icon: 'activity' },
  props.canReviewAccounts
    ? { label: t('Receiving accounts to review', 'Comptes de versement à examiner'), value: totals.value?.pendingAccountReviews == null ? undefined : number(totals.value.pendingAccountReviews), icon: 'shield' }
    : { label: t('Needs ledger review', 'Écritures à examiner'), value: totals.value && money(totals.value.reviewRequiredCfa), icon: 'audit' },
])

const focuses = computed(() => [
  { id: 'all', label: t('All riders', 'Tous les livreurs') },
  ...(props.canReviewAccounts ? [{ id: 'accountReview', label: t('Account reviews', 'Comptes à examiner') }] as const : []),
  { id: 'holds', label: t('Held balances', 'Soldes retenus') },
  { id: 'corrections', label: t('Corrections', 'Corrections') },
  { id: 'reconciliation', label: t('Reconciliation', 'Rapprochement') },
] as const)
const tabs = computed(() => [
  { id: 'payout', label: t('Payout & cash', 'Versements et espèces') },
  { id: 'earnings', label: t('Earnings & corrections', 'Rémunération et corrections') },
  { id: 'history', label: t('Ledger history', 'Historique comptable') },
] as const)
const inactiveTabs = computed(() => tabs.value.filter(item => item.id !== tab.value))

function tabId(value: Tab) { return `${detailHeading}-tab-${value}` }
function panelId(value: Tab) { return `${detailHeading}-panel-${value}` }

function moveTabFocus(event: KeyboardEvent, index: number) {
  const count = tabs.value.length
  const positions: Record<string, number> = {
    ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1,
  }
  if (!Object.hasOwn(positions, event.key)) return
  const next = tabs.value[positions[event.key]!]
  if (!next) return
  event.preventDefault()
  document.getElementById(tabId(next.id))?.focus()
}

function resetTabFocus(event: FocusEvent) {
  const list = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) focusedTab.value = undefined
}

const workforceOptions = computed(() => {
  const values = new Set(data.value?.riders.map(rider => workforceKey(rider.workforceType)))
  if (workforce.value) values.add(workforce.value)
  return [...values].sort((a, b) => workforceLabel(a).localeCompare(workforceLabel(b), adminLanguage.value))
})

function matchesFocus(rider: RiderSettlement) {
  if (focus.value === 'accountReview') return receivingAccount(rider)?.latestStatus === 'PENDING'
  if (focus.value === 'holds') return rider.onHoldCfa > 0
  if (focus.value === 'corrections') return rider.correctedEntryCount > 0
  if (focus.value === 'reconciliation') return rider.reviewRequiredCfa > 0 || rider.unverifiedTransferCfa > 0
  return true
}

const visibleRiders = computed(() => (data.value?.riders ?? []).filter(rider => matchesFocus(rider) &&
  (!workforce.value || workforceKey(rider.workforceType) === workforce.value) &&
  matchFleetSearch(search.value, [riderName(rider), reference(rider)]),
))
const selected = computed(() => visibleRiders.value.find(rider => rider.id === selectedId.value) ?? visibleRiders.value[0])
const account = computed(() => selected.value ? receivingAccount(selected.value) : undefined)
const detailState = computed(() => selected.value ? state(selected.value) : undefined)

function selectRider(rider: RiderSettlement, event: Event) {
  selectedId.value = rider.id
  void revealStackedRecord(event)
}

async function load() {
  if (!props.active || !props.online || loading.value) return
  const version = ++requestVersion
  loading.value = true
  try {
    const snapshot = await readRiderSettlements(props.request)
    if (version === requestVersion) {
      data.value = snapshot
      failed.value = undefined
    }
  } catch (failure) {
    if (version === requestVersion) {
      failed.value = () => displayAdminError(failure, t('Could not load rider settlements.', 'Impossible de charger les comptes livreurs.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

async function refreshQuietly() {
  if (!props.active || !props.online) return
  await Promise.all([load(), payHistory.value?.refreshQuietly()])
}

watch(() => props.request, () => {
  requestVersion++
  data.value = undefined
  failed.value = undefined
  selectedId.value = ''
  loading.value = false
  void load()
}, { immediate: true })
watch([() => props.active, () => props.online], () => {
  if (!data.value) void load()
})
watch(() => props.canReviewAccounts, allowed => {
  if (!allowed && focus.value === 'accountReview') focus.value = 'all'
  void load()
})
onBeforeUnmount(() => { requestVersion++ })
defineExpose({ loading, refreshQuietly })
</script>

<template>
  <div class="settlements-workspace">
    <div v-if="data" class="settlement-summary" :aria-label="t('Recorded rider balances', 'Soldes livreurs enregistrés')">
      <div v-for="card in summary" :key="card.label" class="panel settlement-summary-card">
        <span>{{ card.label }}</span>
        <AdminIcon :name="card.icon" :size="18" />
        <strong>{{ card.value ?? '—' }}</strong>
      </div>
    </div>

    <div v-if="data" class="settlement-toolbar">
      <div class="settlement-focuses" role="group" :aria-label="t('Settlement queue filters', 'Filtres des comptes livreurs')">
        <button v-for="item in focuses" :key="item.id" class="settlement-focus" type="button" :aria-pressed="focus === item.id"
          @click="focus = item.id">{{ item.label }}</button>
      </div>

      <div class="settlement-filters">
        <label class="settlement-search">
          <span class="sr-only">{{ t('Search', 'Recherche') }}</span>
          <span class="settlement-search-field">
            <AdminIcon name="search" :size="16" />
            <input v-model="search" type="search" :placeholder="t('Rider name or reference', 'Nom ou référence du livreur')" />
          </span>
        </label>
        <label class="settlement-select"><span>{{ t('Employment type', 'Type de contrat') }}</span>
          <select v-model="workforce">
            <option value="">{{ t('All employment types', 'Tous les contrats') }}</option>
            <option v-for="item in workforceOptions" :key="item" :value="item">{{ workforceLabel(item) }}</option>
          </select>
        </label>
        <p class="settlement-updates">
          <span class="status-pill" :class="live && online && !failed ? 'positive' : 'neutral'">
            <span class="settlement-status-dot" aria-hidden="true"></span>
            {{ !online ? t('Offline', 'Hors ligne') : failed ? t('Showing last update', 'Dernière mise à jour affichée') : live ? t('Live updates', 'Mises à jour en direct') : t('Periodic updates', 'Mises à jour périodiques') }}
          </span>
          <time :datetime="data.updatedAt">{{ formatAdminDateTime(data.updatedAt) }}</time>
        </p>
      </div>
    </div>

    <div v-if="failed" class="settlement-feedback">
      <p class="error-text" role="status">{{ failed() }}</p>
      <button class="secondary" type="button" :disabled="loading || !online" @click="refreshQuietly">
        <AdminIcon name="refresh" :size="16" />{{ t('Retry', 'Réessayer') }}
      </button>
    </div>
    <p v-else-if="!data" role="status">{{ online ? t('Loading rider settlements…', 'Chargement des comptes livreurs…') : t('Reconnect to load rider settlements.', 'Reconnectez-vous pour charger les comptes livreurs.') }}</p>

    <div v-if="data" class="settlement-layout record-split-view">
      <section class="panel settlement-queue" :aria-labelledby="listHeading">
        <header class="settlement-heading">
          <h2 :id="listHeading">{{ t('Rider settlements', 'Comptes livreurs') }} ({{ number(visibleRiders.length) }})</h2>
        </header>
        <p v-if="!visibleRiders.length" class="settlement-empty" role="status">{{ t('No riders match these filters.', 'Aucun livreur ne correspond à ces filtres.') }}</p>
        <ul v-else class="settlement-rows">
          <li v-for="rider in visibleRiders" :key="rider.id">
            <button type="button" class="settlement-row" :aria-pressed="selected?.id === rider.id" @click="selectRider(rider, $event)">
              <span class="settlement-row-title">
                <strong>{{ riderName(rider) }}</strong>
                <span class="status-pill" :class="state(rider).tone">{{ state(rider).label }}</span>
              </span>
              <span class="settlement-row-meta">{{ [reference(rider), workforceLabel(workforceKey(rider.workforceType))].filter(Boolean).join(' · ') }}</span>
              <span class="settlement-row-money">
                <span>{{ t('Available', 'Disponible') }} <strong>{{ money(rider.availableBalanceCfa) }}</strong></span>
                <span v-if="rider.onHoldCfa">{{ t('On hold', 'Retenu') }} <strong>{{ money(rider.onHoldCfa) }}</strong></span>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <aside v-if="selected" class="panel settlement-detail record-preview" tabindex="-1" :aria-labelledby="detailHeading">
        <header class="settlement-heading settlement-detail-heading">
          <div class="settlement-identity">
            <span class="settlement-avatar"><AdminIcon name="person" :size="20" /></span>
            <div>
              <h2 :id="detailHeading">{{ riderName(selected) }}</h2>
              <p>
                <CopyableReference v-if="reference(selected)" plain :reference="reference(selected)"
                  :label="t('Copy rider reference', 'Copier la référence du livreur')" />
                {{ workforceLabel(workforceKey(selected.workforceType)) }}
              </p>
            </div>
          </div>
          <span v-if="detailState" class="status-pill" :class="detailState.tone">{{ detailState.label }}</span>
        </header>

        <div class="settlement-tabs" role="tablist" :aria-label="t('Settlement details', 'Détails de rémunération')" @focusout="resetTabFocus">
          <button v-for="(item, index) in tabs" :id="tabId(item.id)" :key="item.id" type="button" class="settlement-tab"
            role="tab" :aria-controls="panelId(item.id)" :aria-selected="tab === item.id" :tabindex="(focusedTab ?? tab) === item.id ? 0 : -1"
            @focus="focusedTab = item.id" @keydown="moveTabFocus($event, index)" @click="tab = item.id">{{ item.label }}</button>
        </div>
        <div v-for="item in inactiveTabs" :id="panelId(item.id)" :key="item.id" role="tabpanel" :aria-labelledby="tabId(item.id)" hidden />
        <section :id="panelId(tab)" class="settlement-tab-panel" role="tabpanel" :aria-labelledby="tabId(tab)" tabindex="0">
          <div v-if="tab === 'payout'" class="settlement-payout-grid">
            <section>
              <h3>{{ t('Mobile Money receiving account', 'Compte de versement Mobile Money') }}</h3>
              <dl v-if="canReviewAccounts && account" class="settlement-facts">
                <div>
                  <dt>{{ t('Verified receiving account', 'Compte de versement vérifié') }}</dt>
                  <dd>{{ account.hasVerifiedAccount ? t('On file', 'Enregistré') : t('None recorded', 'Aucun compte enregistré') }}</dd>
                </div>
                <div>
                  <dt>{{ t('Latest account request', 'Dernière demande de compte') }}</dt>
                  <dd>{{ t(...accountStates[account.latestStatus]) }}</dd>
                </div>
                <div><dt>{{ t('Provider on latest request', 'Prestataire de la dernière demande') }}</dt><dd>{{ providerLabel(account) }}</dd></div>
              </dl>
              <p v-else-if="canReviewAccounts" class="subtle">{{ t('No receiving account requests recorded.', 'Aucune demande de compte de versement enregistrée.') }}</p>
              <p v-else class="subtle">{{ t('Staff managers and owners review receiving accounts.', 'Les responsables du personnel et les propriétaires vérifient les comptes de versement.') }}</p>
              <div class="settlement-transfer">
                <h3>{{ t('Electronic transfers', 'Versements électroniques') }}</h3>
                <p v-if="selected.unverifiedTransferCfa > 0" class="settlement-transfer-amount">
                  <strong>{{ money(selected.unverifiedTransferCfa) }}</strong> · {{ t('Recorded amount without provider confirmation', 'Montant enregistré sans confirmation du prestataire') }}
                </p>
                <p>{{ t('Provider transfer status is unavailable.', 'Le statut des versements chez le prestataire est indisponible.') }}</p>
              </div>
            </section>
            <section class="settlement-cash-section">
              <h3>{{ t('Cash-on-delivery float', 'Encaisse à la livraison') }}</h3>
              <p class="settlement-unavailable"><AdminIcon name="info" :size="17" />{{ t('Cash float tracking is unavailable.', 'Le suivi de l’encaisse est indisponible.') }}</p>
            </section>
          </div>

          <div v-else-if="tab === 'earnings'" class="settlement-earnings">
            <section>
              <h3>{{ t('Recorded earnings', 'Rémunération enregistrée') }}</h3>
              <dl class="settlement-facts">
                <div><dt>{{ t('Total earned', 'Total gagné') }}</dt><dd>{{ money(selected.earnedTotalCfa) }}</dd></div>
                <div><dt>{{ t('Available balance', 'Solde disponible') }}</dt><dd>{{ money(selected.availableBalanceCfa) }}</dd></div>
                <div><dt>{{ t('Balance on hold', 'Solde retenu') }}</dt><dd>{{ money(selected.onHoldCfa) }}</dd></div>
                <div><dt>{{ t('Deliveries accounted for', 'Livraisons comptabilisées') }}</dt><dd>{{ number(selected.settledMissionCount) }}</dd></div>
              </dl>
            </section>
            <section>
              <h3>{{ t('Corrections & reconciliation', 'Corrections et rapprochement') }}</h3>
              <dl class="settlement-facts">
                <div><dt>{{ t('Corrected ledger entries', 'Écritures corrigées') }}</dt><dd>{{ number(selected.correctedEntryCount) }}</dd></div>
                <div><dt>{{ t('Needs ledger review', 'Écritures à examiner') }}</dt><dd>{{ money(selected.reviewRequiredCfa) }}</dd></div>
                <div><dt>{{ t('Unconfirmed transfers', 'Versements non confirmés') }}</dt><dd>{{ money(selected.unverifiedTransferCfa) }}</dd></div>
              </dl>
              <p class="subtle">{{ t('Use the ledger history to see the amounts and dates recorded for this rider.', 'Consultez l’historique comptable pour voir les montants et dates enregistrés pour ce livreur.') }}</p>
            </section>
          </div>

          <RiderPayHistory v-else-if="online" :key="selected.id" ref="payHistory" :courier-id="selected.id" :request="request" />
          <p v-else class="subtle" role="status">{{ t('Reconnect to load the ledger history.', 'Reconnectez-vous pour charger l’historique comptable.') }}</p>
        </section>

        <footer class="settlement-actions">
          <button v-if="tab === 'earnings'" type="button" class="secondary" :disabled="!online" @click="emit('openFinance')">
            <AdminIcon name="audit" :size="16" />{{ t('Accounting records', 'Pièces comptables') }}
          </button>
          <button type="button" :disabled="!online" @click="emit('openRider', { id: selected.id, displayName: selected.displayName })">
            <AdminIcon :name="tab === 'payout' && canReviewAccounts ? 'shield' : 'account_balance_wallet'" :size="16" />
            {{ tab === 'payout' && canReviewAccounts ? t('Review receiving account', 'Vérifier le compte de versement') : t('Open rider pay', 'Ouvrir la rémunération du livreur') }}
            <AdminIcon name="chevron_right" :size="16" />
          </button>
        </footer>
      </aside>

      <section v-else class="panel settlement-placeholder">
        <AdminIcon name="account_balance_wallet" :size="25" />
        <p>{{ t('Select a rider to review recorded pay and receiving-account details.', 'Sélectionnez un livreur pour consulter sa rémunération et son compte de versement.') }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.settlements-workspace {
  --settlement-panel-wash: color-mix(in srgb, var(--surface) 72%, var(--surface-soft));
  container-type: inline-size;
}
.settlements-workspace :is(.settlement-summary-card, .settlement-queue, .settlement-detail, .settlement-placeholder) {
  border-radius: var(--dispatch-panel-radius, 8px);
  box-shadow: var(--dispatch-panel-shadow, 0 1px 2px #26261f0a);
}
.settlement-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-block-end: 8px; }
.settlement-summary .settlement-summary-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-content: start;
  align-items: start;
  gap: 4px 8px;
  min-height: 73px;
  padding: 10px 12px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.35;
}
.settlement-summary-card strong { grid-column: 1 / -1; color: var(--ink); font-size: 21px; line-height: 1.18; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.settlement-summary-card svg { color: var(--green); }
.settlement-toolbar { margin-block-end: 12px; }
.settlement-focuses { display: flex; flex-wrap: wrap; gap: 3px; margin-block-end: 8px; border-block-end: 1px solid var(--line); }
.settlement-focuses .settlement-focus, .settlement-tabs .settlement-tab {
  min-height: 35px;
  padding: 5px 8px;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.settlement-focuses .settlement-focus:hover, .settlement-tabs .settlement-tab:hover { background: var(--dispatch-tint); color: var(--ink); }
.settlement-focuses .settlement-focus[aria-pressed='true'], .settlement-tabs .settlement-tab[aria-selected='true'] {
  border-block-end-color: var(--dispatch-row-marker);
  color: var(--ink);
  font-weight: 700;
}
.settlement-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.settlement-search { flex: 1 1 230px; min-width: 0; }
.settlement-search-field { position: relative; }
.settlement-search svg { position: absolute; inset-inline-start: 9px; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
.settlement-search input { min-height: 34px; padding: 5px 9px 5px 30px; border-radius: 6px; }
.settlement-select {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 5px;
  padding-inline-start: 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
}
.settlement-select > span { flex: 0 0 auto; color: var(--muted); font-size: 11px; }
.settlement-filters .settlement-select select {
  width: auto;
  min-width: 0;
  min-height: 32px;
  max-width: 20ch;
  padding: 3px 4px;
  border: 0;
  background: transparent;
  font-size: 12px;
  text-overflow: ellipsis;
}
.settlement-select:focus-within { border-color: var(--dispatch-focus); box-shadow: 0 0 0 2px #ab762e29; }
.settlement-filters .settlement-select select:focus { box-shadow: none; }
.settlement-updates, .settlement-feedback { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.settlement-updates { margin: 0; color: var(--muted); font-size: 11px; }
.settlement-updates .status-pill { padding: 1px 6px; font-size: 11px; }
.settlement-status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.settlement-feedback { margin-block-end: 9px; }
.settlement-feedback p { margin: 0; }
.settlement-layout { display: grid; align-items: start; gap: 12px; }
.settlement-layout .settlement-queue, .settlement-layout .settlement-detail { padding: 0; min-width: 0; }
.settlement-heading {
  padding: 9px 12px;
  border-block-end: 1px solid var(--line);
  border-start-start-radius: inherit;
  border-start-end-radius: inherit;
  background: var(--settlement-panel-wash);
}
.settlement-heading h2 { margin: 0; color: var(--ink); font-size: 14px; }
.settlement-heading p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
.settlement-empty { margin: 0; padding: 10px 12px; color: var(--muted); }
.settlement-rows { display: grid; gap: 6px; max-height: 500px; overflow: auto; margin: 0; padding: 8px; list-style: none; }
.settlement-rows .settlement-row {
  display: grid;
  justify-content: stretch;
  gap: 3px;
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--settlement-panel-wash);
  color: var(--ink);
  text-align: start;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.settlement-rows .settlement-row:hover { background: var(--dispatch-row-hover); }
.settlement-row:focus-visible { outline-offset: -3px; }
.settlement-rows .settlement-row[aria-pressed='true'] { background: var(--dispatch-attention); border-color: var(--dispatch-row-marker); }
.settlement-row-title, .settlement-row-money, .settlement-detail-heading, .settlement-identity, .settlement-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
}
.settlement-row-title, .settlement-detail-heading { justify-content: space-between; }
.settlement-row-title > strong { font-size: 13px; font-weight: 650; }
.settlements-workspace :is(.settlement-row-title, .settlement-detail-heading) .status-pill { padding: 1px 6px; font-size: 11px; }
.settlement-row-meta, .settlement-row-money { color: var(--muted); font-size: 11px; font-weight: 500; }
.settlement-row-money strong { color: var(--ink); font-variant-numeric: tabular-nums; }
.settlement-identity { flex-wrap: nowrap; }
.settlement-avatar { display: grid; flex: 0 0 34px; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--mint); color: var(--dispatch-positive); }
.settlement-tabs { display: flex; overflow-x: auto; max-width: 100%; padding-inline: 8px; border-block-end: 1px solid var(--line); }
.settlement-tabs .settlement-tab { flex: 0 0 auto; }
.settlement-tabs .settlement-tab:focus-visible { outline-offset: -3px; }
.settlement-tab-panel { min-height: 145px; padding: 11px 12px; }
.settlement-tab-panel:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.settlement-tab-panel h3 { margin: 0 0 7px; color: var(--ink); font-size: 13px; }
.settlement-payout-grid, .settlement-earnings { display: grid; gap: 14px; }
.settlement-facts > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 8px;
  padding: 6px 0;
  border-color: var(--line);
}
.settlement-facts dt { color: var(--muted); }
.settlement-facts dd { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
.settlement-transfer { margin-block-start: 10px; }
.settlement-transfer p, .settlement-unavailable { margin: 0; color: var(--muted); }
.settlement-transfer-amount strong { color: var(--ink); }
.settlement-unavailable {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 7px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--settlement-panel-wash);
}
.settlement-cash-section { padding-block-start: 10px; border-block-start: 1px solid var(--line); }
.settlement-tab-panel :deep(.rider-pay-history) { margin: 0; }
.settlement-actions {
  justify-content: flex-end;
  padding: 8px 12px;
  border-block-start: 1px solid var(--line);
  border-end-start-radius: inherit;
  border-end-end-radius: inherit;
  background: var(--settlement-panel-wash);
}
.settlement-actions > button { min-height: 34px; padding: 5px 10px; border-radius: 6px; font-size: 12px; }
.settlement-placeholder { display: grid; justify-items: center; align-content: center; min-height: 160px; color: var(--muted); text-align: center; }
@container (min-width: 640px) {
  .settlement-summary { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .settlement-search { flex: 0 1 250px; }
  .settlement-updates { margin-inline-start: auto; }
  .settlement-payout-grid, .settlement-earnings { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .settlement-cash-section { padding-block-start: 0; padding-inline-start: 12px; border-block-start: 0; border-inline-start: 1px solid var(--line); }
}
@container (min-width: 800px) {
  .settlement-layout { grid-template-columns: minmax(245px, 34%) minmax(0, 1fr); }
}
</style>
