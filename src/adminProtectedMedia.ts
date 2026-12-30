import { readAdminRequestError } from './adminErrors.ts'

export async function readProtectedAdminFile(
  response: Response,
  file: { contentType: string; byteSize: number },
  invalidFormat: () => Error,
  invalidSize: () => Error,
): Promise<Blob> {
  if (!response.ok) throw await readAdminRequestError(response)
  const contentType = response.headers.get('Content-Type')?.split(';')[0]?.trim()
  if (response.redirected || contentType !== file.contentType) throw invalidFormat()
  const reportedLength = response.headers.get('Content-Length')
  if (reportedLength != null && Number(reportedLength) !== file.byteSize) throw invalidSize()
  const reader = response.body?.getReader()
  if (!reader) throw invalidSize()
  const bytes = new Uint8Array(file.byteSize)
  let received = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (received + value.byteLength > bytes.byteLength) {
        await reader.cancel()
        throw invalidSize()
      }
      bytes.set(value, received)
      received += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  if (received !== bytes.byteLength) throw invalidSize()
  return new Blob([bytes], { type: contentType })
}
