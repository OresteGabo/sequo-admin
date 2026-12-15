import { t } from './adminLocale.ts'
import { AdminDisplayError } from './adminErrors.ts'
import type { AdminControlRequest } from './adminControls'
export const partnerKinds = ['VENDOR', 'RIDER', 'HUB'] as const
export type PartnerKind = typeof partnerKinds[number]
export type PartnerDraft = { displayName: string; email: string; phoneNumber: string; businessName: string; city: string; neighborhood: string; landmark: string; latitude: string; longitude: string; vehicleType: string }
export type PartnerDetails = { displayName: string; email: string | null; phoneNumber: string | null; businessName: string | null; city: string; neighborhood: string; landmark: string | null; latitude: number | null; longitude: number | null; vehicleType: string | null }
export type PartnerPreview = { details: PartnerDetails; existingAccount: { id: string; publicReference: string; displayName: string | null; email: string | null; phoneNumber: string | null; roles: string[]; updatedAt: string } | null }
export type PartnerRejectionEmailStatus = 'QUEUED' | 'SENT' | 'FAILED' | 'NO_EMAIL' | 'NOT_QUEUED'
export type PartnerOperation = { id: string; action: string; kind: PartnerKind; actorUserId: string | null; actorReference: string | null; applicationId: string | null; userId: string | null; userReference: string | null; entityId: string | null; entityReference: string | null; reason: string; details: PartnerDetails; createdAt: string; rejectionEmailStatus?: PartnerRejectionEmailStatus | null }
export type PartnerApplication = { id: string; kind: PartnerKind; state: 'PENDING' | 'APPROVED' | 'REJECTED'; details: PartnerDetails; submittedAt: string; updatedAt: string; reviewReason: string | null; operation: PartnerOperation | null; history: PartnerOperation[] }
export type PartnerIntent = { actorId: string; kind: PartnerKind; action: 'REGISTER' | 'APPROVE' | 'REJECT'; applicationId: string | null; body: { details?: PartnerDetails; expectedUserUpdatedAt?: string | null; expectedApplicationUpdatedAt?: string; workforceType?: string; reason: string; idempotencyKey: string } }
export const blankPartnerDraft = (): PartnerDraft => ({ displayName:'', email:'', phoneNumber:'', businessName:'', city:'', neighborhood:'', landmark:'', latitude:'', longitude:'', vehicleType:'' })
export const draftFromDetails = (d: PartnerDetails): PartnerDraft => ({ displayName:d.displayName ?? '', email:d.email ?? '', phoneNumber:d.phoneNumber ?? '', businessName:d.businessName ?? '', city:d.city ?? '', neighborhood:d.neighborhood ?? '', landmark:d.landmark ?? '', latitude:d.latitude == null ? '' : String(d.latitude), longitude:d.longitude == null ? '' : String(d.longitude), vehicleType:d.vehicleType ?? '' })
type MapPin = { latitude: number; longitude: number }

function validMapPin(latitude: number | null, longitude: number | null): MapPin | null {
  if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

export function parsePartnerMapPin(link: string): MapPin | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['www.openstreetmap.org', 'openstreetmap.org'].includes(url.hostname) || url.pathname !== '/') return null
  // Only marker parameters identify the pin. The viewport in the fragment can point elsewhere.
  const latitude = url.searchParams.getAll('mlat')
  const longitude = url.searchParams.getAll('mlon')
  const decimal = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/
  if (latitude.length !== 1 || longitude.length !== 1 || !decimal.test(latitude[0]!) || !decimal.test(longitude[0]!)) return null
  return validMapPin(Number(latitude[0]), Number(longitude[0]))
}

export function partnerMapPinUrl(latitude: number | null, longitude: number | null): string | null {
  const pin = validMapPin(latitude, longitude)
  return pin ? `https://www.openstreetmap.org/?mlat=${pin.latitude}&mlon=${pin.longitude}#map=17/${pin.latitude}/${pin.longitude}` : null
}

