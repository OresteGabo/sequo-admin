import { t } from './adminLocale.ts'

/** Messages written by the Admin client for expected validation and workflow failures. */
export class AdminDisplayError extends Error {
  private readonly french?: string

  constructor(english: string, french?: string) {
    super(english)
    this.french = french
  }

  displayMessage(): string {
    return t(this.message, this.french ?? this.message)
  }
}

export class AdminRequestError extends Error {
  readonly status?: number
  readonly code?: string
  readonly requestId?: string
  readonly retryAfterMs?: number

  constructor(status?: number, code?: string, requestId?: string, retryAfterMs?: number) {
    super('Admin request failed.')
    this.status = status
    this.code = code
    this.requestId = requestId
    this.retryAfterMs = retryAfterMs
  }
}

export class AdminNetworkError extends Error {
  readonly kind: 'offline' | 'timeout' | 'network'

  constructor(kind: AdminNetworkError['kind']) {
    super('Admin connection failed.')
    this.kind = kind
  }
}

export function browserIsOnline(): boolean {
  return globalThis.navigator?.onLine !== false
}

/** Keep the deadline active through response parsing and remove it when the operation settles. */
export async function withAdminDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  controller = new AbortController(),
  timeoutMs = 20_000,
): Promise<T> {
  if (!browserIsOnline()) throw new AdminNetworkError('offline')
  const timer = setTimeout(() => controller.abort(new AdminNetworkError('timeout')), timeoutMs)
  try {
    controller.signal.throwIfAborted()
    return await operation(controller.signal)
  } catch (failure) {
    if (controller.signal.aborted) throw controller.signal.reason
    if (failure instanceof TypeError) throw new AdminNetworkError(browserIsOnline() ? 'network' : 'offline')
    throw failure
  } finally {
    clearTimeout(timer)
  }
}

const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const errorCodePattern = /^[a-z][a-z0-9_]{0,79}$/

function validRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && requestIdPattern.test(value) ? value : undefined
}

export function responseRequestId(response: Response): string | undefined {
  return validRequestId(response.headers.get('X-Request-ID'))
}

export async function readAdminRequestError(response: Response): Promise<AdminRequestError> {
  const body: unknown = await response.json().catch(() => undefined)
  const fields = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  const code = typeof fields.code === 'string' && errorCodePattern.test(fields.code) ? fields.code : undefined
  const requestId = responseRequestId(response) ?? validRequestId(fields.requestId)
  const advertised = response.headers.get('Retry-After')?.trim()
  const delay = advertised && (/^\d+$/.test(advertised) ? Number(advertised) * 1000 : Date.parse(advertised) - Date.now())
  const retryAfterMs = typeof delay === 'number' && Number.isFinite(delay) ? Math.min(2_147_483_647, Math.max(delay, 0)) : undefined
  return new AdminRequestError(response.status, code, requestId, retryAfterMs)
}

export async function readAdminJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw await readAdminRequestError(response)
  try {
    return await response.json() as T
  } catch {
    throw new AdminRequestError(response.status, undefined, responseRequestId(response))
  }
}

const businessMessages: Readonly<Record<string, readonly [string, string]>> = {
  access_stale_revision: ['Account access changed. Refresh the record and review your action.', 'L’accès au compte a changé. Actualisez le dossier et vérifiez votre action.'],
  account_deletion_access_blocked: ['A deletion request blocks this account’s access.', 'Une demande de suppression bloque l’accès à ce compte.'],
  account_exists: ['An account already uses these contact details. Review it in Users.', 'Un compte utilise déjà ces coordonnées. Consultez-le dans Utilisateurs.'],
  catalog_product_stale: ['This product changed. Refresh it before editing again.', 'Ce produit a changé. Actualisez-le avant de le modifier.'],
  directory_stale_revision: ['This profile changed. Refresh it before making another change.', 'Ce profil a changé. Actualisez-le avant une nouvelle modification.'],
  enrollment_stale_revision: ['The account changed. Refresh it before reviewing this enrollment.', 'Le compte a changé. Actualisez-le avant de vérifier l’inscription.'],
  offer_unavailable: ['This delivery offer is no longer available.', 'Cette offre de livraison est expirée ou indisponible.'],
  partner_account_changed: ['The applicant’s account changed. Refresh the application before reviewing it.', 'Le compte du demandeur a changé. Actualisez la candidature avant de l’examiner.'],
  partner_application_changed: ['This application changed. Refresh its current review.', 'Cette candidature a changé. Actualisez le dossier.'],
  partner_identity_conflict: ['These contact details belong to different accounts. Review them before continuing.', 'Ces coordonnées correspondent à des comptes différents. Vérifiez-les avant de poursuivre.'],
  partner_retry_conflict: ['This retry differs from the saved action. Review its history before continuing.', 'Cette relance diffère de l’action enregistrée. Consultez son historique avant de poursuivre.'],
  relay_locker_custody_active: ['This locker still has a parcel. Complete its recorded pickup before restoring it.', 'Ce casier contient encore un colis. Terminez son retrait enregistré avant de le remettre en service.'],
  relay_locker_custody_unverified: ['Check this locker’s parcel records before changing its availability.', 'Vérifiez le registre des colis de ce casier avant de modifier sa disponibilité.'],
}

export function appendRequestId(message: string, cause: unknown): string {
  const requestId = cause instanceof AdminRequestError ? validRequestId(cause.requestId) : undefined
  return requestId ? `${message} ${t('Support reference', 'Référence pour l’assistance')} ${requestId}` : message
}

export function displayAdminError(cause: unknown, fallback: string): string {
  if (cause instanceof AdminDisplayError) return cause.displayMessage()
  if (cause instanceof AdminNetworkError) {
    if (cause.kind === 'offline') return t('You’re offline. Reconnect and try again.', 'Vous êtes hors ligne. Reconnectez-vous et réessayez.')
    if (cause.kind === 'timeout') return t('The server took too long to respond. Try again.', 'Le serveur a mis trop de temps à répondre. Réessayez.')
    return t('Could not reach SEQUO. Check your connection and try again.', 'SEQUO est injoignable. Vérifiez votre connexion et réessayez.')
  }
  if (!(cause instanceof AdminRequestError)) return fallback
  const { code, status } = cause
  const business = status !== undefined && status >= 400 && status < 500 && code &&
    Object.hasOwn(businessMessages, code) ? businessMessages[code] : undefined
  const message = business ? t(...business)
    : status === 401 ? t('Your session ended. Please sign in again.', 'Votre session a expiré. Reconnectez-vous.')
    : status === 403 ? t('Your account does not have access to this action.', 'Votre compte ne permet pas cette action.')
    : status === 429 ? t('Too many requests. Wait a moment and try again.', 'Trop de requêtes. Patientez avant de réessayer.')
    : status === 413 ? t('This file is too large to upload.', 'Ce fichier est trop volumineux pour être envoyé.')
    : fallback
  return appendRequestId(message, cause)
}

export function isTemporaryAdminFailure(cause: unknown): boolean {
  return cause instanceof AdminNetworkError || (cause instanceof AdminRequestError &&
    (cause.status === undefined || cause.status === 408 || cause.status === 429 || cause.status >= 500))
}
