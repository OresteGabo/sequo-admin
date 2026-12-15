<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from "./adminLocale";
import { referenceText, referenceField } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import { computed, onUnmounted, ref } from 'vue'
import { readFinanceSource, type FinanceSourceRead, type FinanceSourceType } from './financeReads'
const props = defineProps<{ request: import('./adminControls').AdminControlRequest }>()
const sourceType = ref<FinanceSourceType>('DeliveryMission')
const sourceId = ref('')
const result = ref<FinanceSourceRead | null>(null)
const busy = ref(false)
const error = ref<(() => string) | null>(null)
let disposed = false
let readVersion = 0
let quietReading = false
let loadedSource: { kind: FinanceSourceType; id: string } | undefined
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
function entryDescription(value: string, account: string) {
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
  return account === 'Adjustment' && typeof value === 'string' ? value.trim() : ''
}
const unavailable = () => t('Unavailable', 'Indisponible')
const money = (value: number | undefined) => typeof value === 'number' ? `${value.toLocaleString(t('en-US', 'fr-FR'))} CFA` : unavailable()
const rate = (value: number | undefined) => typeof value === 'number' ? t(`${(value / 100).toFixed(2)}%`, new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000)) : unavailable()
const timestamp = (value: string | undefined) => value && Number.isFinite(Date.parse(value)) ? formatAdminDateTime(value) : unavailable()
const sourceReference = computed(() => referenceText(result.value?.snapshot ?? result.value?.ledger?.[0],
  result.value?.snapshot ? 'id' : 'sourceId', ''))
const ledgerRows = computed(() => result.value?.ledger?.map(entry => ({
  ...entry,
  reference: referenceText(entry, 'id', ''),
  note: entryDescription(entry.description, entry.account),
  parties: [
    { label: t('Merchant', 'Commerçant'), reference: referenceText(entry, 'merchantId', '') },
    {
      label: t('Rider', 'Livreur'),
      reference: referenceText(entry, 'courierId', ''),
      employment: entry.workforceType && Object.hasOwn(financeLabels, entry.workforceType)
        ? label(entry.workforceType) : undefined,
    },
    { label: t('Relay point', 'Point relais'), reference: referenceText(entry, 'relayPointId', '') },
  ].filter(party => party.reference && party.reference !== '—'),
})))
async function refresh(quiet = false) {
  if (busy.value) return
  const kind = sourceType.value; const id = sourceId.value.trim()
  if (quiet && (quietReading || !result.value || loadedSource?.kind !== kind || loadedSource.id !== id)) return
  const version = ++readVersion
  const isCurrent = () => !disposed && version === readVersion && sourceType.value === kind && sourceId.value.trim() === id
  if (quiet) quietReading = true
  else { busy.value = true; error.value = null; result.value = null }
  try {
    const read = await readFinanceSource(kind, id, props.request)
    if (isCurrent()) {
      result.value = read
      error.value = null
      loadedSource = { kind, id }
    }
  } catch (caught) {
    if (isCurrent()) error.value = () => displayAdminError(caught, t('Finance records could not be read. Refresh to try again.', 'Impossible de consulter les pièces comptables. Actualisez pour réessayer.'))
  } finally {
    if (quiet) quietReading = false
    else if (!disposed) busy.value = false
  }
}
defineExpose({ refreshQuietly: () => refresh(true) })
</script>

