import type { AdminControlRequest } from './adminControls'
import { checkedPartnerApplication, partnerKinds, type PartnerApplication, type PartnerKind } from './partnerOnboarding.ts'

export const kycModes = ['IN_PERSON', 'IN_APP', 'APPLICATION_ONLY'] as const
export const kycStates = ['PENDING', 'APPROVED', 'REJECTED'] as const
const reviewStages = ['AWAITING_VISIT', 'AWAITING_DOCUMENTS', 'AWAITING_INFORMATION', 'VERIFIED_IN_PERSON', 'READY_FOR_REVIEW'] as const
export type KycMode = typeof kycModes[number]
export type KycStage = typeof reviewStages[number]
export type KycState = typeof kycStates[number]

type KycSite = { id: string; name: string }
export type KycApplication = {
  id: string
  kind: PartnerKind
  state: KycState
  mode: KycMode
  stage?: KycStage | null
  displayName: string
  businessName?: string | null
  phoneNumber?: string | null
  submittedAt: string
  updatedAt: string
  site?: (KycSite & { available: boolean }) | null
  verifiedAt?: string | null
}

type KycCounts = { pending: number; byKind: Record<PartnerKind, number>; inPerson: number; inApp: number; approvedToday: number }
export type KycQueue = {
  updatedAt: string
  page: number
  limit: number
  total: number
  counts: KycCounts
  sites: KycSite[]
  applications: KycApplication[]
}
export type KycFilters = { kind: PartnerKind | ''; state: KycState | ''; mode: KycMode | ''; siteId: string; search: string }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function optionalText(value: unknown): boolean {
  return value == null || typeof value === 'string'
}

function date(value: unknown): value is string {
  return text(value) && Number.isFinite(Date.parse(value))
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isSite(value: unknown): value is KycSite {
  return record(value) && text(value.id) && text(value.name)
}

function isApplication(value: unknown): value is KycApplication {
  return record(value) && text(value.id) && text(value.displayName) &&
    partnerKinds.some(kind => kind === value.kind) &&
    kycStates.some(state => state === value.state) &&
    kycModes.some(mode => mode === value.mode) &&
    (value.stage == null || reviewStages.some(stage => stage === value.stage)) &&
    [value.businessName, value.phoneNumber].every(optionalText) &&
    date(value.submittedAt) && date(value.updatedAt) &&
    (value.site == null || (record(value.site) && typeof value.site.available === 'boolean' && isSite(value.site))) &&
    (value.verifiedAt == null || date(value.verifiedAt))
}

function isCounts(value: unknown): value is KycCounts {
  if (!record(value) || !record(value.byKind)) return false
  const byKind = value.byKind
  return partnerKinds.every(kind => count(byKind[kind])) &&
    [value.pending, value.inPerson, value.inApp, value.approvedToday].every(count)
}

function uniqueRows<T extends { id: string }>(result: unknown, isRow: (value: unknown) => value is T): result is T[] {
  return Array.isArray(result) && result.every(isRow) && new Set(result.map(row => row.id)).size === result.length
}

export async function readKycQueue(request: AdminControlRequest, filters: KycFilters, page: number): Promise<KycQueue> {
  const params = new URLSearchParams({ page: String(page), limit: '30' })
  for (const [field, value] of Object.entries(filters)) {
    if (value) params.set(field, value)
  }
  const response = await request<unknown>(`/api/admin/web/kyc-verification?${params}`)
  if (!record(response) || !date(response.updatedAt) || !count(response.page) || response.page !== page ||
      !count(response.limit) || response.limit === 0 || !count(response.total) || !isCounts(response.counts) ||
      !uniqueRows(response.sites, isSite) || !uniqueRows(response.applications, isApplication)) {
    throw new Error('Invalid verification queue response.')
  }
  return {
    updatedAt: response.updatedAt, page: response.page, limit: response.limit, total: response.total,
    counts: response.counts, sites: response.sites, applications: response.applications,
  }
}

export function readKycApplication(request: AdminControlRequest, id: string, kind: PartnerKind): Promise<PartnerApplication> {
  return request<PartnerApplication>(`/api/admin/web/partner-applications/${encodeURIComponent(id)}`)
    .then(application => checkedPartnerApplication(application, id, kind))
}

export async function findRiderVisit(request: AdminControlRequest, visitReference: string): Promise<PartnerApplication> {
  const response = await request<unknown>('/api/admin/web/partner-applications/verification-lookup', true, 'POST', { visitReference })
  if (!record(response) || !text(response.applicationId)) throw new Error('Invalid visit lookup response.')
  return readKycApplication(request, response.applicationId, 'RIDER')
}
