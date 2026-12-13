import { AdminDisplayError } from './adminErrors.ts'
import { isValidReference, type PublicReferenceKind } from "./humanReference.ts"
import type { AdminControlRequest } from './adminControls'

export type EnrollmentKind = 'merchant' | 'courier'
export type EnrollmentOperation = { actorReference?: string; entityReference?: string; userReference?: string; id: string; kind: 'MERCHANT' | 'COURIER'; userId: string; entityId: string; actorUserId: string; reason: string; idempotencyKey: string; createdAt: string; recordedName: string | null; workforceType: string | null; vehicleType: string | null }
export type EnrollmentSnapshot = {
  user: { publicReference?: string; id: string; email: string | null; displayName: string | null; active: boolean; status: string; roles: string[]; updatedAt: string }
  merchants: { publicReference?: string; id: string; name: string; status: string; createdAt: string; updatedAt: string }[]
  courier: { publicReference?: string; id: string; status: string; workforceType: string | null; vehicleType: string | null; createdAt: string; updatedAt: string } | null
  history: EnrollmentOperation[]
}
export type EnrollmentDraft = { userId: string; name: string; workforceType: string; vehicleType: string; reason: string }
export type EnrollmentIntent = { version: 1; actorId: string; kind: EnrollmentKind; userId: string; body: Record<string, string> }
const record = (x: unknown): Record<string, unknown> => { if (!x || typeof x !== 'object' || Array.isArray(x)) throw new AdminDisplayError('Enrollment response is unavailable. Refresh before continuing.', 'Impossible de charger l’inscription. Actualisez avant de continuer.'); return x as Record<string, unknown> }
const text = (x: unknown, max = 255): string => { if (typeof x !== 'string' || !x.trim() || x.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x)) throw new AdminDisplayError('Invalid enrollment value.', 'Vérifiez les informations de l’inscription.'); return x }
const id = (x: unknown) => { const value = text(x, 128); if (value === '.' || value === '..' || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) throw new AdminDisplayError('Select a valid existing account.', 'Sélectionnez un compte existant valide.'); return value }
const nullable = (x: unknown): string | null => { if (x === null) return null; if (typeof x !== 'string' || x.length > 255 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x)) throw new AdminDisplayError('Invalid enrollment value.', 'Vérifiez les informations de l’inscription.'); return x }
const date = (x: unknown) => { const value = text(x, 64); if (!/^\d{4}-\d\d-\d\dT/.test(value) || !Number.isFinite(Date.parse(value))) throw new AdminDisplayError('The current server revision is unavailable.', 'Impossible de vérifier le compte actuel. Actualisez avant de continuer.'); return value }
const array = (x: unknown): unknown[] => { if (!Array.isArray(x) || x.length > 1000) throw new AdminDisplayError('Enrollment records are unavailable.', 'Les inscriptions sont indisponibles.'); return x }
const vehicles = ['Moto', 'Bicycle', 'Car', 'Van']
const workforces = ['SequoSalaried', 'Freelancer']

