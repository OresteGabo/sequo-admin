export type MerchantReportStatus = 'OPEN' | 'AWAITING_VENDOR' | 'RESOLVED'
export type MerchantReportAction = 'REQUEST_EXPLANATION' | 'WARN' | 'SUSPEND' | 'LIFT_SUSPENSION' | 'RESOLVE'
export type MerchantReportEntry = {
  kind: MerchantReportAction | 'VENDOR_REPLY'
  message: string
  createdAt: string
  endsAt?: string | null
}
export type MerchantReport = {
  id: string
  merchantId: string
  merchantName: string
  reason: string
  details?: string | null
  createdAt: string
  status: MerchantReportStatus
  version: number
  entries: MerchantReportEntry[]
  suspension: { caseId: string; reason: string; endsAt: string } | null
  canCommunicate: boolean
  canSuspend: boolean
}

export type MerchantReportSubmission = {
  action: MerchantReportAction
  message: string
  expectedVersion: number
  requestId: string
  durationHours?: number
}

export function availableMerchantReportActions(report: MerchantReport): MerchantReportAction[] {
  const actions: MerchantReportAction[] = []
  const ownSuspension = report.suspension?.caseId === report.id
  if (report.status !== 'RESOLVED' && report.canCommunicate) {
    actions.push('REQUEST_EXPLANATION', 'WARN')
  }
  if (report.canSuspend) {
    if (ownSuspension) actions.push('LIFT_SUSPENSION')
    else if (!report.suspension && report.status !== 'RESOLVED') actions.push('SUSPEND')
  }
  if (report.canCommunicate && report.status !== 'RESOLVED') actions.push('RESOLVE')
  return actions
}

export const merchantReportPageSize = 100

export function mergeMerchantReportPage(
  previous: MerchantReport[],
  incoming: MerchantReport[],
  page: number,
  pendingReport?: MerchantReport,
): MerchantReport[] {
  const merged = new Map((page === 0 ? [] : previous).map(report => [report.id, report]))
  for (const report of incoming) merged.set(report.id, report)
  if (pendingReport && !merged.has(pendingReport.id)) merged.set(pendingReport.id, pendingReport)
  return Array.from(merged.values())
}

export const merchantReportMessageMax = 1000
export const validSuspensionHours = (hours: number): boolean => Number.isInteger(hours) && hours >= 1 && hours <= 720

export function buildMerchantReportSubmission(
  report: MerchantReport,
  action: MerchantReportAction,
  message: string,
  durationHours: number,
  requestId: string,
): MerchantReportSubmission | undefined {
  const note = message.trim()
  if (!availableMerchantReportActions(report).includes(action) || !note || note.length > merchantReportMessageMax) return
  if (action === 'SUSPEND' && !validSuspensionHours(durationHours)) return
  return { action, message: note, expectedVersion: report.version, requestId, ...(action === 'SUSPEND' ? { durationHours } : {}) }
}
