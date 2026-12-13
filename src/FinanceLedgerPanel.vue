<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { onUnmounted, ref } from 'vue'
import { readFinanceSource, type FinanceRequest, type FinanceSourceRead, type FinanceSourceType } from './financeReads'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest }>()
const sourceType = ref<FinanceSourceType>('DeliveryMission')
const sourceId = ref('')
const result = ref<FinanceSourceRead | null>(null)
const busy = ref(false)
const error = ref('')
let disposed = false
onUnmounted(() => { disposed = true })
const frenchFinanceLabels: Record<string, string> = {
  DeliveryMission: 'Mission de livraison', OrderItem: 'Sous-commande commerçant',
  Debit: 'Débit', DEBIT: 'Débit', Credit: 'Crédit', CREDIT: 'Crédit',
  SequoSalaried: 'Salarié SEQUO', Freelancer: 'Livreur indépendant',
}
const label = (value: string) => {
  const english = value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase().replace(/^./, first => first.toUpperCase())
  return t(english, frenchFinanceLabels[value] ?? english)
}
const unavailable = () => t('Unavailable', 'Indisponible')
const money = (value: number | undefined) => typeof value === 'number' ? `${value.toLocaleString(t('en-US', 'fr-FR'))} CFA` : unavailable()
const rate = (value: number | undefined) => typeof value === 'number' ? t(`${(value / 100).toFixed(2)}%`, new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000)) : unavailable()
const timestamp = (value: string | undefined) => value ? formatAdminDateTime(value) : unavailable()
async function refresh() {
  if (busy.value) return
  const kind = sourceType.value; const id = sourceId.value.trim()
  busy.value = true; error.value = ''; result.value = null
  try {
    const read = await readFinanceSource(kind, id, props.request)
    if (!disposed) result.value = read
  } catch (caught) {
    if (!disposed) error.value = displayAdminError(caught, t('Finance records could not be read. Refresh to try again.', 'Impossible de consulter les pièces comptables. Actualisez pour réessayer.'))
  } finally { if (!disposed) busy.value = false }
}
</script>

<template>
  <section class="finance-ledger" :aria-label="t('Finance source records', 'Pièces comptables')">
    <h3>{{ t('Finance source records', 'Pièces comptables') }}</h3>
    <p>{{ t('Use a mission reference or merchant order reference from the lists. Posted ledger entries record accruals and expenses; they do not confirm a provider transfer.', 'Utilisez une référence de mission ou de commande commerçant figurant dans les listes. Les écritures comptables enregistrent les montants à payer et les dépenses. Elles ne confirment pas un versement du prestataire.') }}</p>
    <form class="filter-row" @submit.prevent="refresh">
      <label>{{ t('Finance source', 'Pièce comptable') }}<select v-model="sourceType" :disabled="busy" @change="sourceId=''; result=null"><option value="DeliveryMission">{{ t('Delivery mission ledger', 'Écritures de la mission de livraison') }}</option><option value="OrderItem">{{ t('Merchant sub-order snapshot and ledger', 'Détail et écritures de la sous-commande commerçant') }}</option></select></label>
      <label>{{ t('Source reference', 'Référence de la pièce') }}<AdminReferenceInput :key="sourceType" v-model="sourceId" :field="referenceField(sourceType === 'DeliveryMission' ? 'missionId' : 'subOrderId', t('Source reference', 'Référence de la pièce'))" :request="request" :disabled="busy" /></label>
      <button type="submit" :disabled="busy || !sourceId.trim()">{{ busy ? t('Reading finance records…', 'Chargement des pièces comptables…') : t('Read finance records', 'Consulter les pièces comptables') }}</button>
    </form>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="!result && !busy && !error">{{ t('No source selected.', 'Aucune pièce sélectionnée.') }}</p>
    <article v-if="result" class="finance-card">
      <h4>{{ label(result.sourceType) }} · {{ referenceText(result.snapshot ?? result.ledger?.[0], result.snapshot ? 'id' : 'sourceId') }}</h4>
      <p v-for="message in result.errors" :key="message" class="error-text" role="alert">{{ message }}</p>
      <template v-if="result.snapshot">
        <h4>{{ t('Frozen merchant commission snapshot', 'Commission du commerçant enregistrée à la commande') }}</h4>
        <p>{{ t('Order', 'Commande') }} {{ referenceText(result.snapshot, 'orderId') }} {{ t('· Merchant', '· Commerçant') }} {{ referenceText(result.snapshot, 'merchantId') }} · {{ label(result.snapshot.status) }} · {{ timestamp(result.snapshot.updatedAt) }}</p>
        <dl><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(result.snapshot.itemSubtotalCfa) }}</dd><dt>{{ t('Commission rate', 'Taux de commission') }}</dt><dd>{{ rate(result.snapshot.commissionRateBps) }}</dd><dt>{{ t('Commission amount', 'Montant de la commission') }}</dt><dd>{{ money(result.snapshot.commissionCfa) }}</dd><dt>{{ t('Merchant net', 'Montant net du commerçant') }}</dt><dd>{{ money(result.snapshot.merchantNetCfa) }}</dd></dl>
        <p>{{ t('These amounts were stored with the sub-order. A later commission override does not rewrite the snapshot.', 'Ces montants ont été enregistrés avec la sous-commande. Ils restent identiques si la commission est modifiée par la suite.') }}</p>
      </template>
      <h4>{{ t('Posted ledger', 'Écritures comptabilisées') }}</h4>
      <p v-if="result.ledger === null">{{ t('Ledger unavailable; no balance is inferred.', 'Écritures indisponibles. Le solde ne peut pas être déterminé.') }}</p>
      <p v-else-if="!result.ledger.length">{{ t('No ledger entries recorded for this source.', 'Aucune écriture enregistrée pour cette pièce.') }}</p>
      <ul v-else><li v-for="entry in result.ledger" :key="entry.id">
        <strong>{{ label(entry.account) }} · {{ label(entry.direction) }} · {{ money(entry.amountCfa) }}</strong>
        <p>{{ referenceText(entry) }} · {{ timestamp(entry.createdAt) }}</p>
        <p>{{ entry.description }}</p>
        <p v-if="entry.merchantId">{{ t('Merchant', 'Commerçant') }} {{ referenceText(entry, 'merchantId') }}</p><p v-if="entry.courierId">{{ t('Courier', 'Livreur') }} {{ referenceText(entry, 'courierId') }} · {{ entry.workforceType ? label(entry.workforceType) : t('Workforce snapshot unavailable', 'Statut du livreur indisponible') }}</p><p v-if="entry.relayPointId">{{ t('Relay', 'Point relais') }} {{ referenceText(entry, 'relayPointId') }}</p>
      </li></ul>
    </article>
  </section>
</template>

<style scoped>
.finance-ledger { border-top: 1px solid var(--line, #d7dedb); margin-top: 1rem; padding-top: 1rem; }
.finance-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
label { display: block; margin: .75rem 0; }
input, select { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
li, p, dd { overflow-wrap: anywhere; }
dt { font-weight: 600; margin-top: .5rem; }
dd { margin-left: 0; }
</style>
