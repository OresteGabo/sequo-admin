import { AdminDisplayError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
export type CommissionRequest = <T>(path: string, retryAfterRefresh?: boolean, method?: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown) => Promise<T>
export type CommissionHistory = {
  id: string; action: 'SET' | 'RESET'; actorUserId: string | null; beforeRateBps: number; afterRateBps: number
  beforeOverridePresent: boolean; afterOverridePresent: boolean; reason: string | null; createdAt: string
  idempotencyKey: string | null; revision: string
}
export type CommissionRead = {
  merchantId: string; commissionRateBps: number
  override?: { commissionRateBps: number; reason: string | null; updatedByUserId: string; updatedAt: string } | null
  defaultRateBps?: number; minRateBps?: number; maxRateBps?: number; revision?: string; operationId?: string | null
  history?: CommissionHistory[]
}
export type CommissionIntent = {
  actorId: string; merchantId: string; action: 'SET' | 'RESET'; beforeRateBps: number; afterRateBps: number
  body: { commissionRateBps?: number; reason: string; expectedRevision: string; idempotencyKey: string }
  acknowledged: boolean
}
export const commissionPath = (merchantId: string) => `/api/commissions/merchant-overrides/${encodeURIComponent(merchantId)}`
export function validMerchantId(id: string): boolean { return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id) }
export async function readCommission(merchantId: string, request: CommissionRequest): Promise<CommissionRead> {
  const id = merchantId.trim()
  if (!validMerchantId(id)) throw new AdminDisplayError(t('Check the merchant reference.', 'Vérifiez la référence du commerçant.'))
  const read = await request<CommissionRead>(commissionPath(id))
  if (read.merchantId !== id || !Number.isSafeInteger(read.commissionRateBps)) throw new AdminDisplayError(t('Another merchant was loaded. Refresh before changing the rate.', 'Un autre commerçant a été chargé. Actualisez avant de modifier le taux.'))
  return read
}
export function commissionWritesSupported(read: CommissionRead): boolean {
  return [read.minRateBps, read.maxRateBps, read.defaultRateBps].every(Number.isSafeInteger) &&
    read.minRateBps! <= read.defaultRateBps! && read.defaultRateBps! <= read.maxRateBps! &&
    typeof read.revision === 'string' && read.revision.length > 0 && Array.isArray(read.history)
}
export function commissionPercentToBps(value: string): number {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value.trim())) throw new AdminDisplayError(t('Enter a percentage with at most two decimal places.', 'Saisissez un pourcentage avec deux décimales au maximum.'))
  const [whole, fraction = ''] = value.trim().split('.')
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(bps)) throw new AdminDisplayError(t('Enter a valid commission percentage.', 'Saisissez un pourcentage de commission valide.'))
  return bps
}
export function createCommissionIntent(read: CommissionRead, actorId: string, action: 'SET' | 'RESET', percent: string, reason: string, key: string): CommissionIntent {
  if (!commissionWritesSupported(read)) throw new AdminDisplayError(t('Refresh to check the current rate and history before making changes.', 'Actualisez pour vérifier le taux et l’historique avant toute modification.'))
  const note = reason.trim()
  if (!note || note.length > 255) throw new AdminDisplayError(t('Enter a reason of at most 255 characters.', 'Saisissez un motif de 255 caractères au maximum.'))
  const rate = action === 'SET' ? commissionPercentToBps(percent) : read.defaultRateBps!
  if (rate < read.minRateBps! || rate > read.maxRateBps!) throw new AdminDisplayError(t('The rate is outside the allowed range.', 'Le taux est hors de la plage autorisée.'))
  if (!actorId || !key) throw new AdminDisplayError(t('Reload the merchant record and review the change before trying again.', 'Actualisez le dossier du commerçant et vérifiez la modification avant de réessayer.'))
  return { actorId, merchantId: read.merchantId, action, beforeRateBps: read.commissionRateBps, afterRateBps: rate,
    body: Object.freeze({ ...(action === 'SET' ? { commissionRateBps: rate } : {}), reason: note, expectedRevision: read.revision!, idempotencyKey: key }), acknowledged: false }
}
export function commissionIntentRecorded(read: CommissionRead, intent: CommissionIntent): boolean {
  return read.merchantId === intent.merchantId && Boolean(read.history?.some(entry =>
    Boolean(entry.id) && Boolean(entry.revision) && entry.idempotencyKey === intent.body.idempotencyKey && entry.actorUserId === intent.actorId && entry.action === intent.action &&
    entry.beforeRateBps === intent.beforeRateBps && entry.afterRateBps === intent.afterRateBps &&
    entry.afterOverridePresent === (intent.action === 'SET') && entry.reason === intent.body.reason))
}
export async function writeCommissionIntent(intent: CommissionIntent, request: CommissionRequest, acknowledged: () => void): Promise<CommissionRead> {
  await request(commissionPath(intent.merchantId), true, intent.action === 'SET' ? 'PUT' : 'DELETE', intent.body)
  acknowledged()
  const read = await readCommission(intent.merchantId, request)
  if (!commissionIntentRecorded(read, intent)) throw new AdminDisplayError(t('The history does not confirm the change yet. Refresh or retry the same change.', 'L’historique ne confirme pas encore la modification. Actualisez ou réessayez la même modification.'))
  return read
}
