export type JourneyPlace = { name: string | null; area: string | null }
export type JourneyEvent = { kind: string; at: string; place: JourneyPlace | null }

export function textValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function locality(...values: unknown[]): string | null {
  return [...new Set(values.map(textValue).filter(Boolean))].join(', ') || null
}

function place(name: unknown, area: unknown): JourneyPlace | null {
  const cleanName = textValue(name)
  const cleanArea = textValue(area)
  return cleanName || cleanArea ? { name: cleanName, area: cleanArea === cleanName ? null : cleanArea } : null
}

export function placeText(value: JourneyPlace | null): string {
  return [value?.name, value?.area].filter(Boolean).join(' · ')
}

function journeyPlace(value: unknown): JourneyPlace | null {
  const source = objectValue(value)
  return place(source.name, source.area)
}

function recordedDate(value: unknown): string | null {
  const date = textValue(value)
  if (!date || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(date)) return null
  return Number.isFinite(Date.parse(date)) ? date : null
}

function event(kind: unknown, value: unknown, location: JourneyPlace | null): JourneyEvent[] {
  const name = textValue(kind)
  const at = recordedDate(value)
  return name && at ? [{ kind: name, at, place: location }] : []
}

/** Legacy payloads provide exact milestone dates, even when they predate the journey projection. */
function legacyEvents(record: Record<string, unknown>, pickup: JourneyPlace | null, destination: JourneyPlace | null) {
  const finalKind = record.status === 'RELEASED_BY_RELAY' ? 'COLLECTED_AT_RELAY'
    : record.status === 'HANDED_TO_SEQUO' ? 'RECEIVED_BY_SEQUO'
    : record.status === 'DELIVERED_TO_CUSTOMER' ? 'DELIVERED'
    : null
  return [
    ...event('CREATED', record.createdAt, null),
    ...event('ASSIGNED', record.assignedAt, null),
    ...event('ACCEPTED', record.acceptedAt, null),
    ...event('PICKED_UP', record.pickupAt, pickup),
    ...event('RECEIVED_AT_RELAY', record.relayDepositedAt, record.destinationType === 'RELAY_POINT' ? destination : null),
    ...event(finalKind, record.deliveredAt, destination),
  ]
}

export function deliveryJourney(record: Record<string, unknown>) {
  const journey = objectValue(record.journey)
  const relay = objectValue(record.relayDestination)
  const home = objectValue(record.homeDestination)
  const pickupSite = objectValue(record.pickupSite)
  const pickup = journeyPlace(journey.pickup) ?? place(record.pickupName, textValue(record.pickupArea) ?? locality(pickupSite.neighborhood, pickupSite.city))
  const destination = journeyPlace(journey.destination) ?? (
    record.destinationType === 'RELAY_POINT'
      ? place(relay.name, locality(relay.neighborhood, relay.city))
      : record.destinationType === 'CUSTOMER_ADDRESS'
        ? place(null, locality(home.area, home.city) ?? textValue(record.dropoffArea))
        : place(record.dropoffName, record.dropoffArea)
  )
  const events = Array.isArray(journey.events) ? journey.events.flatMap(value => {
    const source = objectValue(value)
    return event(source.kind, source.at, journeyPlace(source.place))
  }) : legacyEvents(record, pickup, destination)
  return { pickup, destination, events: events.sort((left, right) => Date.parse(left.at) - Date.parse(right.at)) }
}

export function latestEvent(events: readonly JourneyEvent[], ...kinds: string[]): JourneyEvent | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]
    if (event && kinds.includes(event.kind)) return event
  }
}

export function recordedTransitMinutes(events: readonly JourneyEvent[]): number | null {
  const pickup = latestEvent(events, 'PICKED_UP')
  const handoff = latestEvent(events, 'COLLECTED_AT_RELAY', 'DELIVERED', 'RECEIVED_BY_SEQUO')
  if (!pickup || !handoff) return null
  const difference = Date.parse(handoff.at) - Date.parse(pickup.at)
  return difference >= 0 ? Math.floor(difference / 60_000) : null
}

export function quotedDeliveryMinutes(record: Record<string, unknown>): { min: number; max: number } | null {
  const offer = objectValue(record.deliveryOption)
  const min = offer.etaMinMinutes
  const max = offer.etaMaxMinutes
  return typeof min === 'number' && typeof max === 'number' && Number.isSafeInteger(min) &&
    Number.isSafeInteger(max) && min > 0 && max >= min ? { min, max } : null
}
