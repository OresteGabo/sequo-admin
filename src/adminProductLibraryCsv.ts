import { AdminDisplayError, AdminRequestError, displayAdminError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
import { packForms, packStates, packUnits, type PackForm, type PackState, type PackUnit } from './adminPackagedItems.ts'

export const packagedCsvPath = '/api/admin/web/catalog/packaged-item-imports'
export const packagedCsvTemplatePath = `${packagedCsvPath}/template`
export const maximumPackCsvBytes = 256 * 1024
const maximumPackCsvRows = 100

const previewStatuses = ['CREATE_DRAFT', 'UPDATE_DRAFT', 'SKIP', 'REVIEW'] as const
const resultStatuses = ['CREATED', 'UPDATED', 'SKIPPED', 'FAILED'] as const
type PreviewStatus = typeof previewStatuses[number]
type ResultStatus = typeof resultStatuses[number]
type ApplyAction = Extract<PreviewStatus, 'CREATE_DRAFT' | 'UPDATE_DRAFT'>

export interface ImportIssue { code: string; column?: string | null; message: string; fix: string }
export interface PreviewPack {
  name: string; nameFr?: string | null; category: string; subcategory: string; familyId: string
  brandId?: string | null; brand?: string | null; unbranded: boolean; variant?: string | null
  packType: PackForm; netQuantity: number; netUnit: PackUnit; packCount: number; barcode?: string | null
  description?: string | null; descriptionFr?: string | null; grossWeightGrams?: number | null; packSummary: string
}
export interface ImportPreviewRow {
  line: number
  status: PreviewStatus
  pack?: PreviewPack | null
  existing?: { id: string; name: string; status: PackState; revision: number } | null
  issues: ImportIssue[]
}
export interface ImportPreview {
  importId: string
  expiresAt: string
  acceptedCount: number
  skippedCount: number
  rows: ImportPreviewRow[]
}
export interface ImportResultRow { line: number; status: ResultStatus; itemId?: string | null; revision?: number | null; issues: ImportIssue[] }
export interface ImportResult { importId: string; acceptedCount: number; skippedCount: number; failedCount: number; rows: ImportResultRow[] }
export interface ImportApply { selections: { line: number; action: ApplyAction }[]; reason: string }

function unreadableImport() {
  return new AdminDisplayError('The import report could not be verified.', 'Impossible de vérifier le rapport d’importation.')
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validPack(value: PreviewPack) {
  return typeof value.name === 'string' && typeof value.category === 'string' &&
    typeof value.subcategory === 'string' && typeof value.familyId === 'string' && typeof value.unbranded === 'boolean' &&
    packForms.includes(value.packType) && packUnits.includes(value.netUnit) &&
    typeof value.netQuantity === 'number' && Number.isFinite(value.netQuantity) && value.netQuantity > 0 &&
    integer(value.packCount) && value.packCount > 0 && (value.barcode == null || typeof value.barcode === 'string') &&
    typeof value.packSummary === 'string'
}

function validRows<Row extends { line: number; status: string; issues: ImportIssue[] }>(
  rows: Row[] | undefined, statuses: readonly Row['status'][],
): rows is Row[] {
  return Array.isArray(rows) && rows.length <= maximumPackCsvRows &&
    new Set(rows.map(row => row?.line)).size === rows.length &&
    rows.every(row => row && integer(row.line) && row.line > 0 && statuses.includes(row.status) &&
      Array.isArray(row.issues) && row.issues.every(issue => issue && typeof issue.code === 'string' &&
        (issue.column == null || typeof issue.column === 'string') && typeof issue.message === 'string' && typeof issue.fix === 'string'))
}

export function previewSelection(row: ImportPreviewRow): ImportApply['selections'][number] | undefined {
  if (!row.pack) return
  if (row.status === 'CREATE_DRAFT' && !row.existing) return { line: row.line, action: row.status }
  if (row.status === 'UPDATE_DRAFT' && row.existing?.status === 'DRAFT') return { line: row.line, action: row.status }
}

export function readImportPreview(value: unknown): ImportPreview {
  const report = value as Partial<ImportPreview> | null
  if (!report || typeof report.importId !== 'string' || !report.importId || typeof report.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(report.expiresAt)) || !integer(report.acceptedCount) || !integer(report.skippedCount) ||
      !validRows(report.rows, previewStatuses) || report.rows.some(row => (row.pack != null && !validPack(row.pack)) ||
        (row.existing != null && (!row.existing.id || typeof row.existing.name !== 'string' ||
          !packStates.includes(row.existing.status) || !integer(row.existing.revision))))) throw unreadableImport()
  return report as ImportPreview
}

export function readImportResult(value: unknown, importId: string): ImportResult {
  const report = value as Partial<ImportResult> | null
  if (!report || report.importId !== importId || !integer(report.acceptedCount) || !integer(report.skippedCount) ||
      !integer(report.failedCount) || !validRows(report.rows, resultStatuses)) throw unreadableImport()
  return report as ImportResult
}

const statusCopy: Record<PreviewStatus | ResultStatus, [string, string]> = {
  CREATE_DRAFT: ['New draft', 'Nouveau brouillon'], UPDATE_DRAFT: ['Update draft', 'Modifier le brouillon'],
  SKIP: ['Skip', 'Ignorer'], REVIEW: ['Needs review', 'À vérifier'], CREATED: ['Draft created', 'Brouillon créé'],
  UPDATED: ['Draft updated', 'Brouillon modifié'], SKIPPED: ['Skipped', 'Ignorée'], FAILED: ['Failed', 'Échec'],
}
export function csvStatus(status: PreviewStatus | ResultStatus) { return t(...statusCopy[status]) }

const issueCopyFr: Record<string, [string, string]> = {
  REQUIRED_VALUE: ['Une valeur obligatoire manque.', 'Renseignez la colonne indiquée dans le fichier CSV.'],
  COLUMN_COUNT: ['Le nombre de cellules diffère de l’en-tête.', 'Vérifiez le séparateur et entourez de guillemets les valeurs qui le contiennent.'],
  UNKNOWN_CATEGORY: ['La catégorie est inconnue.', 'Utilisez une catégorie existante de la bibliothèque.'],
  UNKNOWN_FAMILY: ['La famille de produits est inconnue.', 'Utilisez une famille existante de la bibliothèque.'],
  CATEGORY_MISMATCH: ['La famille ou la sous-catégorie ne correspond pas à la catégorie.', 'Choisissez des valeurs associées dans la bibliothèque.'],
  UNKNOWN_BRAND: ['La marque est inconnue.', 'Choisissez ou créez une marque dans l’onglet Marques, puis corrigez le fichier.'],
  BRAND_IDENTITY_REQUIRED: ['La marque ou la mention sans marque est obligatoire.', 'Renseignez une marque existante ou indiquez que l’article est sans marque.'],
  BRAND_IDENTITY_CONFLICT: ['La ligne indique à la fois une marque et un article sans marque.', 'Renseignez une seule de ces deux possibilités.'],
  INVALID_UNBRANDED: ['La valeur sans marque n’est pas reconnue.', 'Utilisez true ou false comme dans le modèle.'],
  INVALID_PACK_TYPE: ['Le type d’emballage est invalide.', 'Saisissez un code de type d’emballage pris en charge.'],
  INVALID_NET_UNIT: ['L’unité nette est invalide.', 'Utilisez ML, L, G, KG ou UNIT.'],
  INVALID_NET_QUANTITY: ['La quantité nette est invalide.', 'Saisissez un nombre positif. Avec un CSV délimité par des virgules, utilisez 0.5 ou mettez « 0,5 » entre guillemets.'],
  INVALID_PACK_COUNT: ['Le nombre d’unités est invalide.', 'Saisissez un nombre entier positif, par exemple 1 ou 12.'],
  INVALID_BARCODE: ['Le code-barres n’est pas un GTIN valide.', 'Saisissez 8, 12, 13 ou 14 chiffres dans une cellule au format texte et conservez les zéros initiaux.'],
  INVALID_GROSS_WEIGHT: ['Le poids brut est invalide.', 'Saisissez un poids positif en grammes, emballage inclus.'],
  INVALID_TEXT: ['La valeur contient un texte invalide ou trop long.', 'Corrigez la cellule indiquée à partir du modèle.'],
  DUPLICATE_IDENTITY: ['Plusieurs lignes décrivent ce même conditionnement.', 'Gardez une seule ligne par conditionnement exact.'],
  DUPLICATE_BARCODE: ['Ce code-barres correspond à plusieurs lignes.', 'Vérifiez les codes-barres équivalents et gardez une seule ligne par produit.'],
  BARCODE_IDENTITY_CONFLICT: ['Le code-barres est déjà associé à un conditionnement différent.', 'Vérifiez le code sur l’emballage réellement vendu.'],
  PUBLISHED_IMMUTABLE: ['Ce conditionnement est déjà publié.', 'Consultez la fiche publiée dans la bibliothèque.'],
  RETIRED_IMMUTABLE: ['Ce conditionnement est retiré.', 'Consultez la fiche retirée dans la bibliothèque.'],
  DRAFT_UNCHANGED: ['Le brouillon contient déjà ces informations.', 'Conservez le brouillon existant.'],
  product_library_csv_row_retry: ['Le brouillon n’a pas pu être enregistré pour l’instant.', 'Réessayez la même importation. Les brouillons déjà enregistrés seront reconnus.'],
  product_library_csv_row_invalid: ['Les données de la ligne ne permettent plus son importation.', 'Corrigez cette ligne dans le CSV et relancez l’aperçu.'],
  product_library_csv_draft_only: ['Cet article n’est plus un brouillon.', 'Relancez l’aperçu pour vérifier le statut actuel de l’article.'],
  product_library_stale: ['Le brouillon a changé depuis l’aperçu.', 'Relancez l’aperçu et vérifiez la version actuelle avant d’appliquer la ligne.'],
  product_library_identity_duplicate: ['Ce conditionnement existe déjà.', 'Relancez l’aperçu pour retrouver la fiche correspondante.'],
  product_library_barcode_duplicate: ['Ce code-barres est déjà enregistré.', 'Relancez l’aperçu et vérifiez la fiche associée au code-barres.'],
}
export function csvIssue(issue: ImportIssue) {
  const localized = issueCopyFr[issue.code]
  return localized ? { message: t(issue.message, localized[0]), fix: t(issue.fix, localized[1]) } : issue
}

const fileErrorCopy: Record<string, [string, string]> = {
  product_library_csv_too_large: ['Choose a CSV file up to 256 KiB.', 'Choisissez un fichier CSV de 256 Kio au maximum.'],
  product_library_csv_encoding: ['Save the file as a UTF-8 CSV and try again.', 'Enregistrez le fichier en CSV UTF-8, puis réessayez.'],
  product_library_csv_header: ['Use the column names from the CSV template.', 'Utilisez les noms de colonnes du modèle CSV.'],
  product_library_csv_format: ['Check the CSV delimiter and the quotes around cell values.', 'Vérifiez le séparateur du CSV et les guillemets autour des valeurs.'],
  product_library_csv_preview_limit: ['The account reached its preview limit. Use an existing preview or wait for one to expire.', 'Le compte a atteint sa limite d’aperçus. Utilisez un aperçu existant ou attendez son expiration.'],
  product_library_csv_row_limit: ['Limit the file to 100 data rows and try again.', 'Limitez le fichier à 100 lignes de données, puis réessayez.'],
}

export function importError(cause: unknown, fallback: string) {
  if (cause instanceof AdminRequestError && cause.code) {
    const localized = fileErrorCopy[cause.code]
    if (localized) return t(...localized)
  }
  return displayAdminError(cause, fallback)
}
