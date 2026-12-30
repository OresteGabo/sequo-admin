import type { AdminControlRequest } from './adminControls'
import { dispatchStatuses, type DispatchStatus } from './riderRoster.ts'

export type FleetPoint = { latitude: number; longitude: number }
export type FleetIncident = FleetPoint & { reportedAt: string }
export type FleetRider = {
  id: string
  publicReference?: string | null
  displayName?: string | null
  status: string
  dispatchStatus: DispatchStatus
  vehicleType?: string | null
}
export type FleetMission = {
  id: string
  orderId: string
  publicReference?: string | null
  orderReference?: string | null
  courierId?: string | null
  status: string
  deliveryMode: string
  destinationType: string
  pickupZoneId?: string | null
  relayPointId?: string | null
  pickup?: FleetPoint | null
  dropoff?: FleetPoint | null
  incident?: FleetIncident | null
  updatedAt: string
}
export type FleetHub = {
  id: string
  publicReference?: string | null
  name: string
  city?: string | null
  neighborhood?: string | null
  zoneId?: string | null
  latitude?: number | null
  longitude?: number | null
}
type FleetZone = { id: string; name: string }
export type LiveFleet = {
  updatedAt: string
  riders: FleetRider[]
  missions: FleetMission[]
  hubs: FleetHub[]
  zones: FleetZone[]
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

export function isFleetPoint(value: unknown): value is FleetPoint {
  return record(value) && typeof value.latitude === 'number' && Math.abs(value.latitude) <= 90 &&
    typeof value.longitude === 'number' && Math.abs(value.longitude) <= 180
}

function isRider(value: unknown): value is FleetRider {
  return record(value) && text(value.id) && text(value.status) &&
    dispatchStatuses.some(status => value.dispatchStatus === status) &&
    [value.publicReference, value.displayName, value.vehicleType].every(optionalText)
}

function isMission(value: unknown): value is FleetMission {
  return record(value) && [value.id, value.orderId, value.status, value.deliveryMode, value.destinationType].every(text) &&
    [value.publicReference, value.orderReference, value.courierId, value.pickupZoneId, value.relayPointId].every(optionalText) &&
    [value.pickup, value.dropoff].every(point => point == null || isFleetPoint(point)) &&
    (value.incident == null || (record(value.incident) && date(value.incident.reportedAt) && isFleetPoint(value.incident))) &&
    date(value.updatedAt)
}

function isHub(value: unknown): value is FleetHub {
  return record(value) && text(value.id) && text(value.name) &&
    [value.publicReference, value.city, value.neighborhood, value.zoneId].every(optionalText) &&
    ((value.latitude == null && value.longitude == null) || isFleetPoint(value))
}

function isZone(value: unknown): value is FleetZone {
  return record(value) && text(value.id) && text(value.name)
}

function hasUniqueRows<T extends { id: string }>(result: unknown, isRow: (value: unknown) => value is T): result is T[] {
  return Array.isArray(result) && result.every(isRow) && new Set(result.map(row => row.id)).size === result.length
}

export async function readLiveFleet(request: AdminControlRequest): Promise<LiveFleet> {
  const result = await request<unknown>('/api/admin/web/live-fleet')
  if (!record(result) || !date(result.updatedAt) || !hasUniqueRows(result.riders, isRider) ||
    !hasUniqueRows(result.missions, isMission) || !hasUniqueRows(result.hubs, isHub) || !hasUniqueRows(result.zones, isZone)) {
    throw new Error('Invalid live fleet response.')
  }
  return { updatedAt: result.updatedAt, riders: result.riders, missions: result.missions, hubs: result.hubs, zones: result.zones }
}

export function pendingDispatch(mission: FleetMission): boolean {
  return !mission.courierId && (mission.status === 'CREATED' || mission.status === 'OFFERED_TO_COURIER')
}

function searchKey(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export function matchFleetSearch(query: string, values: readonly (string | null | undefined)[]): boolean {
  const term = searchKey(query)
  if (!term) return true
  const compact = term.replace(/[\s-]/g, '')
  return values.some(value => {
    if (!value) return false
    const key = searchKey(value)
    return key.includes(term) || Boolean(compact && key.replace(/[\s-]/g, '').includes(compact))
  })
}
