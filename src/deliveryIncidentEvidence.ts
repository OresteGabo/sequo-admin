import { AdminDisplayError } from './adminErrors.ts'
import { readProtectedAdminFile } from './adminProtectedMedia.ts'

export type DeliveryIncidentPhotoEvidence = { id: string; contentType: 'image/jpeg'; byteSize: number }

const photoByteLimit = 1024 * 1024
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

export function deliveryIncidentPhotoEvidence(value: unknown): DeliveryIncidentPhotoEvidence | undefined {
  if (!value || typeof value !== 'object') return
  const { id, contentType, byteSize } = value as Record<string, unknown>
  if (typeof id !== 'string' || !identifier.test(id) || contentType !== 'image/jpeg' ||
      typeof byteSize !== 'number' || !Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > photoByteLimit) return
  return { id, contentType, byteSize }
}

export function deliveryIncidentPhotoUrl(missionId: string, photoId: string): string {
  if (!identifier.test(missionId) || !identifier.test(photoId)) {
    throw new AdminDisplayError('The incident photo could not be identified.', 'Impossible d’identifier la photo de l’incident.')
  }
  return `/api/delivery/missions/${encodeURIComponent(missionId)}/incident-photo/${encodeURIComponent(photoId)}`
}

export async function readDeliveryIncidentPhoto(response: Response, photo: DeliveryIncidentPhotoEvidence): Promise<Blob> {
  const formatError = () => new AdminDisplayError('The incident photo format could not be verified.', 'Impossible de vérifier le format de la photo de l’incident.')
  if (!deliveryIncidentPhotoEvidence(photo)) throw formatError()
  const result = await readProtectedAdminFile(response, photo, formatError,
    () => new AdminDisplayError('The incident photo size could not be verified.', 'Impossible de vérifier la taille de la photo de l’incident.'))
  const header = new Uint8Array(await result.slice(0, 3).arrayBuffer())
  if (header[0] !== 0xff || header[1] !== 0xd8 || header[2] !== 0xff) throw formatError()
  return result
}
