<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { onBeforeUnmount, ref, watch } from 'vue'
import { adminLanguage, formatAdminDateTime, t } from './adminLocale'
import { formatPaymentCfa } from './paymentDisplay'
import type { AdminControlRequest } from './adminControls'

type PayEntry = {
  reference: string | null
  missionReference: string | null
  status: string
  direction: 'Credit' | 'Debit'
  amountCfa: number
  createdAt: string
}
type PayPage = { entries: PayEntry[]; hasMore: boolean }
const props = defineProps<{ courierId: string; request: AdminControlRequest }>()
const current = ref<PayPage>()
const page = ref(0)
const busy = ref(false)
const error = ref<(() => string) | null>(null)
let generation = 0
let quietlyReading = false

async function load(index: number, quiet = false) {
  if (busy.value || (quiet && quietlyReading)) return
  const version = ++generation
  if (quiet) quietlyReading = true
  else busy.value = true
  error.value = null
  try {
    const data = await props.request<PayPage>(`/api/admin/web/couriers/${encodeURIComponent(props.courierId)}/payout-history?page=${index}`)
    if (version !== generation) return
    if (!Array.isArray(data?.entries) || typeof data.hasMore !== 'boolean') throw new Error('Invalid rider pay history')
    current.value = data
    page.value = index
  } catch (failure) {
    if (version === generation) error.value = () => displayAdminError(failure, t('Rider pay history could not be loaded.', 'Impossible de charger l’historique de rémunération.'))
  } finally {
    if (quiet) quietlyReading = false
    else if (version === generation) busy.value = false
  }
}

watch(() => props.courierId, () => {
  generation++
  current.value = undefined
  page.value = 0
  busy.value = false
  void load(0)
}, { immediate: true })
onBeforeUnmount(() => { generation++ })
defineExpose({ refreshQuietly: () => load(page.value, Boolean(current.value)) })

function statusLabel(status: string) {
  const labels: Record<string, [string, string]> = {
    AVAILABLE: ['Available for payout', 'Disponible pour versement'],
    ON_HOLD: ['On hold', 'En attente'],
    CORRECTED: ['Corrected', 'Corrigé'],
    REVIEW_REQUIRED: ['Needs review', 'À examiner'],
    NOT_APPLICABLE: ['Not applicable', 'Sans objet'],
    PROCESSING: ['Processing', 'En cours'],
    PAID: ['Paid', 'Versé'],
  }
  return t(...(labels[status] ?? ['Unavailable', 'Indisponible']))
}

function amount(entry: PayEntry) {
  return formatPaymentCfa(entry.direction === 'Debit' ? -entry.amountCfa : entry.amountCfa, adminLanguage.value)
}
</script>

<template>
  <article class="panel rider-pay-history" aria-labelledby="rider-pay-history">
    <div class="panel-heading">
      <h3 id="rider-pay-history">{{ t('Pay history', 'Historique de rémunération') }}</h3>
      <button class="secondary" type="button" :disabled="busy" @click="load(page)">{{ t('Refresh', 'Actualiser') }}</button>
    </div>
    <p v-if="busy" role="status">{{ t('Loading pay history…', 'Chargement de l’historique…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="current && !current.entries.length" role="status">{{ t('No pay entries on this page.', 'Aucune écriture de rémunération sur cette page.') }}</p>
    <div v-if="current?.entries.length" class="resource-table-wrap">
      <table class="resource-table">
        <thead><tr>
          <th>{{ t('Recorded', 'Enregistré le') }}</th>
          <th>{{ t('Mission', 'Mission') }}</th>
          <th>{{ t('Amount', 'Montant') }}</th>
          <th>{{ t('Status', 'Statut') }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="(entry, index) in current.entries" :key="entry.reference ?? index">
            <td>{{ formatAdminDateTime(entry.createdAt) }}</td>
            <td>{{ entry.missionReference ?? '—' }}</td>
            <td>{{ amount(entry) }}</td>
            <td>{{ statusLabel(entry.status) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <nav v-if="current && (page > 0 || current.hasMore)" class="activity-pagination"
      :aria-label="t('Pay history pages', 'Pages de l’historique de rémunération')">
      <button class="secondary" type="button" :disabled="busy || page === 0" @click="load(page - 1)">{{ t('Previous', 'Précédent') }}</button>
      <span class="subtle" aria-live="polite">{{ t('Page', 'Page') }} {{ page + 1 }}</span>
      <button class="secondary" type="button" :disabled="busy || !current.hasMore" @click="load(page + 1)">{{ t('Next', 'Suivant') }}</button>
    </nav>
  </article>
</template>

<style scoped>
.rider-pay-history { margin-top: 1rem; }
</style>
