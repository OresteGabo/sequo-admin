import { readAdminControl, type AdminControlRequest } from './adminControls.ts'
import { deliveryIncidentPhotoEvidence } from './deliveryIncidentEvidence.ts'
import { deliveryIncidentLocation } from './deliveryIncidentLocation.ts'
import { isFleetPoint, type FleetPoint } from './liveFleet.ts'

type Labels = readonly [english: string, french: string]

export const roadsideReasons: Readonly<Record<string, Labels>> = {
  FLAT_TIRE: ['Flat tire', 'Pneu crevé'],
  COLLISION: ['Collision reported', 'Collision signalée'],
  MECHANICAL_BREAKDOWN: ['Vehicle breakdown', 'Panne du véhicule'],
  POLICE_STOP: ['Police stop', 'Contrôle de police'],
  ROAD_BLOCKED_WEATHER: ['Road blocked or unsafe weather', 'Route bloquée ou météo dangereuse'],
  PACKAGE_LOST: ['Parcel reported lost', 'Colis signalé perdu'],
}

export const incidentReasons: Readonly<Record<string, Labels>> = {
  ...roadsideReasons,
  PACKAGE_MISSING: ['Package missing or incomplete', 'Colis manquant ou incomplet'],
  PACKAGE_DAMAGED: ['Package damaged', 'Colis endommagé'],
  PICKUP_UNAVAILABLE: ['Pickup unavailable', 'Collecte indisponible'],
  RECIPIENT_UNREACHABLE: ['Recipient unreachable', 'Destinataire injoignable'],
  ADDRESS_UNCLEAR: ['Delivery address unclear', 'Adresse de livraison imprécise'],
  RELAY_UNAVAILABLE: ['Relay or slot unavailable', 'Point relais ou casier indisponible'],
  SEQUO_UNAVAILABLE: ['SEQUO receiving point unavailable', 'Point de réception SEQUO indisponible'],
  OTHER: ['Other field problem', 'Autre problème sur le terrain'],
}

export type IncidentResolution = {
  action: string
  reason: string
  resolvedAt: string
  replacementCourierId?: string | null
  replacementCourierReference?: string | null
}

type IncidentResolutionLog = IncidentResolution & {
  id: string
  missionId: string
  actorUserId?: string | null
  actorReference?: string | null
}

export type IncidentQueueRow = {
  id: string
  missionId: string
  publicReference?: string | null
  missionReference?: string | null
  orderId: string
  orderReference?: string | null
  courierId?: string | null
  courierReference?: string | null
  riderName?: string | null
  status: 'OPEN' | 'RESOLVED'
  missionStatus: string
  reasonCode?: string | null
  pickupZoneId?: string | null
  reportedAt?: string | null
  hasLocation: boolean
  photoAttached: boolean
  requestParcelTransfer: boolean
  resolution?: IncidentResolution | null
}

type IncidentZone = { id: string; name: string }

export type IncidentQueue = {
  updatedAt: string
  resolvedToday: number
  historyStartsAt: string
  incidents: IncidentQueueRow[]
  zones: IncidentZone[]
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

function date(value: unknown): value is string {
  return text(value) && Number.isFinite(Date.parse(value))
}

function isResolution(value: unknown): value is IncidentResolution {
  return record(value) && text(value.action) && typeof value.reason === 'string' && date(value.resolvedAt) &&
    [value.replacementCourierId, value.replacementCourierReference].every(optionalText)
}

function isResolutionLog(value: unknown): value is IncidentResolutionLog {
  return record(value) && text(value.id) && text(value.missionId) &&
    [value.actorUserId, value.actorReference].every(optionalText) && isResolution(value)
}

function isIncident(value: unknown): value is IncidentQueueRow {
  return record(value) && [value.id, value.missionId, value.orderId, value.missionStatus].every(text) &&
    [value.publicReference, value.missionReference, value.orderReference, value.courierId, value.courierReference,
      value.riderName, value.reasonCode, value.pickupZoneId].every(optionalText) &&
    (value.reportedAt == null || date(value.reportedAt)) &&
    [value.hasLocation, value.photoAttached, value.requestParcelTransfer].every(field => typeof field === 'boolean') &&
    ((value.status === 'OPEN' && value.resolution == null) || (value.status === 'RESOLVED' && isResolution(value.resolution)))
}

function isZone(value: unknown): value is IncidentZone {
  return record(value) && text(value.id) && text(value.name)
}

function uniqueRows<T extends { id: string }>(result: unknown, isRow: (value: unknown) => value is T): result is T[] {
  return Array.isArray(result) && result.every(isRow) && new Set(result.map(row => row.id)).size === result.length
}

export async function readIncidentQueue(request: AdminControlRequest): Promise<IncidentQueue> {
  const result = await request<unknown>('/api/admin/web/incident-queue')
  if (!record(result) || !date(result.updatedAt) || !date(result.historyStartsAt) || typeof result.resolvedToday !== 'number' ||
      !Number.isSafeInteger(result.resolvedToday) || result.resolvedToday < 0 ||
      !uniqueRows(result.incidents, isIncident) || !uniqueRows(result.zones, isZone)) {
    throw new Error('Invalid incident queue response.')
  }
  return { updatedAt: result.updatedAt, historyStartsAt: result.historyStartsAt, resolvedToday: result.resolvedToday, incidents: result.incidents, zones: result.zones }
}

export async function readIncidentEvidence(request: AdminControlRequest, incident: IncidentQueueRow) {
  const { rows } = await readAdminControl('delivery-mission-detail', { missionId: incident.missionId }, request)
  const report = rows[0]?.incident
  if (!record(report) || (incident.reportedAt && (!date(report.reportedAt) ||
      Date.parse(report.reportedAt) !== Date.parse(incident.reportedAt)))) return undefined
  const coordinates = deliveryIncidentLocation(report.location)
  const location: (FleetPoint & NonNullable<ReturnType<typeof deliveryIncidentLocation>>) | undefined =
    coordinates && isFleetPoint(report.location) ? { ...coordinates, ...report.location } : undefined
  return {
    note: typeof report.note === 'string' ? report.note.trim() : '',
    holder: typeof report.holder === 'string' ? report.holder : '',
    canResolveBeforePickup: report.canResolveBeforePickup === true,
    location,
    photo: deliveryIncidentPhotoEvidence(report.photoEvidence),
  }
}

export async function readIncidentResolutionLog(request: AdminControlRequest, missionId: string): Promise<IncidentResolutionLog[]> {
  const { rows } = await readAdminControl('delivery-resolutions', { missionId }, request)
  if (!uniqueRows(rows, isResolutionLog) || rows.some(row => row.missionId !== missionId)) {
    throw new Error('Invalid incident resolution history.')
  }
  return [...rows].sort((a, b) => Date.parse(b.resolvedAt) - Date.parse(a.resolvedAt))
}
