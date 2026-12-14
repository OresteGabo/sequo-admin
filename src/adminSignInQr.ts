const quietZone = 4
const minSize = 21 + quietZone * 2
const maxSize = 177 + quietZone * 2
const rowPattern = /^[01]+$/

export function readAdminSignInQr(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return
  const size = value.length
  if (size < minSize || size > maxSize || (size - minSize) % 4 !== 0) return

  let containsInk = false
  for (let index = 0; index < size; index++) {
    const row: unknown = value[index]
    if (typeof row !== 'string' || row.length !== size || !rowPattern.test(row)) return
    if (index < quietZone || index >= size - quietZone) {
      if (row.includes('1')) return
    } else {
      if (row.slice(0, quietZone).includes('1') || row.slice(-quietZone).includes('1')) return
      containsInk ||= row.includes('1')
    }
  }

  return containsInk ? value.slice() : undefined
}