export function partnerDetails(kind: PartnerKind, d: PartnerDraft, mapPinLink = ''): PartnerDetails {
  if (!d.displayName.trim() || !d.city.trim() || !d.neighborhood.trim()) throw new AdminDisplayError('Enter the person’s name, city and neighborhood.', 'Indiquez le nom, la ville et le quartier de la personne.')
  if (!d.email.trim() && !d.phoneNumber.trim()) throw new AdminDisplayError('Provide an email or international phone number.', 'Indiquez une adresse e-mail ou un numéro de téléphone avec indicatif international.')
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) throw new AdminDisplayError('Check the email address.', 'Vérifiez l’adresse e-mail.')
  if (d.phoneNumber.trim() && !/^\+[1-9][0-9]{7,14}$/.test(d.phoneNumber.trim().replace(/[ -]/g,''))) throw new AdminDisplayError('Use an international phone number, for example +228…', 'Utilisez un numéro avec indicatif international, par exemple +228…')
  if (kind !== 'RIDER' && !d.businessName.trim()) throw new AdminDisplayError('Enter the shop or hub name.', 'Indiquez le nom de la boutique ou du point relais.')
  if (kind === 'RIDER' && !['Moto','Bicycle','Car','Van'].includes(d.vehicleType)) throw new AdminDisplayError('Choose the rider vehicle.', 'Choisissez le véhicule du livreur.')
  let latitude = d.latitude.trim() ? Number(d.latitude) : null
  let longitude = d.longitude.trim() ? Number(d.longitude) : null
  if (kind === 'HUB' && mapPinLink.trim()) {
    const pin = parsePartnerMapPin(mapPinLink)
    if (!pin) throw new AdminDisplayError('Paste the full OpenStreetMap link with a marker on the relay point.', 'Collez le lien OpenStreetMap complet avec un repère sur le point relais.')
    latitude = pin.latitude
    longitude = pin.longitude
  }
  if ((latitude !== null || longitude !== null) && !validMapPin(latitude, longitude)) {
    throw new AdminDisplayError('The saved map location is invalid.', 'L’emplacement enregistré est invalide.')
  }
  if (kind === 'HUB' && latitude === null) {
    throw new AdminDisplayError('Add a map pin for this relay point.', 'Ajoutez un repère sur la carte pour ce point relais.')
  }
  return { displayName:d.displayName.trim(), email:d.email.trim() || null, phoneNumber:d.phoneNumber.trim() || null, businessName:kind === 'RIDER' ? null : d.businessName.trim(), city:d.city.trim(), neighborhood:d.neighborhood.trim(), landmark:d.landmark.trim() || null, latitude, longitude, vehicleType:kind === 'RIDER' ? d.vehicleType : null }
}
export function preparePartnerIntent(actorId: string, kind: PartnerKind, preview: PartnerPreview, reason: string, key: string, workforceType: string, application: PartnerApplication | null = null): PartnerIntent {
  if (!actorId || !reason.trim() || reason.trim().length > 1000 || !key || (kind === 'RIDER' && !['Freelancer','SequoSalaried'].includes(workforceType))) throw new AdminDisplayError('Confirm the review reason and workforce.', 'Confirmez le motif de la décision et, pour un livreur, son statut professionnel.')
  if (application && (application.state !== 'PENDING' || application.kind !== kind)) throw new AdminDisplayError('Refresh this application before reviewing it.', 'Actualisez la candidature avant de l’examiner.')
  return structuredClone({ actorId, kind, action: application ? 'APPROVE' : 'REGISTER', applicationId:application?.id ?? null, body: { details:preview.details, expectedUserUpdatedAt:preview.existingAccount?.updatedAt ?? null, workforceType, reason:reason.trim(), idempotencyKey:key, ...(application ? { expectedApplicationUpdatedAt:application.updatedAt } : {}) } })
}
export function restorePartnerIntent(raw: string, actorId: string, kind: PartnerKind): PartnerIntent {
  const value = JSON.parse(raw) as PartnerIntent
  if (!value || value.actorId !== actorId || value.kind !== kind || !['REGISTER','APPROVE','REJECT'].includes(value.action) || !value.body?.idempotencyKey || !value.body.reason || (value.action !== 'REGISTER' && !/^[a-f0-9-]{36}$/i.test(value.applicationId ?? '')) || (value.action !== 'REJECT' && !value.body.details)) throw new AdminDisplayError('The saved decision could not be reopened. Check the application history before discarding it.', 'Impossible de rouvrir la décision. Vérifiez l’historique de la candidature avant de l’abandonner.')
  return value
}
export async function sendPartnerIntent(request: AdminControlRequest, intent: PartnerIntent): Promise<PartnerOperation> {
  const path = intent.action === 'REGISTER' ? `/api/admin/web/onboarding/${intent.kind}` : `/api/admin/web/partner-applications/${encodeURIComponent(intent.applicationId!)}/${intent.action.toLowerCase()}`
  const result = await request<PartnerOperation>(path, true, 'POST', intent.body)
  return verifyPartnerOperation(result, intent)
}
export function verifyPartnerOperation(result: PartnerOperation, intent: PartnerIntent): PartnerOperation {
  if (result.actorUserId !== intent.actorId || result.kind !== intent.kind || result.action !== intent.action || result.applicationId !== intent.applicationId || !result.id || (intent.action !== 'REJECT' && (!result.entityId || !result.userId || !result.entityReference || !result.userReference))) throw new AdminDisplayError('The decision is awaiting confirmation. Retry the same action.', 'La décision reste à confirmer. Relancez l’action enregistrée.')
  return result
}

export function partnerRejectionEmailMessage(operation: PartnerOperation): string | null {
  if (operation.action !== 'REJECT') return null
  const recipient = operation.details?.email?.trim()
  switch (operation.rejectionEmailStatus) {
    case 'QUEUED': return recipient
      ? t(`Email queued for ${recipient}.`, `E-mail mis en file d’attente pour ${recipient}.`)
      : t('Rejection email queued.', 'E-mail de refus mis en file d’attente.')
    case 'SENT': return recipient
      ? t(`The email provider accepted the message for ${recipient}.`, `Le prestataire de messagerie a accepté le message destiné à ${recipient}.`)
      : t('The email provider accepted the message.', 'Le prestataire de messagerie a accepté le message.')
    case 'FAILED': return t('The rejection email could not be sent.', 'L’e-mail de refus n’a pas pu être envoyé.')
    case 'NO_EMAIL': return t('Email unavailable. The application has no email address.', 'Aucune adresse e-mail n’a été fournie dans la candidature.')
    case 'NOT_QUEUED': return t('No rejection email was queued.', 'Aucun e-mail de refus n’a été mis en file d’attente.')
    default: return null
  }
}