export function parseEnrollmentSnapshot(value: unknown, expectedUserId: string): EnrollmentSnapshot {
  const data = record(value), u = record(data.user)
  if (id(u.id) !== expectedUserId || typeof u.active !== 'boolean') throw new AdminDisplayError('The server returned another account. Refresh before continuing.', 'Un autre compte a été chargé. Actualisez avant de continuer.')
  const user = { ...referenceFields(u, { publicReference: "USER" }), id: id(u.id), email: nullable(u.email), displayName: nullable(u.displayName), active: u.active, status: text(u.status), roles: array(u.roles).map(role => text(role, 32)), updatedAt: date(u.updatedAt) }
  const merchants = array(data.merchants).map(value => { const m = record(value); return { ...referenceFields(m, { publicReference: "MERCHANT" }), id: id(m.id), name: text(m.name, 160), status: text(m.status), createdAt: date(m.createdAt), updatedAt: date(m.updatedAt) } })
  const c = data.courier === null ? null : record(data.courier)
  const courier = c ? { ...referenceFields(c, { publicReference: "COURIER" }), id: id(c.id), status: text(c.status), workforceType: nullable(c.workforceType), vehicleType: nullable(c.vehicleType), createdAt: date(c.createdAt), updatedAt: date(c.updatedAt) } : null
  const history = array(data.history).map(value => {
    const h = record(value)
    if (!['MERCHANT', 'COURIER'].includes(String(h.kind)) || id(h.userId) !== expectedUserId) throw new AdminDisplayError('Enrollment history is unavailable.', 'L’historique des inscriptions est indisponible.')
    return { ...referenceFields(h, { actorReference: "USER", userReference: "USER", entityReference: h.kind === "MERCHANT" ? "MERCHANT" : "COURIER" }), id: id(h.id), kind: h.kind as 'MERCHANT' | 'COURIER', userId: id(h.userId), entityId: id(h.entityId), actorUserId: id(h.actorUserId), reason: text(h.reason, 1000), idempotencyKey: id(h.idempotencyKey), createdAt: date(h.createdAt), recordedName: nullable(h.recordedName), workforceType: nullable(h.workforceType), vehicleType: nullable(h.vehicleType) }
  })
  return { user, merchants, courier, history }
}
export async function readEnrollment(request: AdminControlRequest, userId: string) {
  return parseEnrollmentSnapshot(await request(`/api/admin/web/enrollment/users/${encodeURIComponent(id(userId))}`), userId)
}
export function prepareEnrollment(kind: EnrollmentKind, actorId: string, draft: EnrollmentDraft, snapshot: EnrollmentSnapshot, key: string): EnrollmentIntent {
  if (snapshot.user.id !== draft.userId || snapshot.user.id === actorId) throw new AdminDisplayError('Select another existing account and load its current details.', 'Sélectionnez un autre compte existant et chargez ses informations.')
  const role = kind === 'merchant' ? 'MERCHANT_OWNER' : 'COURIER'
  if (!snapshot.user.active || snapshot.user.status !== 'ACTIVE' || !snapshot.user.roles.includes(role)) throw new AdminDisplayError(
    kind === 'merchant'
      ? 'Select an active account with the merchant owner role. A staff manager or owner can grant it in Users.'
      : 'Select an active account with the rider role. A staff manager or owner can grant it in Users.',
    kind === 'merchant'
      ? 'Sélectionnez un compte actif avec le rôle de propriétaire de boutique. Un responsable du personnel ou un propriétaire peut l’attribuer dans Utilisateurs.'
      : 'Sélectionnez un compte actif avec le rôle de livreur. Un responsable du personnel ou un propriétaire peut l’attribuer dans Utilisateurs.',
  )
  const body: Record<string, string> = { userId: id(draft.userId), expectedUserUpdatedAt: date(snapshot.user.updatedAt), reason: text(draft.reason.trim(), 1000), idempotencyKey: id(key) }
  if (kind === 'merchant') {
    body.name = text(draft.name.trim(), 160)
    if (snapshot.merchants.some(m => m.name.toLocaleLowerCase() === body.name!.toLocaleLowerCase())) throw new AdminDisplayError('This account already owns a merchant with that name. Use the existing record.', 'Ce compte possède déjà une boutique portant ce nom. Utilisez le dossier existant.')
  } else {
    if (snapshot.courier) throw new AdminDisplayError('This account already has a rider profile. Use its existing workforce controls.', 'Ce compte possède déjà un profil livreur. Ouvrez le dossier existant pour le gérer.')
    if (!workforces.includes(draft.workforceType) || !vehicles.includes(draft.vehicleType)) throw new AdminDisplayError('Choose the recorded workforce and supported vehicle.', 'Choisissez le statut professionnel et un véhicule proposé.')
    body.workforceType = draft.workforceType; body.vehicleType = draft.vehicleType
  }
  return { version: 1, actorId: id(actorId), kind, userId: body.userId!, body }
}
export const enrollmentStorageKey = (actorId: string, kind: EnrollmentKind) => `sequo_admin_enrollment_pending:${id(actorId)}:${kind}`
export function restoreEnrollment(raw: string, actorId: string, kind: EnrollmentKind): EnrollmentIntent {
  const value = record(JSON.parse(raw)), body = record(value.body)
  if (value.version !== 1 || value.actorId !== actorId || value.kind !== kind || body.userId !== value.userId) throw new AdminDisplayError('Saved enrollment belongs to another session or profile.', 'L’inscription enregistrée appartient à une autre session ou à un autre compte.')
  const expected = kind === 'merchant' ? ['userId', 'expectedUserUpdatedAt', 'reason', 'idempotencyKey', 'name'] : ['userId', 'expectedUserUpdatedAt', 'reason', 'idempotencyKey', 'workforceType', 'vehicleType']
  if (Object.keys(body).length !== expected.length || Object.keys(body).some(k => !expected.includes(k))) throw new AdminDisplayError('Saved enrollment is invalid.', 'L’inscription enregistrée est invalide.')
  const restored = Object.fromEntries(expected.map(k => [k, text(body[k], k === 'reason' ? 1000 : 160)]))
  id(restored.userId); id(restored.idempotencyKey); date(restored.expectedUserUpdatedAt)
  if (kind === 'courier' && (!workforces.includes(restored.workforceType!) || !vehicles.includes(restored.vehicleType!))) throw new AdminDisplayError('Saved enrollment is invalid.', 'L’inscription enregistrée est invalide.')
  return { version: 1, actorId: id(actorId), kind, userId: id(value.userId), body: restored }
}
function confirmed(snapshot: EnrollmentSnapshot, intent: EnrollmentIntent): EnrollmentOperation | undefined {
  const operation = snapshot.history.find(h => h.idempotencyKey === intent.body.idempotencyKey)
  if (!operation) return undefined
  if (operation.actorUserId !== intent.actorId || operation.kind !== intent.kind.toUpperCase() || operation.reason !== intent.body.reason ||
      (intent.kind === 'merchant' ? operation.recordedName !== intent.body.name : operation.workforceType !== intent.body.workforceType || operation.vehicleType !== intent.body.vehicleType)) throw new AdminDisplayError('The saved enrollment history conflicts with this reviewed intent. Investigate before continuing.', 'L’historique de l’inscription diffère des informations vérifiées. Consultez le dossier avant de continuer.')
  const exists = intent.kind === 'merchant' ? snapshot.merchants.some(m => m.id === operation.entityId) : snapshot.courier?.id === operation.entityId
  if (!exists) throw new AdminDisplayError('The enrollment history and current profile disagree. Investigate before continuing.', 'L’historique de l’inscription et le profil actuel diffèrent. Consultez le dossier avant de continuer.')
  return operation
}
export async function submitEnrollment(request: AdminControlRequest, intent: EnrollmentIntent): Promise<{ snapshot: EnrollmentSnapshot; operation: EnrollmentOperation }> {
  const before = await readEnrollment(request, intent.userId)
  const prior = confirmed(before, intent)
  if (prior) return { snapshot: before, operation: prior }
  await request(`/api/admin/web/enrollment/${intent.kind === 'merchant' ? 'merchants' : 'couriers'}`, false, 'POST', intent.body)
  const after = await readEnrollment(request, intent.userId), operation = confirmed(after, intent)
  if (!operation) throw new AdminDisplayError('The enrollment acknowledgement is not confirmed by server history. Refresh or review the exact saved retry.', 'L’historique ne confirme pas l’inscription. Actualisez le dossier ou vérifiez l’action enregistrée.')
  return { snapshot: after, operation }
}

function referenceFields(row: Record<string, unknown>, fields: Record<string, PublicReferenceKind>): Record<string, string> { return Object.fromEntries(Object.entries(fields).flatMap(([field, kind]) => typeof row[field] === "string" && isValidReference(row[field], kind) ? [[field, row[field] as string]] : [])); }
