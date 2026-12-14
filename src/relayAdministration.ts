import { AdminDisplayError } from './adminErrors.ts'
export type RelayAction = 'CREATE_SITE' | 'UPDATE_SITE' | 'CREATE_SLOT' | 'SET_SLOT_AVAILABILITY' | 'SET_GRID_AVAILABILITY' | 'SEQUO_DEPOSIT'
export type RelayOperation = { id: string; relayPointId: string; action: RelayAction; actorUserId: string; reason: string; idempotencyKey: string; before: Record<string, string | null> | null; after: Record<string, string | null>; createdAt: string }
export type RelayLockerCounts = { available: number; occupied: number; broken: number; paused: number }
export type RelaySite = { id: string; name: string; status: string; operatorUserId: string | null; latitude: number | null; longitude: number | null; city: string | null; neighborhood: string | null; landmark: string | null; updatedAt: string; lockerCounts?: RelayLockerCounts | null }
export const maintenanceReasons = ['BROKEN_DOOR', 'JAMMED_LOCK', 'DIRTY', 'WRONG_CONTENTS', 'OTHER'] as const
export type RelayMaintenanceReason = typeof maintenanceReasons[number]
export const maintenanceOptions: Record<RelayMaintenanceReason, readonly [string, string]> = {
  BROKEN_DOOR: ['Damaged door', 'Porte endommagée'],
  JAMMED_LOCK: ['Jammed lock', 'Serrure bloquée'],
  DIRTY: ['Cleaning needed', 'Nettoyage nécessaire'],
  WRONG_CONTENTS: ['Unrecorded contents', 'Contenu non enregistré'],
  OTHER: ['Other issue', 'Autre problème'],
}
export type RelaySlot = {
  id: string
  lockerCode: string
  relayPointId: string
  relayLockerGridId?: string
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE'
  availabilityReason?: string | null
  expectedAvailableAt?: string | null
  hasRecordedCustody?: boolean
  acceptsDeposits?: boolean
  parcelReference?: string | null
  updatedAt: string
}
export type RelayGrid = { id: string; relayPointId: string; gridCode: string; label: string; active: boolean; updatedAt: string }
export type RelaySetup = { site: RelaySite; slots: RelaySlot[]; grids?: RelayGrid[]; history: RelayOperation[] }
export type RelayMutation = { record: RelaySetup; operation: RelayOperation; parcelId?: string | null }
export type RelayIntent = { actorId: string; action: RelayAction; path: string; method: 'POST' | 'PATCH' | 'PUT'; body: Record<string, unknown>; siteId: string | null; operationId?: string }
export function relayIntent(action: RelayAction, actorId: string, siteId: string | null, body: Record<string, unknown>, targetId?: string): RelayIntent {
  if (!actorId || typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 1000) throw new AdminDisplayError('Enter a reason of up to 1,000 characters.', 'Indiquez un motif de 1 000 caractères maximum.')
  const root = '/api/admin/web/relay-sites'
  if (action !== 'CREATE_SITE' && !siteId) throw new AdminDisplayError('Refresh the list and select a relay point.', 'Actualisez la liste et sélectionnez un point relais.')
  const changesAvailability = action === 'SET_SLOT_AVAILABILITY' || action === 'SET_GRID_AVAILABILITY'
  if (changesAvailability && !targetId) throw new AdminDisplayError('Select a locker or grid.', 'Sélectionnez un casier ou un ensemble de casiers.')
  const target = encodeURIComponent(targetId ?? '')
  const paths: Record<RelayAction, string> = {
    CREATE_SITE: '', UPDATE_SITE: '/details', CREATE_SLOT: '/slots', SEQUO_DEPOSIT: '/deposits',
    SET_SLOT_AVAILABILITY: `/slots/${target}/availability`, SET_GRID_AVAILABILITY: `/grids/${target}/availability`,
  }
  const path = action === 'CREATE_SITE' ? root : `${root}/${encodeURIComponent(siteId!)}${paths[action]}`
  return { actorId, action, path, method: action === 'UPDATE_SITE' ? 'PATCH' : changesAvailability ? 'PUT' : 'POST', siteId,
    body: Object.freeze({ ...body, idempotencyKey: crypto.randomUUID() }) }
}
export function validRelayIntent(value: unknown, actorId: string): value is RelayIntent {
  const v = value as RelayIntent | null
  if (!v || v.actorId !== actorId || !v.body || typeof v.body.idempotencyKey !== 'string' || typeof v.body.reason !== 'string') return false
  const paths: Record<RelayAction, [string, RegExp]> = {
    CREATE_SITE: ['POST', /^\/api\/admin\/web\/relay-sites$/], UPDATE_SITE: ['PATCH', /^\/api\/admin\/web\/relay-sites\/[^/]+\/details$/],
    CREATE_SLOT: ['POST', /^\/api\/admin\/web\/relay-sites\/[^/]+\/slots$/], SET_SLOT_AVAILABILITY: ['PUT', /^\/api\/admin\/web\/relay-sites\/[^/]+\/slots\/[^/]+\/availability$/],
    SET_GRID_AVAILABILITY: ['PUT', /^\/api\/admin\/web\/relay-sites\/[^/]+\/grids\/[^/]+\/availability$/],
    SEQUO_DEPOSIT: ['POST', /^\/api\/admin\/web\/relay-sites\/[^/]+\/deposits$/],
  }
  return Boolean(paths[v.action] && paths[v.action][0] === v.method && paths[v.action][1].test(v.path))
}
export function relayAcknowledged(result: RelayMutation, intent: RelayIntent): boolean {
  const op = result.operation
  return Boolean(op?.id && op.actorUserId === intent.actorId && op.action === intent.action && op.idempotencyKey === intent.body.idempotencyKey &&
    (!intent.siteId || op.relayPointId === intent.siteId) && result.record?.site?.id === op.relayPointId)
}
export function relayConfirmed(record: RelaySetup, intent: RelayIntent): boolean {
  return (record.history ?? []).some(op => op.id === intent.operationId && op.actorUserId === intent.actorId && op.action === intent.action && op.idempotencyKey === intent.body.idempotencyKey && op.relayPointId === record.site.id)
}
export type RelayMission = { id: string; orderId: string; relayPointId: string | null; status: string; destinationType: string; pickupAt: string | null; updatedAt: string; courierId: string | null }
const text = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
const date = (v: unknown): v is string => text(v) && Number.isFinite(Date.parse(v))
const optionalText = (v: unknown) => v === null || typeof v === 'string'
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
const stringMap = (v: unknown) => object(v) && Object.values(v).every(optionalText)
export const relayLockerCountKeys = ['available', 'occupied', 'broken', 'paused'] as const
function lockerCounts(value: unknown): value is RelayLockerCounts {
  return object(value) && relayLockerCountKeys.every(key => {
    const count = value[key]
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
  })
}
function site(value: unknown): value is RelaySite {
  if (!object(value)) return false
  return text(value.id) && text(value.name) && text(value.status) && date(value.updatedAt) &&
    optionalText(value.operatorUserId) && optionalText(value.city) && optionalText(value.neighborhood) && optionalText(value.landmark) &&
    (value.lockerCounts == null || lockerCounts(value.lockerCounts)) &&
    (value.latitude === null || typeof value.latitude === 'number' && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90) &&
    (value.longitude === null || typeof value.longitude === 'number' && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180)
}
function slot(value: unknown, siteId: string, hasGridState: boolean): value is RelaySlot {
  if (!object(value)) return false
  return text(value.id) && text(value.lockerCode) && value.relayPointId === siteId && date(value.updatedAt) &&
    ['AVAILABLE', 'OCCUPIED', 'MAINTENANCE'].includes(String(value.status)) &&
    (value.availabilityReason === undefined || optionalText(value.availabilityReason)) &&
    (value.parcelReference === undefined || optionalText(value.parcelReference)) &&
    (value.expectedAvailableAt == null || date(value.expectedAvailableAt)) &&
    (!hasGridState || (text(value.relayLockerGridId) &&
      typeof value.hasRecordedCustody === 'boolean' && typeof value.acceptsDeposits === 'boolean'))
}
function grid(value: unknown, siteId: string): value is RelayGrid {
  return object(value) && text(value.id) && value.relayPointId === siteId && text(value.gridCode) &&
    text(value.label) && typeof value.active === 'boolean' && date(value.updatedAt)
}
export function parseRelaySites(value: unknown): RelaySite[] {
  if (!Array.isArray(value) || !value.every(site)) throw new AdminDisplayError('The relay point list is incomplete. Refresh to try again.', 'La liste des points relais est incomplète. Actualisez pour réessayer.')
  return value
}
export function parseRelaySetup(value: unknown, id: string): RelaySetup {
  const gridIds = object(value) && Array.isArray(value.grids)
    ? new Set(value.grids.filter(item => grid(item, id)).map(item => item.id))
    : undefined
  if (!object(value) || !site(value.site) || value.site.id !== id || !Array.isArray(value.slots) || !Array.isArray(value.history) ||
    (value.grids !== undefined && (!Array.isArray(value.grids) || gridIds?.size !== value.grids.length)) ||
    !value.slots.every(v => slot(v, id, gridIds !== undefined)) ||
    !value.history.every(v => object(v) && text(v.id) && v.relayPointId === id && text(v.actorUserId) && text(v.idempotencyKey) && text(v.reason) && date(v.createdAt) &&
      ['CREATE_SITE', 'UPDATE_SITE', 'CREATE_SLOT', 'SET_SLOT_AVAILABILITY', 'SET_GRID_AVAILABILITY', 'SEQUO_DEPOSIT'].includes(String(v.action)) && (v.before === null || stringMap(v.before)) && stringMap(v.after))) {
    throw new AdminDisplayError('Check this relay point and refresh its details.', 'Vérifiez le point relais et actualisez ses informations.')
  }
  return value as unknown as RelaySetup
}

