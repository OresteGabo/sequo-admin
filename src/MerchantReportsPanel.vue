<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import type { AdminControlRequest } from './adminControls'
import {
  availableMerchantReportActions, buildMerchantReportSubmission, mergeMerchantReportPage,
  merchantReportMessageMax, merchantReportPageSize,
  type MerchantReport, type MerchantReportAction, type MerchantReportEntry, type MerchantReportStatus,
  type MerchantReportSubmission,
} from './merchantReports'

const props = defineProps<{ request: AdminControlRequest }>()
const emit = defineEmits<{ changed: [] }>()
const endpoint = '/api/admin/web/shop-reports'
const dialog = ref<HTMLDialogElement | null>(null)
const reportRows = ref<MerchantReport[]>([])
const selectedId = ref('')
const filter = ref<'ALL' | MerchantReportStatus>('ALL')
const queuePage = ref(0)
const hasMore = ref(false)
const loading = ref(false)
const writing = ref(false)
const failure = ref('')
const saved = ref(false)
const stale = ref(false)
const draftAction = ref<MerchantReportAction | ''>('')
const message = ref('')
const durationHours = ref(24)
const pending = ref<MerchantReportSubmission>()
const attempted = ref(false)
let generation = 0

const labels = {
  OPEN: ['Open', 'Ouvert'],
  AWAITING_VENDOR: ['Awaiting a reply', 'En attente de réponse'],
  RESOLVED: ['Resolved', 'Résolu'],
  REQUEST_EXPLANATION: ['Request an explanation', 'Demander des explications'],
  WARN: ['Send a warning', 'Envoyer un avertissement'],
  SUSPEND: ['Suspend selling temporarily', 'Suspendre temporairement la vente'],
  LIFT_SUSPENSION: ['Lift the suspension', 'Lever la suspension'],
  RESOLVE: ['Resolve report', 'Clore le signalement'],
} as const
function label(kind: MerchantReportStatus | MerchantReportAction): string {
  const entry = labels[kind]
  return entry ? t(entry[0], entry[1]) : t('Report update', 'Mise à jour du signalement')
}
const eventLabels: Record<MerchantReportEntry['kind'], readonly [string, string]> = {
  REQUEST_EXPLANATION: ['Explanation requested', 'Explications demandées'],
  WARN: ['Warning sent', 'Avertissement envoyé'],
  SUSPEND: ['Selling suspended', 'Vente suspendue'],
  LIFT_SUSPENSION: ['Suspension lifted', 'Suspension levée'],
  RESOLVE: ['Report resolved', 'Signalement clos'],
  VENDOR_REPLY: ['Vendor reply', 'Réponse du commerçant'],
}
function eventLabel(kind: MerchantReportEntry['kind']): string {
  const entry = eventLabels[kind]
  return entry ? t(entry[0], entry[1]) : t('Report update', 'Mise à jour du signalement')
}
const reasons: Record<string, readonly [string, string]> = {
  MISLEADING_LISTING: ['Misleading listing', 'Annonce trompeuse'],
  UNSAFE_PRODUCT: ['Unsafe product', 'Produit dangereux'],
  INAPPROPRIATE_BEHAVIOR: ['Inappropriate behavior', 'Comportement inapproprié'],
  ORDER_ISSUE: ['Order problem', 'Problème de commande'],
  OTHER: ['Other', 'Autre'],
}
function reasonLabel(reason: string): string {
  const entry = reasons[reason]
  return entry ? t(entry[0], entry[1]) : t('Other concern', 'Autre motif')
}
const selected = computed(() => reportRows.value.find(row => row.id === selectedId.value))
const visibleReports = computed(() => reportRows.value.filter(report => filter.value === 'ALL' || report.status === filter.value))
const actions = computed(() => selected.value ? availableMerchantReportActions(selected.value) : [])

function clearDraft() {
  draftAction.value = ''
  message.value = ''
  durationHours.value = 24
  pending.value = undefined
  attempted.value = false
}

