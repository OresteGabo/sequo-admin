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
const error = ref<(() => string) | null>(null)
let disposed = false
onUnmounted(() => { disposed = true })
const financeLabels: Record<string, readonly [string, string]> = {
  DeliveryMission: ['Delivery', 'Livraison'], OrderItem: ['Merchant order', 'Commande commerçant'],
  Debit: ['Debit', 'Débit'], DEBIT: ['Debit', 'Débit'], Credit: ['Credit', 'Crédit'], CREDIT: ['Credit', 'Crédit'],
  SequoSalaried: ['Sequo employee', 'Salarié Sequo'], Freelancer: ['Independent rider', 'Livreur indépendant'],
  MerchantPayable: ['Amount owed to merchant', 'Montant dû au commerçant'],
  CourierPayable: ['Amount owed to rider', 'Montant dû au livreur'],
  RelayPayable: ['Amount owed to relay point', 'Montant dû au point relais'],
  SequoCommissionRevenue: ['Sequo commission', 'Commission Sequo'],
  SequoPlatformMarginRevenue: ['Sequo platform margin', 'Marge de la plateforme Sequo'],
  SequoDeliveryShortfallExpense: ['Delivery cost covered by Sequo', 'Part de la livraison couverte par Sequo'],
  RefundLiability: ['Refunds owed', 'Remboursements dus'],
  Adjustment: ['Adjustment', 'Ajustement'], Hold: ['Amount on hold', 'Montant retenu'],
  MERCHANT_PENDING: ['Awaiting merchant', 'En attente du commerçant'], ACCEPTED: ['Accepted', 'Acceptée'],
  PREPARING: ['In preparation', 'En préparation'], PACKED_READY: ['Ready for collection', 'Prête à être collectée'],
  HANDED_TO_COURIER: ['Handed to rider', 'Remise au livreur'], REJECTED: ['Declined', 'Refusée'], CANCELLED: ['Cancelled', 'Annulée'],
}
const entryDescriptions: Record<string, readonly [string, string]> = {
  'Merchant payable accrued after package receipt.': ['Amount owed to the merchant after package receipt.', 'Montant dû au commerçant après réception du colis.'],
  'Sequo merchant commission revenue.': ['Sequo merchant commission.', 'Commission commerçant Sequo.'],
  'Sequo platform margin revenue.': ['Sequo platform margin.', 'Marge de la plateforme Sequo.'],
  'Sequo delivery shortfall expense.': ['Delivery cost covered by Sequo.', 'Part des frais de livraison couverte par Sequo.'],
  'Independent courier pay accrued for completed paid mission; provider transfer unconfirmed.': [
    'Pay earned by the rider. The transfer is awaiting confirmation.',
    'Rémunération acquise par le livreur. Le versement reste à confirmer.',
  ],
}
function label(value: string) {
  return Object.hasOwn(financeLabels, value) ? t(...financeLabels[value]!) : t('Unavailable', 'Indisponible')
}
function entryDescription(value: string) {
  if (Object.hasOwn(entryDescriptions, value)) return t(...entryDescriptions[value]!)
  const storageDays = /^Relay storage fee accrued for (\d+) chargeable day\(s\)\.$/.exec(value)?.[1]
  if (storageDays) {
    return storageDays === '1' ? t('Storage fee for one billable day.', 'Frais de stockage pour un jour facturable.')
      : t(`Storage fee for ${storageDays} billable days.`, `Frais de stockage pour ${storageDays} jours facturables.`)
  }
  const contribution = /^SEQUO shortfall after (\d+) CFA of the order's delivery fee was allocated to this mission\.$/.exec(value)?.[1]
  if (contribution) {
    return t(`Delivery cost covered by Sequo after ${contribution} CFA was allocated from the order’s delivery fee.`,
      `Part des frais de livraison couverte par Sequo après affectation de ${contribution} CFA des frais de la commande.`)
  }
  return value
}
const unavailable = () => t('Unavailable', 'Indisponible')
const money = (value: number | undefined) => typeof value === 'number' ? `${value.toLocaleString(t('en-US', 'fr-FR'))} CFA` : unavailable()
const rate = (value: number | undefined) => typeof value === 'number' ? t(`${(value / 100).toFixed(2)}%`, new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000)) : unavailable()
const timestamp = (value: string | undefined) => value ? formatAdminDateTime(value) : unavailable()
async function refresh() {
  if (busy.value) return
  const kind = sourceType.value; const id = sourceId.value.trim()
  busy.value = true; error.value = null; result.value = null
  try {
    const read = await readFinanceSource(kind, id, props.request)
    if (!disposed) result.value = read
  } catch (caught) {
    if (!disposed) error.value = () => displayAdminError(caught, t('Finance records could not be read. Refresh to try again.', 'Impossible de consulter les pièces comptables. Actualisez pour réessayer.'))
  } finally { if (!disposed) busy.value = false }
}
</script>