export function lockerHasParcel(slot: RelaySlot) {
  return slot.status === 'OCCUPIED' || slot.hasRecordedCustody === true
}

export function lockerAcceptsDeposit(slot: RelaySlot, grid?: RelayGrid) {
  return slot.status === 'AVAILABLE' && !lockerHasParcel(slot) && slot.acceptsDeposits !== false && grid?.active !== false
}

export function lockerState(slot: RelaySlot, grid?: RelayGrid) {
  if (slot.status === 'MAINTENANCE') {
    return slot.availabilityReason === 'BROKEN_DOOR' || slot.availabilityReason === 'JAMMED_LOCK' ? 'BROKEN' : 'MAINTENANCE'
  }
  if (lockerHasParcel(slot)) return 'OCCUPIED'
  if (grid?.active === false) return 'GRID_INACTIVE'
  return lockerAcceptsDeposit(slot, grid) ? 'AVAILABLE' : 'UNAVAILABLE'
}

export function canChangeLockerAvailability(slot: RelaySlot) {
  return slot.status !== 'OCCUPIED' || slot.hasRecordedCustody === true
}

export function lockerGridLabels(grid: RelayGrid): readonly [string, string] {
  if (grid.gridCode === 'LOGICAL' && ['Logical storage slots', 'LOGICAL'].includes(grid.label)) {
    return ['Storage lockers', 'Casiers de stockage']
  }
  const migratedGrid = /^MIGRATED-([0-9]+)$/.exec(grid.gridCode)
  if (migratedGrid && grid.label === 'Locker grid') {
    return [`Locker grid ${migratedGrid[1]}`, `Ensemble de casiers ${migratedGrid[1]}`]
  }
  return [grid.label, grid.label]
}

/** Place familiar five-by-five labels where operators expect to find them. */
export function lockerDoorPositions(slots: RelaySlot[]) {
  const positions = new Map<string, { gridRow: string; gridColumn: string }>()
  const usedPositions = new Set<string>()
  for (const slot of slots) {
    const label = /^([A-E])0?([1-5])$/i.exec(slot.lockerCode.toUpperCase())
    if (!label || usedPositions.has(label[1]! + label[2]!)) return undefined
    usedPositions.add(label[1]! + label[2]!)
    positions.set(slot.id, { gridRow: String('ABCDE'.indexOf(label[1]!) + 1), gridColumn: label[2]! })
  }
  return positions
}

export function parseRelayMission(value: unknown, id: string): RelayMission {
  if (!object(value) || value.id !== id || !text(value.orderId) || !text(value.status) || !text(value.destinationType) || !date(value.updatedAt) ||
    !optionalText(value.courierId) || !optionalText(value.relayPointId) || !(value.pickupAt === null || date(value.pickupAt))) {
    throw new AdminDisplayError('Check the delivery reference and reload before recording receipt.', 'Vérifiez la référence de livraison et actualisez avant d’enregistrer la réception.')
  }
  return value as unknown as RelayMission
}