function selectReport(report: MerchantReport) {
  if (writing.value || pending.value && attempted.value) return
  selectedId.value = report.id
  saved.value = false
  failure.value = ''
  clearDraft()
}

async function loadReports(page = 0) {
  if (loading.value || writing.value) return
  const requestGeneration = generation
  loading.value = true
  failure.value = ''
  try {
    const query = new URLSearchParams({ limit: String(merchantReportPageSize), page: String(page) })
    if (filter.value !== 'ALL') query.set('status', filter.value)
    const reports = await props.request<MerchantReport[]>(`${endpoint}?${query}`)
    if (requestGeneration !== generation) return
    const pendingReport = attempted.value && pending.value ? selected.value : undefined
    reportRows.value = mergeMerchantReportPage(reportRows.value, reports, page, pendingReport)
    queuePage.value = page
    hasMore.value = reports.length === merchantReportPageSize
    stale.value = false
    if (!selected.value && !pending.value) {
      selectedId.value = visibleReports.value[0]?.id ?? ''
      clearDraft()
    }
  } catch (error) {
    if (requestGeneration === generation) failure.value = displayAdminError(
      error, t('Could not load vendor reports.', 'Impossible de charger les signalements.'),
    )
  } finally {
    if (requestGeneration === generation) loading.value = false
  }
}

function setFilter(status: typeof filter.value) {
  if (writing.value || pending.value && attempted.value) return
  filter.value = status
  reportRows.value = []
  queuePage.value = 0
  hasMore.value = false
  selectedId.value = ''
  saved.value = false
  clearDraft()
  void loadReports()
}

function open() {
  if (!dialog.value || dialog.value.open) return
  dialog.value.showModal()
  void loadReports()
}

function close() {
  if (writing.value) return
  dialog.value?.close()
  if (!attempted.value) clearDraft()
}

function review() {
  const report = selected.value
  if (!report || !draftAction.value || pending.value || stale.value || loading.value) return
  const submission = buildMerchantReportSubmission(
    report, draftAction.value, message.value, durationHours.value, crypto.randomUUID(),
  )
  if (!submission) {
    failure.value = t('Enter a message and check the duration.', 'Saisissez un message et vérifiez la durée.')
    return
  }
  failure.value = ''
  saved.value = false
  pending.value = submission
}

function edit() {
  if (attempted.value || writing.value) return
  pending.value = undefined
}

async function submit() {
  const submission = pending.value
  const caseId = selectedId.value
  if (!submission || !caseId || writing.value || loading.value) return
  const requestGeneration = generation
  attempted.value = true
  writing.value = true
  failure.value = ''
  try {
    const updated = await props.request<MerchantReport>(`${endpoint}/${encodeURIComponent(caseId)}/actions`, true, 'POST', submission)
    if (requestGeneration !== generation) return
    if (updated.id !== caseId) throw new Error('unexpected_report')
    reportRows.value = reportRows.value.map(report => {
      if (report.id === caseId) return updated
      if (report.merchantId === updated.merchantId) return { ...report, suspension: updated.suspension }
      return report
    })
    clearDraft()
    saved.value = true
    if (submission.action === 'SUSPEND' || submission.action === 'LIFT_SUSPENSION') emit('changed')
  } catch (error) {
    if (requestGeneration !== generation) return
    if (error instanceof AdminRequestError && error.status === 409) {
      stale.value = true
      clearDraft()
      failure.value = t('This report changed. Refresh it before choosing an action.', 'Ce signalement a changé. Actualisez-le avant de choisir une action.')
    } else if (error instanceof AdminRequestError && (error.status === 400 || error.status === 403 || error.status === 422)) {
      pending.value = undefined
      attempted.value = false
      failure.value = displayAdminError(error, t('The action could not be recorded.', 'Impossible d’enregistrer l’action.'))
    } else {
      failure.value = displayAdminError(error, t('The result is uncertain. Retry the same action or refresh the report.', 'Le résultat est incertain. Réessayez la même action ou actualisez le signalement.'))
    }
  } finally {
    if (requestGeneration === generation) writing.value = false
  }
}

