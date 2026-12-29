import type { AdminControlRequest } from './adminControls'
import { t } from './adminLocale'

export type OrderQueueView = 'all' | 'pending' | 'attention'

export type OrderSummary = {
  id: string
  customerId: string
  publicReference?: string | null
  customerReference?: string | null
  serviceLevel: string
  route: string
  fulfillmentPriority: string
  customerFacingStatus: string
  itemSubtotalCfa: number
  deliveryFeeCfa: number
  totalCfa: number
  paymentProvider: string
  paymentStatus: string
  orderStatus: string
  createdAt?: string
  updatedAt?: string
}

type SignalReason = 'MERCHANT_RESPONSE' | 'PREPARATION' | 'MERCHANT_REVIEW' | 'DELIVERY_PROBLEM' | 'RELAY_PROBLEM'
type MerchantContact = { name: string; publicReference?: string | null; phoneNumber?: string | null }
type OrderQueueSignal = {
  reason: SignalReason
  since?: string | null
  dueAt?: string | null
  merchantContacts?: MerchantContact[]
}

export type OrderQueueRow = OrderSummary & { queueSignals: OrderQueueSignal[] }

export type OrderQueuePage = {
  rows: OrderQueueRow[]
  page: number
  pageSize: number
  total: number
  pendingCount: number
  attentionCount: number
  evaluatedAt: string
  nextDeadlineAt: string | null
}

export async function readOrderQueue(request: AdminControlRequest, criteria: { view: OrderQueueView; page: number; query?: string }) {
  const params = new URLSearchParams({ view: criteria.view, page: String(criteria.page) })
  if (criteria.query) params.set('q', criteria.query)
  const page = await request<OrderQueuePage>('/api/admin/web/orders/queue?' + params)
  if (!page || !Array.isArray(page.rows) || !Number.isInteger(page.pageSize) || page.pageSize <= 0 ||
    !Number.isInteger(page.total) || !Number.isInteger(page.page) || page.page < 0) throw new Error('Invalid Orders page')
  return page
}

const incidentLabels = {
  MERCHANT_REVIEW: ['Merchant issue needs review', 'Problème commerçant à examiner'],
  DELIVERY_PROBLEM: ['Delivery problem reported', 'Incident de livraison signalé'],
  RELAY_PROBLEM: ['Relay point issue', 'Incident en point relais'],
} as const

function elapsedTime(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / 60_000)
  if (minutes < 1) return t("less than a minute", "moins d’une minute")
  if (minutes < 60) return minutes + ' min'
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + ' h'
  const days = Math.floor(hours / 24)
  return days + t(days === 1 ? ' day' : ' days', days === 1 ? ' jour' : ' jours')
}

export function describeOrderSignals(signals: OrderQueueSignal[] | undefined, evaluatedAt?: string) {
  const now = Date.parse(evaluatedAt ?? '')
  const summaries = (signals ?? []).flatMap(signal => {
    const deadline = Date.parse(signal.dueAt ?? '')
    const isMerchantResponse = signal.reason === 'MERCHANT_RESPONSE'
    const isPreparation = signal.reason === 'PREPARATION'
    const hasDeadline = Number.isFinite(deadline)
    const hasElapsed = Number.isFinite(now)
    const incidentLabel = Object.hasOwn(incidentLabels, signal.reason)
      ? incidentLabels[signal.reason as keyof typeof incidentLabels]
      : undefined
    if (!isMerchantResponse && !isPreparation && !incidentLabel) return []
    const attention = !!incidentLabel || hasDeadline && hasElapsed && deadline <= now
    const label = incidentLabel ? t(incidentLabel[0], incidentLabel[1])
      : isMerchantResponse ? (attention
        ? t('Merchant response overdue', 'Réponse commerçant en retard')
        : t('Awaiting merchant response', 'En attente du commerçant'))
      : attention ? t('Preparation overdue', 'Préparation en retard')
        : t('Merchant preparing order', 'Préparation chez le commerçant')
    const dateTime = (hasDeadline ? signal.dueAt : signal.since) ?? ''
    const date = Date.parse(dateTime)
    const timestamp = Number.isFinite(date) ? new Date(date).toLocaleString(t('en-GB', 'fr-FR'), {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      ...(new Date(now).getFullYear() === new Date(date).getFullYear() ? {} : { year: 'numeric' }),
    }) : ''
    let timing = ''
    if (hasDeadline) {
      if (attention) timing = t('Overdue by ', 'En retard de ') + elapsedTime(now - deadline)
      else timing = t('Due ', 'Échéance ') + timestamp
    } else if (hasElapsed && timestamp) {
      const elapsed = elapsedTime(Math.max(0, now - date))
      timing = incidentLabel
        ? t('Updated ' + elapsed + ' ago', 'Mis à jour il y a ' + elapsed)
        : t('Waiting for ' + elapsed, 'En attente depuis ' + elapsed)
    }
    return [{
      key: signal.reason + dateTime,
      reason: signal.reason,
      merchantContacts: signal.merchantContacts ?? [],
      label,
      attention,
      timing,
      dateTime: timestamp ? dateTime : '',
      detailTiming: hasDeadline && !attention ? timing : [timing, timestamp].filter(Boolean).join(' · '),
      date: Number.isFinite(date) ? date : Infinity,
    }]
  })
  return summaries.sort((a, b) => Number(b.attention) - Number(a.attention) || a.date - b.date)
}
