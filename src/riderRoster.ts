import type { AdminControlRequest } from './adminControls.ts'

export const dispatchStatuses = ['AVAILABLE', 'ASSIGNED', 'INCIDENT', 'PAUSED', 'UNAVAILABLE'] as const
export type DispatchStatus = typeof dispatchStatuses[number]
export type RiderRosterPane = 'details' | 'availability' | 'deliveries' | 'pay'

export type RiderRosterMission = {
  id: string
  publicReference?: string | null
  orderId: string
  orderReference?: string | null
  status: string
  deliveryMode: string
  destinationType: string
  updatedAt: string
}

export type RiderRosterRow = Record<string, unknown> & {
  id: string
  userId?: string | null
  publicReference?: string | null
  displayName?: string | null
  status: string
  workforceType?: string | null
  vehicleType?: string | null
  dispatchStatus: DispatchStatus
  unavailableReason?: string | null
  paused: boolean
  pausedUntil?: string | null
  missions: RiderRosterMission[]
  completedMissionCount: number
}

export type RiderDeviceRegistration = {
  platform: 'ANDROID' | 'IOS' | 'WEB'
  appVersion?: string | null
  lastRegisteredAt?: string | null
}

type RiderPickupZone = { id: string; name: string; enabled: boolean }

export type RiderMonitor = {
  pickupZones: RiderPickupZone[]
  deviceRegistration?: RiderDeviceRegistration | null
}

export type RiderRosterFilters = {
  search: string
  dispatchStatus: DispatchStatus | ''
  vehicle: string
  workforce: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isOptionalText(value: unknown): value is string | null | undefined {
  return value == null || typeof value === 'string'
}

function isMission(mission: unknown): mission is RiderRosterMission {
  return isRecord(mission) &&
    [mission.id, mission.orderId, mission.status, mission.deliveryMode, mission.destinationType, mission.updatedAt].every(isText) &&
    [mission.publicReference, mission.orderReference].every(isOptionalText)
}

function isRider(row: unknown): row is RiderRosterRow {
  return isRecord(row) &&
    isText(row.id) &&
    isText(row.status) &&
    dispatchStatuses.some(status => status === row.dispatchStatus) &&
    typeof row.paused === 'boolean' &&
    [row.userId, row.publicReference, row.displayName, row.workforceType, row.vehicleType, row.unavailableReason, row.pausedUntil].every(isOptionalText) &&
    typeof row.completedMissionCount === 'number' &&
    Number.isSafeInteger(row.completedMissionCount) &&
    row.completedMissionCount >= 0 &&
    Array.isArray(row.missions) &&
    row.missions.every(isMission)
}

export async function readRiderRoster(request: AdminControlRequest): Promise<RiderRosterRow[]> {
  const result = await request<unknown>('/api/admin/web/rider-roster')
  if (!isRecord(result) || !Array.isArray(result.riders) || !result.riders.every(isRider)) {
    throw new Error('Invalid rider roster response.')
  }
  if (new Set(result.riders.map(rider => rider.id)).size !== result.riders.length) {
    throw new Error('Duplicate rider in the roster response.')
  }
  return result.riders
}

function isPickupZone(zone: unknown): zone is RiderPickupZone {
  return isRecord(zone) && isText(zone.id) && isText(zone.name) && typeof zone.enabled === 'boolean'
}

function isDeviceRegistration(device: unknown): device is RiderDeviceRegistration {
  return isRecord(device) &&
    (device.platform === 'ANDROID' || device.platform === 'IOS' || device.platform === 'WEB') &&
    isOptionalText(device.appVersion) &&
    (device.lastRegisteredAt == null ||
      (isText(device.lastRegisteredAt) && Number.isFinite(Date.parse(device.lastRegisteredAt))))
}

export async function readRiderMonitor(request: AdminControlRequest, courierId: string): Promise<RiderMonitor> {
  const result = await request<unknown>(`/api/admin/web/rider-roster/${encodeURIComponent(courierId)}/monitor`)
  if (!isRecord(result) || !Array.isArray(result.pickupZones) || !result.pickupZones.every(isPickupZone) ||
      new Set(result.pickupZones.map(zone => zone.id)).size !== result.pickupZones.length ||
      (result.deviceRegistration != null && !isDeviceRegistration(result.deviceRegistration))) {
    throw new Error('Invalid rider monitor response.')
  }
  return { pickupZones: result.pickupZones, deviceRegistration: result.deviceRegistration }
}

function searchKey(value?: string | null) {
  return value?.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') ?? ''
}

function referenceKey(value: string) {
  return value.replace(/[\s-]/g, '')
}

export function riderFilterValue(value?: string | null) {
  return value?.trim().toUpperCase() || 'NOT_SET'
}

export function filterRiderRoster(riders: readonly RiderRosterRow[], filters: RiderRosterFilters, vehicleLabel?: (rider: RiderRosterRow) => string) {
  const query = searchKey(filters.search)
  const compact = referenceKey(query)
  return riders.filter(rider => {
    if (filters.dispatchStatus && rider.dispatchStatus !== filters.dispatchStatus) return false
    if (filters.vehicle && riderFilterValue(rider.vehicleType) !== filters.vehicle) return false
    if (filters.workforce && riderFilterValue(rider.workforceType) !== filters.workforce) return false
    if (!query) return true

    if ([rider.displayName, rider.vehicleType, vehicleLabel?.(rider)].some(value => searchKey(value).includes(query))) return true
    return Boolean(compact) && [
      rider.publicReference,
      ...rider.missions.flatMap(mission => [mission.publicReference, mission.orderReference]),
    ].some(value => referenceKey(searchKey(value)).includes(compact))
  })
}
