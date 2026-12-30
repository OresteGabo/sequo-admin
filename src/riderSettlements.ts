import type { AdminControlRequest } from './adminControls'

export type ReceivingAccount = {
  latestStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUPERSEDED'
  provider: 'YAS_TOGO' | 'MOOV_AFRICA'
  hasVerifiedAccount: boolean
}

type RiderBalances = {
  earnedTotalCfa: number
  availableBalanceCfa: number
  onHoldCfa: number
  reviewRequiredCfa: number
  unverifiedTransferCfa: number
}

export type RiderSettlement = RiderBalances & {
  id: string
  publicReference?: string | null
  displayName?: string | null
  workforceType?: string | null
  historyCount: number
  settledMissionCount: number
  correctedEntryCount: number
  payoutAccount?: ReceivingAccount | null
}

type SettlementTotals = RiderBalances & {
  riderCount: number
  pendingAccountReviews?: number | null
}

export type RiderSettlements = {
  updatedAt: string
  totals: SettlementTotals
  riders: RiderSettlement[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function optionalText(value: unknown): boolean {
  return value == null || typeof value === 'string'
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isReceivingAccount(value: unknown): value is ReceivingAccount {
  return record(value) && ['PENDING', 'VERIFIED', 'REJECTED', 'SUPERSEDED'].some(status => value.latestStatus === status) &&
    (value.provider === 'YAS_TOGO' || value.provider === 'MOOV_AFRICA') && typeof value.hasVerifiedAccount === 'boolean'
}

function hasBalances(value: Record<string, unknown>): boolean {
  return [value.earnedTotalCfa, value.availableBalanceCfa, value.onHoldCfa, value.reviewRequiredCfa, value.unverifiedTransferCfa].every(count)
}

function isRider(value: unknown): value is RiderSettlement {
  return record(value) && text(value.id) && [value.publicReference, value.displayName, value.workforceType].every(optionalText) &&
    [value.historyCount, value.settledMissionCount, value.correctedEntryCount].every(count) && hasBalances(value) &&
    (value.payoutAccount == null || isReceivingAccount(value.payoutAccount))
}

function isTotals(value: unknown): value is SettlementTotals {
  return record(value) && count(value.riderCount) && hasBalances(value) &&
    (value.pendingAccountReviews == null || count(value.pendingAccountReviews))
}

export async function readRiderSettlements(request: AdminControlRequest): Promise<RiderSettlements> {
  const snapshot = await request<unknown>('/api/admin/web/rider-settlements')
  if (!record(snapshot) || !text(snapshot.updatedAt) || !Number.isFinite(Date.parse(snapshot.updatedAt)) ||
      !isTotals(snapshot.totals) || !Array.isArray(snapshot.riders) || !snapshot.riders.every(isRider) ||
      new Set(snapshot.riders.map(rider => rider.id)).size !== snapshot.riders.length) {
    throw new Error('Invalid rider settlements response.')
  }
  return { updatedAt: snapshot.updatedAt, totals: snapshot.totals, riders: snapshot.riders }
}