onBeforeUnmount(() => { generation++; dialog.value?.close() })
</script>

<template>
  <button class="secondary" type="button" @click="open">
    <AdminIcon name="storefront" :size="16" />{{ t('Vendor reports', 'Signalements de commerçants') }}
  </button>
  <dialog ref="dialog" class="confirm-dialog merchant-reports" aria-labelledby="merchant-reports-title" @cancel.prevent="close" @keydown.stop>
    <header class="panel-heading">
      <h2 id="merchant-reports-title">{{ t('Vendor reports', 'Signalements de commerçants') }}</h2>
      <div class="report-actions">
        <button class="secondary" type="button" :disabled="loading || writing" @click="loadReports()">{{ t('Refresh', 'Actualiser') }}</button>
        <button class="secondary" type="button" :disabled="writing" @click="close">{{ t('Close', 'Fermer') }}</button>
      </div>
    </header>
    <p v-if="failure" class="error-text" role="alert">{{ failure }}</p>
    <p v-if="saved" role="status">{{ t('Action recorded.', 'Action enregistrée.') }}</p>
    <p v-if="loading" role="status">{{ t('Loading reports…', 'Chargement des signalements…') }}</p>
    <div class="merchant-report-grid">
      <section :aria-label="t('Report queue', 'File des signalements')" class="merchant-report-queue">
        <div class="report-label">
          <label for="merchant-report-status">{{ t('Status', 'État') }}</label>
          <select id="merchant-report-status" :value="filter" :disabled="loading || writing || (Boolean(pending) && attempted)" @change="setFilter(($event.target as HTMLSelectElement).value as typeof filter)">
            <option value="ALL">{{ t('All reports', 'Tous les signalements') }}</option>
            <option value="OPEN">{{ label('OPEN') }}</option>
            <option value="AWAITING_VENDOR">{{ label('AWAITING_VENDOR') }}</option>
            <option value="RESOLVED">{{ label('RESOLVED') }}</option>
          </select>
        </div>
        <p v-if="!loading && !failure && !visibleReports.length" role="status">{{ t('No reports in this view.', 'Aucun signalement dans cette vue.') }}</p>
        <ul v-else class="report-list">
          <li v-for="report in visibleReports" :key="report.id">
            <button type="button" class="secondary report-row" :aria-current="report.id === selectedId ? 'true' : undefined"
              :disabled="writing || (Boolean(pending) && attempted)" @click="selectReport(report)">
              <strong>{{ report.merchantName }}</strong>
              <span>{{ reasonLabel(report.reason) }}</span>
              <small>{{ label(report.status) }}</small>
            </button>
          </li>
        </ul>
        <button v-if="hasMore" type="button" class="secondary"
          :disabled="loading || writing || (Boolean(pending) && attempted)" @click="loadReports(queuePage + 1)">
          {{ t('Load more reports', 'Afficher plus de signalements') }}
        </button>
      </section>

      <section v-if="selected" class="merchant-report-detail" :aria-label="t('Report detail', 'Détail du signalement')">
        <p class="eyebrow">{{ label(selected.status) }}</p>
        <h3>{{ selected.merchantName }}</h3>
        <p><strong>{{ reasonLabel(selected.reason) }}</strong> · <time :datetime="selected.createdAt">{{ formatAdminDateTime(selected.createdAt) }}</time></p>
        <p v-if="selected.details" class="report-message">{{ selected.details }}</p>
        <aside v-if="selected.suspension" class="report-suspension" :aria-label="t('Active selling suspension', 'Suspension de la vente en cours')">
          <strong>{{ t('Selling suspended until', 'Vente suspendue jusqu’au') }} <time :datetime="selected.suspension.endsAt">{{ formatAdminDateTime(selected.suspension.endsAt) }}</time></strong>
          <p class="report-message">{{ selected.suspension.reason }}</p>
        </aside>
        <h4>{{ t('History', 'Historique') }}</h4>
        <ol v-if="selected.entries.length" class="report-history">
          <li v-for="(entry, index) in selected.entries" :key="index">
            <strong>{{ eventLabel(entry.kind) }}</strong>
            <time :datetime="entry.createdAt">{{ formatAdminDateTime(entry.createdAt) }}</time>
            <p class="report-message">{{ entry.message }}</p>
            <p v-if="entry.endsAt">{{ t('Ends', 'Fin') }} · <time :datetime="entry.endsAt">{{ formatAdminDateTime(entry.endsAt) }}</time></p>
          </li>
        </ol>
        <p v-else class="subtle">{{ t('No follow-up recorded yet.', 'Aucun suivi enregistré pour le moment.') }}</p>

        <section v-if="pending" class="report-review" :aria-label="t('Review action', 'Vérifier l’action')">
          <h4>{{ label(pending.action) }}</h4>
          <p class="report-message">{{ pending.message }}</p>
          <p v-if="pending.durationHours">{{ t('Duration', 'Durée') }} · {{ pending.durationHours }} {{ t('hours', 'heures') }}</p>
          <div class="report-actions">
            <button v-if="!attempted" type="button" class="secondary" :disabled="writing" @click="edit">{{ t('Edit', 'Modifier') }}</button>
            <button type="button" :disabled="writing || loading" @click="submit">{{ writing ? t('Recording…', 'Enregistrement…') : attempted ? t('Retry the same action', 'Réessayer la même action') : t('Confirm action', 'Confirmer l’action') }}</button>
          </div>
        </section>
        <form v-else-if="actions.length && !stale" class="report-form" @submit.prevent="review">
          <div class="report-label">
            <label for="merchant-report-action">{{ t('Next action', 'Prochaine action') }}</label>
            <select id="merchant-report-action" v-model="draftAction" required :disabled="loading">
              <option value="" disabled>{{ t('Choose an action', 'Choisir une action') }}</option>
              <option v-for="action in actions" :key="action" :value="action">{{ label(action) }}</option>
            </select>
          </div>
          <template v-if="draftAction">
            <label class="report-label">
              {{ t('Message to the vendor', 'Message au commerçant') }}
              <textarea v-model="message" required rows="3" :maxlength="merchantReportMessageMax" :disabled="loading" />
            </label>
            <label v-if="draftAction === 'SUSPEND'" class="report-label">
              {{ t('Suspension duration in hours', 'Durée de la suspension en heures') }}
              <input v-model.number="durationHours" type="number" min="1" max="720" step="1" required :disabled="loading" />
            </label>
            <button type="submit" :disabled="loading || !message.trim()">{{ t('Review action', 'Vérifier l’action') }}</button>
          </template>
        </form>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.merchant-reports { width: min(940px, calc(100vw - 32px)); max-width: none; max-height: calc(100dvh - 32px); margin: auto; border: 1px solid var(--line); background: var(--surface); color: var(--ink); }
.merchant-reports::backdrop { background: rgb(18 31 25 / 52%); }
.report-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.merchant-report-grid { display: grid; grid-template-columns: minmax(210px, 1fr) minmax(0, 2fr); gap: 24px; align-items: start; }
.merchant-report-queue, .merchant-report-detail, .report-form, .report-label { display: grid; gap: 8px; }
.report-label { color: var(--ink-soft); }
.merchant-report-detail h3, .merchant-report-detail h4, .merchant-report-detail p { margin: 0; }
.report-list, .report-history { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.report-list { max-height: 48dvh; overflow-y: auto; overflow-x: hidden; padding: 2px; }
.report-row { display: grid; text-align: start; justify-content: start; width: 100%; gap: 3px; white-space: normal; }
.report-row[aria-current='true'] { background: var(--surface-soft); border-color: var(--ink-soft); }
.report-message { overflow-wrap: anywhere; white-space: pre-wrap; }
.report-history li, .report-review, .report-suspension { border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
.report-review { display: grid; gap: 8px; }
.report-suspension { background: var(--surface-soft); }
.report-history time { color: var(--muted); margin-inline-start: 7px; }
@media (max-width: 700px) { .merchant-report-grid { grid-template-columns: 1fr; } }
</style>
