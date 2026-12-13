import { AdminDisplayError } from './adminErrors.ts'
import type { AdminControlRequest } from './adminControls'

export type CatalogOption = { id: string; name: string; priceDeltaCfa: number; sortOrder: number; active: boolean }
export type CatalogOptionGroup = { id: string; productId: string; name: string; minChoices: number; maxChoices: number; sortOrder: number; active: boolean; options: CatalogOption[] }
export type CatalogOptionDraft = { clientId: string; id?: string; name: string; priceDeltaCfa: number | string; active: boolean }
export type CatalogOptionGroupDraft = { clientId: string; id?: string; name: string; minChoices: number | string; maxChoices: number | string; active: boolean; options: CatalogOptionDraft[] }
export type CatalogOptionBody = { groups: { id?: string; name: string; minChoices: number; maxChoices: number; sortOrder: number; active: boolean; options: { id?: string; name: string; priceDeltaCfa: number; sortOrder: number; active: boolean }[] }[] }
export type CatalogOptionsIntent = { productId: string; before: CatalogOptionGroup[]; body: CatalogOptionBody; removedGroups: number; removedOptions: number }
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
type FieldLabel = readonly [english: string, french: string]
const integer = (value: unknown, [en, fr]: FieldLabel, max = 2147483647): number => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') throw new AdminDisplayError(`${en} is required.`, `Renseignez le champ « ${fr} ».`)
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 0 || number > max) throw new AdminDisplayError(`${en} must be a whole number between 0 and ${max}.`, `Saisissez un nombre entier de 0 à ${max} pour « ${fr} ».`)
  return number
}
const order = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < -2147483648 || value > 2147483647) throw new AdminDisplayError('The option list could not be verified. Refresh before editing.', 'Impossible de vérifier les options. Actualisez avant de les modifier.')
  return value
}
const name = (value: unknown, [en, fr]: FieldLabel, max: number): string => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new AdminDisplayError(`${en} is required and must be at most ${max} characters.`, `Renseignez le champ « ${fr} » en ${max} caractères maximum.`)
  return value.trim()
}
function productPath(productId: string) {
  if (!identifier.test(productId)) throw new AdminDisplayError('Select a valid product before editing options.', 'Sélectionnez un produit valide avant de modifier ses options.')
  return `/api/catalog/products/${encodeURIComponent(productId)}/customizations`
}
export async function readCatalogOptions(productId: string, request: AdminControlRequest): Promise<CatalogOptionGroup[]> {
  const data = await request<unknown>(`${productPath(productId)}?includeInactive=true`)
  return parseCatalogOptions(productId, data)
}
function parseCatalogOptions(productId: string, data: unknown): CatalogOptionGroup[] {
  productPath(productId)
  if (!Array.isArray(data) || data.length > 20) throw new AdminDisplayError('The full option menu could not be read. Refresh before editing.', 'Impossible de charger toutes les options. Actualisez avant de les modifier.')
  const groupIds = new Set<string>(); const optionIds = new Set<string>()
  return data.map(group => {
    if (!object(group) || typeof group.id !== 'string' || !identifier.test(group.id) || group.productId !== productId || groupIds.has(group.id) || typeof group.active !== 'boolean' || !Array.isArray(group.options) || !group.options.length || group.options.length > 50) throw new AdminDisplayError('The option list is incomplete or belongs to another product. Refresh before editing.', 'La liste est incomplète ou correspond à un autre produit. Actualisez avant de la modifier.')
    groupIds.add(group.id)
    return { id: group.id, productId, name: name(group.name, ['Group name', 'Nom du groupe'], 120), minChoices: integer(group.minChoices, ['Minimum choices', 'Nombre minimal de choix'], 50), maxChoices: integer(group.maxChoices, ['Maximum choices', 'Nombre maximal de choix'], 50), sortOrder: order(group.sortOrder), active: group.active,
      options: group.options.map(option => {
        if (!object(option) || typeof option.id !== 'string' || !identifier.test(option.id) || optionIds.has(option.id) || typeof option.active !== 'boolean') throw new AdminDisplayError('Some saved options could not be verified. Refresh before editing.', 'Impossible de vérifier certaines options. Actualisez avant de les modifier.')
        optionIds.add(option.id)
        return { id: option.id, name: name(option.name, ['Option name', 'Nom de l’option'], 140), priceDeltaCfa: integer(option.priceDeltaCfa, ['Supplement price', 'Prix du supplément']), sortOrder: order(option.sortOrder), active: option.active }
      }),
    }
  })
}
export function catalogOptionDrafts(groups: readonly CatalogOptionGroup[]): CatalogOptionGroupDraft[] {
  return groups.map(group => ({ clientId: group.id, id: group.id, name: group.name, minChoices: group.minChoices, maxChoices: group.maxChoices, active: group.active, options: group.options.map(option => ({ clientId: option.id, id: option.id, name: option.name, priceDeltaCfa: option.priceDeltaCfa, active: option.active })) }))
}
export function prepareCatalogOptions(productId: string, before: readonly CatalogOptionGroup[], drafts: readonly CatalogOptionGroupDraft[]): CatalogOptionsIntent {
  productPath(productId)
  if (before.some(group => group.productId !== productId)) throw new AdminDisplayError('Refresh the selected product before preparing changes.', 'Actualisez le produit sélectionné avant de préparer les modifications.')
  if (drafts.length > 20) throw new AdminDisplayError('A product may have at most 20 option groups.', 'Un produit peut comporter jusqu’à 20 groupes d’options.')
  const retainedGroups = new Set<string>(); const retainedOptions = new Set<string>(); const newGroupNames = new Set<string>()
  const groups = drafts.map((group, groupIndex) => {
    const groupName = name(group.name, [`Group ${groupIndex + 1} name`, `Nom du groupe ${groupIndex + 1}`], 120)
    const old = group.id ? before.find(record => record.id === group.id) : undefined
    if (group.id && (!old || retainedGroups.has(group.id))) throw new AdminDisplayError('The option groups changed. Refresh before editing.', 'Les groupes d’options ont changé. Actualisez avant de les modifier.')
    if (group.id) retainedGroups.add(group.id)
    else if (newGroupNames.has(groupName)) throw new AdminDisplayError('New option group names must be distinct.', 'Donnez un nom différent à chaque nouveau groupe d’options.')
    else newGroupNames.add(groupName)
    if (!group.options.length || group.options.length > 50) throw new AdminDisplayError(`${groupName} needs between 1 and 50 options.`, `Ajoutez de 1 à 50 options au groupe « ${groupName} ».`)
    const minChoices = integer(group.minChoices, [`${groupName}: minimum choices`, `${groupName} · nombre minimal de choix`], 50)
    const maxChoices = integer(group.maxChoices, [`${groupName}: maximum choices`, `${groupName} · nombre maximal de choix`], 50)
    if (minChoices > maxChoices || maxChoices > group.options.length) throw new AdminDisplayError(`${groupName}: minimum must not exceed maximum, and maximum must fit the option count.`, `Pour « ${groupName} », le minimum doit être inférieur ou égal au maximum, dans la limite du nombre d’options.`)
    const newNames = new Set<string>()
    const options = group.options.map((option, optionIndex) => {
      const optionName = name(option.name, [`${groupName}: option name`, `${groupName} · nom de l’option`], 140)
      if (option.id && (!old?.options.some(record => record.id === option.id) || retainedOptions.has(option.id))) throw new AdminDisplayError('Some options changed or moved to another group. Refresh before editing.', 'Des options ont changé ou ont été déplacées. Actualisez avant de les modifier.')
      if (option.id) retainedOptions.add(option.id)
      else if (newNames.has(optionName)) throw new AdminDisplayError(`${groupName}: new option names must be distinct.`, `Donnez un nom différent à chaque nouvelle option de « ${groupName} ».`)
      else newNames.add(optionName)
      if (typeof option.active !== 'boolean') throw new AdminDisplayError('Choose an availability state for each option.', 'Indiquez si chaque option est disponible.')
      return { ...(option.id ? { id: option.id } : {}), name: optionName, priceDeltaCfa: integer(option.priceDeltaCfa, [`${optionName}: supplement price`, `${optionName} · prix du supplément`]), sortOrder: optionIndex, active: option.active }
    })
    if (typeof group.active !== 'boolean') throw new AdminDisplayError('Choose an availability state for each group.', 'Indiquez si chaque groupe est disponible.')
    if (group.active && minChoices > options.filter(option => option.active).length) throw new AdminDisplayError(`${groupName}: make enough options available to satisfy the minimum choices.`, `Pour « ${groupName} », rendez disponibles assez d’options pour atteindre le nombre minimal de choix.`)
    return { ...(group.id ? { id: group.id } : {}), name: groupName, minChoices, maxChoices, sortOrder: groupIndex, active: group.active, options }
  })
  const intent = { productId, before: before.map(group => ({ ...group, options: group.options.map(option => ({ ...option })) })), body: { groups }, removedGroups: before.filter(group => !retainedGroups.has(group.id)).length, removedOptions: before.flatMap(group => group.options).filter(option => !retainedOptions.has(option.id)).length }
  // Freeze the reviewed request, including nested arrays, before any write or retry.
  const freeze = (value: unknown): void => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value) } }
  freeze(intent)
  return intent
}
export function catalogOptionsMatch(groups: readonly CatalogOptionGroup[], body: CatalogOptionBody): boolean {
  return groups.length === body.groups.length && groups.every((group, index) => {
    const desired = body.groups[index]!
    return (!desired.id || desired.id === group.id) && group.name === desired.name && group.minChoices === desired.minChoices && group.maxChoices === desired.maxChoices && group.sortOrder === desired.sortOrder && group.active === desired.active && group.options.length === desired.options.length && group.options.every((option, optionIndex) => {
      const want = desired.options[optionIndex]!
      return (!want.id || want.id === option.id) && option.name === want.name && option.priceDeltaCfa === want.priceDeltaCfa && option.sortOrder === want.sortOrder && option.active === want.active
    })
  })
}
export async function writeCatalogOptions(intent: CatalogOptionsIntent, request: AdminControlRequest, acknowledged?: () => void): Promise<CatalogOptionGroup[]> {
  const current = await readCatalogOptions(intent.productId, request)
  if (catalogOptionsMatch(current, intent.body)) return current
  if (JSON.stringify(current) !== JSON.stringify(intent.before)) throw new AdminDisplayError('The options changed since your review. Refresh and check them before saving.', 'Les options ont changé depuis votre vérification. Actualisez-les avant d’enregistrer.')
  await request<unknown>(productPath(intent.productId), false, 'PUT', intent.body)
  acknowledged?.()
  const readback = await readCatalogOptions(intent.productId, request)
  if (!catalogOptionsMatch(readback, intent.body)) throw new AdminDisplayError('The save is not confirmed. Refresh the options before retrying.', 'L’enregistrement reste à confirmer. Actualisez les options avant de réessayer.')
  return readback
}

/** Revalidate saved browser state before allowing an explicit retry; never auto-submit it. */
export function restoreCatalogOptionsIntent(value: unknown, productId: string): CatalogOptionsIntent | null {
  try {
    if (!object(value) || value.productId !== productId || !object(value.body) || !Array.isArray(value.body.groups)) return null
    const before = parseCatalogOptions(productId, value.before)
    const groups = value.body.groups
    if (groups.some(group => !object(group) || !Array.isArray(group.options) || group.options.some(option => !object(option)))) return null
    const drafts = (groups as CatalogOptionBody['groups']).map((group, index) => ({ ...group, clientId: `restored-group-${index}`, options: group.options.map((option, optionIndex) => ({ ...option, clientId: `restored-option-${index}-${optionIndex}` })) }))
    const restored = prepareCatalogOptions(productId, before, drafts)
    return JSON.stringify(restored.body) === JSON.stringify(value.body) ? restored : null
  } catch { return null }
}
