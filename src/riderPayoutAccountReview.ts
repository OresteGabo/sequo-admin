import { AdminDisplayError } from './adminErrors.ts'

type Provider = 'YAS_TOGO' | 'MOOV_AFRICA'
type RequestStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUPERSEDED'
export type RiderPayoutDecision = 'APPROVE' | 'REJECT'

export type RiderPayoutRequest = {
  id: string
  provider: Provider
  phoneNumber: string
  accountHolderName: string
  status: RequestStatus
  submittedAt: string
  updatedAt: string
  reviewedAt: string | null
  reason: string | null
}

type Identity = {
  profileName: string | null
  reviewedName: string | null
  approvedApplicationId: string | null
  reviewedAt: string | null
}

export type RiderPayoutReviewOverview = {
  courierId: string
  identity: Identity
  verifiedAccount: RiderPayoutRequest | null
  requests: RiderPayoutRequest[]
}

export type RiderPayoutReviewIntent = Readonly<{
  decision: RiderPayoutDecision
  expectedUpdatedAt: string
  idempotencyKey: string
  reason?: string
  identityMatched: boolean
  walletOwnershipChecked: boolean
}>

export const payoutRejectionLimit = 500
const maskedPhone = /^\+228 •••• [0-9]{4}$/
const fullPhone = /^\+228[0-9]{8}$/
const providers = ['YAS_TOGO', 'MOOV_AFRICA']
const statuses = ['PENDING', 'VERIFIED', 'REJECTED', 'SUPERSEDED']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isTimestamp(value: unknown): value is string {
  return isText(value) && Number.isFinite(Date.parse(value))
}

function isRequest(data: unknown, phone: RegExp): data is RiderPayoutRequest {
  return isRecord(data) && isText(data.id) && isText(data.provider) && providers.includes(data.provider) &&
    typeof data.phoneNumber === 'string' && phone.test(data.phoneNumber) && isText(data.accountHolderName) &&
    isText(data.status) && statuses.includes(data.status) && isTimestamp(data.submittedAt) && isTimestamp(data.updatedAt) &&
    (data.reviewedAt == null || isTimestamp(data.reviewedAt)) && (data.reason == null || isText(data.reason))
}

export function checkedPayoutReviewOverview(data: unknown, riderId: string): RiderPayoutReviewOverview {
  if (!isRecord(data) || data.courierId !== riderId || !isRecord(data.identity) || !Array.isArray(data.requests) ||
      !data.requests.every(item => isRequest(item, maskedPhone)) ||
      (data.verifiedAccount != null && (!isRequest(data.verifiedAccount, maskedPhone) || data.verifiedAccount.status !== 'VERIFIED'))) {
    throw new AdminDisplayError('The destination overview could not be verified.', 'Impossible de vérifier le récapitulatif du compte de versement.')
  }
  const { profileName, reviewedName, approvedApplicationId, reviewedAt } = data.identity
  return {
    courierId: riderId,
    identity: {
      profileName: isText(profileName) ? profileName : null,
      reviewedName: isText(reviewedName) ? reviewedName : null,
      approvedApplicationId: isText(approvedApplicationId) ? approvedApplicationId : null,
      reviewedAt: isTimestamp(reviewedAt) ? reviewedAt : null,
    },
    verifiedAccount: data.verifiedAccount ?? null,
    requests: data.requests,
  }
}

export function checkedPendingPayoutRequest(data: unknown, riderId: string, expected: RiderPayoutRequest): RiderPayoutRequest {
  if (!isRecord(data) || data.courierId !== riderId || !isRequest(data.request, fullPhone) ||
      data.request.id !== expected.id || data.request.updatedAt !== expected.updatedAt || data.request.status !== 'PENDING') {
    throw new AdminDisplayError('Refresh and review the current request.', 'Actualisez puis examinez la demande actuelle.')
  }
  return data.request
}

export function preparePayoutReview(
  request: RiderPayoutRequest,
  decision: RiderPayoutDecision,
  idempotencyKey: string,
  reason: string,
  identityMatched: boolean,
  walletOwnershipChecked: boolean,
): RiderPayoutReviewIntent {
  if (request.status !== 'PENDING' || !fullPhone.test(request.phoneNumber)) {
    throw new AdminDisplayError('Open the current request before deciding.', 'Ouvrez la demande actuelle avant de prendre une décision.')
  }
  const approval = decision === 'APPROVE'
  const cleanReason = reason.replace(/[\r\n\t]+/g, ' ').trim()
  if (approval && (!identityMatched || !walletOwnershipChecked)) {
    throw new AdminDisplayError('Confirm both checks before approving.', 'Confirmez les deux vérifications avant de valider.')
  }
  if (!approval && (!cleanReason || cleanReason.length > payoutRejectionLimit)) {
    throw new AdminDisplayError('Enter a reason of 500 characters or fewer.', 'Indiquez un motif de 500 caractères maximum.')
  }
  return Object.freeze({
    decision,
    expectedUpdatedAt: request.updatedAt,
    idempotencyKey,
    ...(approval ? {} : { reason: cleanReason }),
    identityMatched: approval && identityMatched,
    walletOwnershipChecked: approval && walletOwnershipChecked,
  })
}