<template>
  <section class="finance-ledger" :aria-label="t('Accounting records', 'Pièces comptables')">
    <h3>{{ t('Accounting records', 'Pièces comptables') }}</h3>
    <p>{{ t('Enter a delivery or merchant order reference to see amounts recorded in the accounts. Check transfer status separately.', 'Saisissez une référence de livraison ou de commande commerçant pour voir les montants comptabilisés. Vérifiez le statut du versement séparément.') }}</p>
    <form class="filter-row" @submit.prevent="refresh">
      <label>{{ t('Record type', 'Type de dossier') }}<select v-model="sourceType" :disabled="busy" @change="sourceId=''; result=null"><option value="DeliveryMission">{{ t('Delivery', 'Livraison') }}</option><option value="OrderItem">{{ t('Merchant order', 'Commande commerçant') }}</option></select></label>
      <label>{{ t('Record reference', 'Référence du dossier') }}<AdminReferenceInput :key="sourceType" v-model="sourceId" :field="referenceField(sourceType === 'DeliveryMission' ? 'missionId' : 'subOrderId', t('Record reference', 'Référence du dossier'))" :request="request" :disabled="busy" /></label>
      <button type="submit" :disabled="busy || !sourceId.trim()">{{ busy ? t('Loading accounting records…', 'Chargement des pièces comptables…') : t('Find accounting records', 'Consulter les pièces comptables') }}</button>
    </form>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="!result && !busy && !error">{{ t('Choose a record to view its amounts.', 'Choisissez un dossier pour voir ses montants.') }}</p>
    <article v-if="result" class="finance-card">
      <h4>{{ label(result.sourceType) }} · {{ referenceText(result.snapshot ?? result.ledger?.[0], result.snapshot ? 'id' : 'sourceId') }}</h4>
      <p v-for="issue in result.errors" :key="issue.message" class="error-text" role="alert">{{ displayAdminError(issue, unavailable()) }}</p>
      <template v-if="result.snapshot">
        <h4>{{ t('Commission at the time of order', 'Commission du commerçant enregistrée à la commande') }}</h4>
        <p>{{ t('Order', 'Commande') }} {{ referenceText(result.snapshot, 'orderId') }} {{ t('· Merchant', '· Commerçant') }} {{ referenceText(result.snapshot, 'merchantId') }} · {{ label(result.snapshot.status) }} · {{ timestamp(result.snapshot.updatedAt) }}</p>
        <dl><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(result.snapshot.itemSubtotalCfa) }}</dd><dt>{{ t('Commission rate', 'Taux de commission') }}</dt><dd>{{ rate(result.snapshot.commissionRateBps) }}</dd><dt>{{ t('Commission amount', 'Montant de la commission') }}</dt><dd>{{ money(result.snapshot.commissionCfa) }}</dd><dt>{{ t('Merchant net', 'Montant net du commerçant') }}</dt><dd>{{ money(result.snapshot.merchantNetCfa) }}</dd></dl>
        <p>{{ t('These amounts reflect the commission at the time of the order.', 'Ces montants correspondent au taux appliqué lors de la commande.') }}</p>
      </template>
      <h4>{{ t('Recorded amounts', 'Montants comptabilisés') }}</h4>
      <p v-if="result.ledger === null">{{ t('Recorded amounts are unavailable.', 'Les montants comptabilisés sont indisponibles.') }}</p>
      <p v-else-if="!result.ledger.length">{{ t('No amounts recorded for this record.', 'Aucune écriture enregistrée pour cette pièce.') }}</p>
      <ul v-else><li v-for="entry in result.ledger" :key="entry.id">
        <strong>{{ label(entry.account) }} · {{ label(entry.direction) }} · {{ money(entry.amountCfa) }}</strong>
        <p>{{ referenceText(entry) }} · {{ timestamp(entry.createdAt) }}</p>
        <p>{{ entryDescription(entry.description) }}</p>
        <p v-if="entry.merchantId">{{ t('Merchant', 'Commerçant') }} {{ referenceText(entry, 'merchantId') }}</p><p v-if="entry.courierId">{{ t('Courier', 'Livreur') }} {{ referenceText(entry, 'courierId') }} · {{ entry.workforceType ? label(entry.workforceType) : t('Employment type unavailable', 'Statut professionnel indisponible') }}</p><p v-if="entry.relayPointId">{{ t('Relay', 'Point relais') }} {{ referenceText(entry, 'relayPointId') }}</p>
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