<template>
  <section class="finance-ledger" :aria-label="t('Accounting records', 'Pièces comptables')">
    <h3>{{ t('Accounting records', 'Pièces comptables') }}</h3>
    <p>{{ t('Enter a delivery or merchant order reference to see amounts recorded in the accounts. Check transfer status separately.', 'Saisissez une référence de livraison ou de commande commerçant pour voir les montants comptabilisés. Vérifiez le statut du versement séparément.') }}</p>
    <form class="filter-row" @submit.prevent="refresh()">
      <label>{{ t('Record type', 'Type de dossier') }}<select v-model="sourceType" :disabled="busy" @change="sourceId=''; result=null"><option value="DeliveryMission">{{ t('Delivery', 'Livraison') }}</option><option value="OrderItem">{{ t('Merchant order', 'Commande commerçant') }}</option></select></label>
      <label>{{ t('Record reference', 'Référence du dossier') }}<AdminReferenceInput :key="sourceType" v-model="sourceId" :field="referenceField(sourceType === 'DeliveryMission' ? 'missionId' : 'subOrderId', t('Record reference', 'Référence du dossier'))" :request="request" :disabled="busy" /></label>
      <button type="submit" :disabled="busy || !sourceId.trim()">{{ busy ? t('Loading accounting records…', 'Chargement des pièces comptables…') : t('Find accounting records', 'Consulter les pièces comptables') }}</button>
    </form>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="!result && !busy && !error">{{ t('Choose a record to view its amounts.', 'Choisissez un dossier pour voir ses montants.') }}</p>
    <article v-if="result" class="finance-card">
      <h4>{{ label(result.sourceType) }} <span v-if="sourceReference && sourceReference !== '—'" class="subtle">{{ sourceReference }}</span></h4>
      <p v-for="issue in result.errors" :key="issue.message" class="error-text" role="alert">{{ displayAdminError(issue, unavailable()) }}</p>
      <template v-if="result.snapshot">
        <h4>{{ t('Commission at the time of order', 'Commission du commerçant enregistrée à la commande') }}</h4>
        <dl class="finance-facts">
          <div><dt>{{ t('Order', 'Commande') }}</dt><dd>{{ referenceText(result.snapshot, 'orderId') }}</dd></div>
          <div><dt>{{ t('Merchant', 'Commerçant') }}</dt><dd>{{ referenceText(result.snapshot, 'merchantId') }}</dd></div>
          <div><dt>{{ t('Order status', 'Statut de la commande') }}</dt><dd>{{ label(result.snapshot.status) }}</dd></div>
          <div v-if="result.snapshot.updatedAt"><dt>{{ t('Last updated', 'Dernière mise à jour') }}</dt><dd><time :datetime="result.snapshot.updatedAt">{{ timestamp(result.snapshot.updatedAt) }}</time></dd></div>
          <div><dt>{{ t('Item subtotal', 'Sous-total des articles') }}</dt><dd>{{ money(result.snapshot.itemSubtotalCfa) }}</dd></div>
          <div><dt>{{ t('Commission rate', 'Taux de commission') }}</dt><dd>{{ rate(result.snapshot.commissionRateBps) }}</dd></div>
          <div><dt>{{ t('Commission amount', 'Montant de la commission') }}</dt><dd>{{ money(result.snapshot.commissionCfa) }}</dd></div>
          <div><dt>{{ t('Merchant net', 'Montant net du commerçant') }}</dt><dd>{{ money(result.snapshot.merchantNetCfa) }}</dd></div>
        </dl>
      </template>
      <h4>{{ t('Recorded amounts', 'Montants comptabilisés') }}</h4>
      <p v-if="result.ledger === null">{{ t('Recorded amounts are unavailable.', 'Les montants comptabilisés sont indisponibles.') }}</p>
      <p v-else-if="!result.ledger.length">{{ t('No amounts recorded for this record.', 'Aucune écriture enregistrée pour cette pièce.') }}</p>
      <div v-else class="resource-table-wrap">
        <table class="resource-table finance-entry-table">
          <caption class="sr-only">{{ t('Recorded amounts', 'Montants comptabilisés') }}</caption>
          <thead>
            <tr>
              <th scope="col">{{ t('Entry', 'Écriture') }}</th>
              <th scope="col">{{ t('Direction', 'Sens') }}</th>
              <th scope="col">{{ t('Amount', 'Montant') }}</th>
              <th scope="col">{{ t('Recorded', 'Enregistrée le') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in ledgerRows" :key="entry.id">
              <th scope="row">
                <strong>{{ label(entry.account) }}</strong>
                <small v-if="entry.reference" class="subtle">{{ entry.reference }}</small>
                <p v-if="entry.note">{{ entry.note }}</p>
                <dl v-if="entry.parties.length" class="finance-parties">
                  <div v-for="party in entry.parties" :key="party.label">
                    <dt>{{ party.label }}</dt>
                    <dd>{{ party.reference }} <small v-if="party.employment">{{ party.employment }}</small></dd>
                  </div>
                </dl>
              </th>
              <td>{{ label(entry.direction) }}</td>
              <td class="money-cell">{{ money(entry.amountCfa) }}</td>
              <td><time :datetime="entry.createdAt">{{ timestamp(entry.createdAt) }}</time></td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  </section>
</template>

<style scoped>
.finance-ledger { border-top: 1px solid var(--line, #d7dedb); margin-top: 1rem; padding-top: 1rem; }
.finance-card { border: 1px solid var(--line, #d7dedb); border-radius: .5rem; padding: .75rem; margin: .75rem 0; }
label { display: block; margin: .75rem 0; }
input, select { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
dd { margin: 0; overflow-wrap: anywhere; }
.finance-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .75rem; }
.finance-facts div { border-top: 1px solid var(--line); padding-block: .4rem; }
.finance-facts dt, .finance-parties dt { font-size: .85em; color: var(--muted); }
.finance-facts dd { font-weight: 600; }
.finance-entry-table { min-width: 35rem; }
.finance-entry-table :is(th, td) { vertical-align: top; }
.finance-entry-table tbody th { width: 54%; font-size: inherit; }
.finance-entry-table strong, .finance-entry-table small { display: block; }
.finance-entry-table p { margin: .25rem 0 0; overflow-wrap: anywhere; font-weight: normal; }
.finance-parties { display: grid; gap: .4rem; margin: .5rem 0 0; font-weight: normal; }
</style>
