import { AdminDisplayError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
import type { AdminControlRequest } from './adminControls'
import { checkedPartnerApplication, type PartnerApplication, type RiderVerificationPhotoKind } from './partnerOnboarding.ts'

export type RiderVerificationSite = {
  id: string
  name: string
  address: string
  hours?: string | null
  latitude?: number | null
  longitude?: number | null
}

export type RiderVerificationVisit = {
  reference?: string | null
  site: RiderVerificationSite
  selectedAt: string
  verifiedAt: string | null
  siteAvailable: boolean
  requiredOriginalKinds: RiderVerificationPhotoKind[]
}

export type RiderVerification = { method: 'IN_APP' | 'IN_PERSON'; visit?: RiderVerificationVisit | null }
export type RiderInPersonIntent = Readonly<{
  visitReference: string
  checkedPhotoKinds: readonly RiderVerificationPhotoKind[]
  expectedApplicationUpdatedAt: string
  idempotencyKey: string
}>

const originalLabels: Readonly<Record<RiderVerificationPhotoKind, readonly [string, string]>> = {
  IDENTITY_PHOTO: ['Original identity document', 'Pièce d’identité originale'],
  DRIVING_LICENCE: ['Original driving licence', 'Permis de conduire original'],
  VEHICLE_DOCUMENT: ['Original vehicle document', 'Document original du véhicule'],
  PROFILE_PHOTO: ['Applicant present and matches the identity document', 'Personne présente et conforme à la pièce d’identité'],
}

export function riderOriginalLabel(kind: RiderVerificationPhotoKind): string {
  return Object.hasOwn(originalLabels, kind) ? t(...originalLabels[kind]) : t('Required original', 'Original requis')
}

export function activeRiderInPersonVisit(application: PartnerApplication): RiderVerificationVisit | undefined {
  const verification = application.verification
  const visit = verification?.method === 'IN_PERSON' ? verification.visit : null
  if (application.kind !== 'RIDER' || !application.signedInRiderApplicant || application.state !== 'PENDING' ||
      !visit?.site?.id || !visit.site.name || !visit.site.address || visit.siteAvailable !== true || visit.verifiedAt ||
      !application.reviewRequests?.some(item => item.requiredPhotoKinds?.length && !item.respondedAt) ||
      !Array.isArray(visit.requiredOriginalKinds) || !visit.requiredOriginalKinds.length ||
      new Set(visit.requiredOriginalKinds).size !== visit.requiredOriginalKinds.length || !visit.requiredOriginalKinds.every(kind => Object.hasOwn(originalLabels, kind))) return
  return visit
}

export function normalizeRiderVisitCode(value?: string): string | undefined {
  const code = value?.trim().toUpperCase()
  return code && /^RV(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/.test(code) ? code : undefined
}

export function riderInPersonIntent(
  application: PartnerApplication, visitReference: string, checked: readonly RiderVerificationPhotoKind[], key: string,
): RiderInPersonIntent {
  const visit = activeRiderInPersonVisit(application)
  if (!visit || !application.updatedAt || !key) {
    throw new AdminDisplayError('Refresh the application before recording the visit.', 'Actualisez la candidature avant d’enregistrer la visite.')
  }
  const reference = normalizeRiderVisitCode(visitReference)
  if (!reference) {
    throw new AdminDisplayError('Enter the visit reference shown by the applicant.', 'Saisissez la référence de visite présentée par la personne candidate.')
  }
  if (checked.length !== visit.requiredOriginalKinds.length || !visit.requiredOriginalKinds.every(kind => checked.includes(kind))) {
    throw new AdminDisplayError('Confirm every required original before recording the visit.', 'Confirmez tous les originaux requis avant d’enregistrer la visite.')
  }
  return Object.freeze({ visitReference: reference, checkedPhotoKinds: Object.freeze([...visit.requiredOriginalKinds]),
    expectedApplicationUpdatedAt: application.updatedAt, idempotencyKey: key })
}

export async function recordRiderInPersonReview(
  request: AdminControlRequest, applicationId: string, intent: RiderInPersonIntent,
): Promise<PartnerApplication> {
  const path = `/api/admin/web/partner-applications/${encodeURIComponent(applicationId)}/rider-in-person-verification`
  const application = checkedPartnerApplication(await request<PartnerApplication>(path, true, 'POST', intent), applicationId, 'RIDER')
  const verification = application.verification
  if (verification?.method !== 'IN_PERSON' || verification.visit?.reference !== intent.visitReference || !verification.visit.verifiedAt ||
      !Number.isFinite(Date.parse(verification.visit.verifiedAt))) {
    throw new AdminDisplayError('The visit could not be confirmed. Retry the same check.', 'Impossible de confirmer la visite. Réessayez la même vérification.')
  }
  return application
}
