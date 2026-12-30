export function deliveryIncidentLocation(value: unknown): { coordinates: string; accuracyMeters?: number } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { latitude, longitude, accuracyMeters } = value as Record<string, unknown>
  if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  const accuracy = typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters > 0
    ? Math.ceil(accuracyMeters)
    : undefined
  return { coordinates: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, accuracyMeters: accuracy }
}
