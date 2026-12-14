export type CooperativeMerchant = {
  id: string
  name: string
  status: string
  publicReference?: string
}
export type CooperativeRole = 'OWNER' | 'MEMBER'

export type CooperativeRecord = Record<string, unknown> & {
  id: string
  code: string
  name: string
  status: string
  members: { merchantId: string; role: CooperativeRole }[]
}

export function asCooperative(value: unknown): CooperativeRecord | undefined {
  if (!value || typeof value !== 'object') return
  const row = value as Partial<CooperativeRecord>
  if (!row.id || typeof row.id !== 'string' || typeof row.code !== 'string' ||
      typeof row.name !== 'string' || typeof row.status !== 'string' ||
      !Array.isArray(row.members) || !row.members.every(member => member &&
        typeof member.merchantId === 'string' && ['OWNER', 'MEMBER'].includes(member.role))) return
  return row as CooperativeRecord
}

export function cooperativeCities(...sources: unknown[]): string[] {
  const cities = new Map<string, string>([['lome', 'Lomé']])
  for (const source of sources) {
    if (!Array.isArray(source)) continue
    for (const record of source) {
      if (!record || typeof record.city !== 'string') continue
      const city = record.city.trim()
      if (!city || city.length > 120) continue
      const key = city.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      if (!cities.has(key)) cities.set(key, city)
    }
  }
  return [...cities.values()].sort((first, second) => first.localeCompare(second, 'fr'))
}
