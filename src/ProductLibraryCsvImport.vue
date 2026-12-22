<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import type { AdminControlRequest } from './adminControls'
import { AdminRequestError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { displayPackSummary, packForms, packStateLabel, packTitle, type LibraryCategory, type LibraryFamily } from './adminPackagedItems'
import {
  csvIssue, csvStatus, importError, maximumPackCsvBytes, packagedCsvPath, previewSelection, readImportPreview, readImportResult,
  type ImportApply, type ImportPreview, type ImportResult, type PreviewPack,
} from './adminProductLibraryCsv'

const props = defineProps<{
  request: AdminControlRequest
  requestTemplate: () => Promise<Blob>
  canApply: boolean
  categories: readonly LibraryCategory[]
  families: readonly LibraryFamily[]
}>()
const emit = defineEmits<{ changed: [] }>()

const fileInput = ref<HTMLInputElement>()
const chooseFileButton = ref<HTMLButtonElement>()
const previewHeading = ref<HTMLElement>()
const resultHeading = ref<HTMLElement>()
const file = shallowRef<File>()
const preview = shallowRef<ImportPreview>()
const result = shallowRef<ImportResult>()
const selected = ref(new Set<number>())
const reason = ref('')
const uploadError = ref('')
const templateError = ref('')
const applyError = ref('')
const templateLoading = ref(false)
const previewLoading = ref(false)
const applying = ref(false)
const requiresNewPreview = ref(false)
const pendingApply = shallowRef<{ id: string; body: ImportApply }>()
const busy = computed(() => previewLoading.value || applying.value)
const locked = computed(() => Boolean(pendingApply.value))
const selections = computed(() => (preview.value?.rows ?? []).flatMap(row => {
  const selection = previewSelection(row)
  return selection && selected.value.has(row.line) ? [selection] : []
}))

function resetReview() {
  preview.value = undefined
  result.value = undefined
  pendingApply.value = undefined
  selected.value = new Set()
  reason.value = ''
  applyError.value = ''
  requiresNewPreview.value = false
}

function startAnotherImport() {
  if (busy.value || (locked.value && !result.value)) return
  resetReview()
  file.value = undefined
  uploadError.value = ''
  if (fileInput.value) fileInput.value.value = ''
  void nextTick(() => chooseFileButton.value?.focus())
}

function chooseFile(event: Event) {
  if (busy.value || locked.value) return
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0]
  if (!chosen) return
  resetReview()
  file.value = undefined
  uploadError.value = ''
  if (!chosen.name.toLowerCase().endsWith('.csv') || chosen.size === 0 || chosen.size > maximumPackCsvBytes) {
    input.value = ''
    uploadError.value = t('Choose a non-empty CSV file up to 256 KiB.', 'Choisissez un fichier CSV non vide de 256 Kio au maximum.')
    return
  }
  file.value = chosen
}

async function downloadTemplate() {
  if (templateLoading.value) return
  templateLoading.value = true
  templateError.value = ''
  try {
    const blob = await props.requestTemplate()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'sequo-product-library-template.csv'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (error) {
    templateError.value = importError(error, t('Could not download the template. Try again.', 'Impossible de télécharger le modèle. Réessayez.'))
  } finally {
    templateLoading.value = false
  }
}

async function loadPreview() {
  if (busy.value || locked.value || !file.value) return
  const upload = new FormData()
  upload.append('file', file.value)
  resetReview()
  previewLoading.value = true
  uploadError.value = ''
  try {
    const response = await props.request<unknown>(`${packagedCsvPath}/preview`, true, 'POST', upload)
    preview.value = readImportPreview(response)
    await nextTick()
    previewHeading.value?.focus()
  } catch (error) {
    uploadError.value = importError(error, t('Could not preview this file. Check the CSV and try again.',
      'Impossible de prévisualiser ce fichier. Vérifiez le CSV et réessayez.'))
  } finally {
    previewLoading.value = false
  }
}

function toggleSelection(line: number, event: Event) {
  if (locked.value || busy.value || !props.canApply) return
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(selected.value)
  if (checked) next.add(line)
  else next.delete(line)
  selected.value = next
}

function startApply() {
  const current = preview.value
  const auditReason = reason.value.trim()
  if (!props.canApply || !current || locked.value || busy.value || requiresNewPreview.value || !auditReason || !selections.value.length) return
  if (Date.parse(current.expiresAt) <= Date.now()) {
    requiresNewPreview.value = true
    applyError.value = t('This preview expired. Preview the CSV again before applying changes.',
      'Cet aperçu a expiré. Relancez l’aperçu du CSV avant d’appliquer les modifications.')
    return
  }
  pendingApply.value = { id: current.importId, body: { selections: selections.value, reason: auditReason } }
  void sendApply()
}

function needsNewPreview(error: unknown) {
  return error instanceof AdminRequestError &&
    ([400, 403, 404, 410, 422].includes(error.status ?? 0) || error.code === 'product_library_csv_selection_locked')
}

function canRetryResult(report: ImportResult) {
  return report.rows.some(row => row.status === 'FAILED' &&
    row.issues.some(issue => issue.code === 'product_library_csv_row_retry'))
}

async function sendApply() {
  const transaction = pendingApply.value
  if (!transaction || busy.value || !props.canApply) return
  applying.value = true
  applyError.value = ''
  try {
    const response = await props.request<unknown>(`${packagedCsvPath}/${encodeURIComponent(transaction.id)}/apply`, true, 'POST', transaction.body)
    const report = readImportResult(response, transaction.id)
    result.value = report
    if (!canRetryResult(report)) pendingApply.value = undefined
    emit('changed')
    await nextTick()
    resultHeading.value?.focus()
  } catch (error) {
    if (needsNewPreview(error)) {
      pendingApply.value = undefined
      requiresNewPreview.value = true
      applyError.value = t('This preview can no longer be applied. Preview the CSV again to check the latest drafts.',
        'Cet aperçu ne peut plus être appliqué. Relancez l’aperçu du CSV pour vérifier les brouillons actuels.')
    } else {
      applyError.value = importError(error, t('The import could not be confirmed. Retry with the same rows and reason.',
        'Impossible de confirmer l’importation. Réessayez avec les mêmes lignes et le même motif.'))
    }
  } finally {
    applying.value = false
  }
}

function packSummary(pack: PreviewPack) {
  return displayPackSummary({ packCount: String(pack.packCount), netQuantity: String(pack.netQuantity),
    netUnit: pack.netUnit, packType: pack.packType }) || pack.packSummary
}

function packClassification(pack: PreviewPack) {
  const category = props.categories.find(entry => entry.key === pack.category)?.title ?? pack.category
  return [category, pack.subcategory].filter(Boolean).join(' · ')
}

function familyName(pack: PreviewPack) {
  return props.families.find(entry => entry.id === pack.familyId)?.name
}
</script>

<template>
  <div class="pack-csv">
    <div class="section-caption csv-heading">
      <div>
        <h3>{{ t('Import packaged items', 'Importer des articles emballés') }}</h3>
        <p>{{ t('Preview a CSV, then choose which rows to save as drafts.', 'Prévisualisez le CSV, puis choisissez les lignes à enregistrer comme brouillons.') }}</p>
      </div>
      <button type="button" class="secondary" :disabled="templateLoading" @click="downloadTemplate">
        <AdminIcon name="download" :size="17" /> {{ templateLoading ? t('Downloading…', 'Téléchargement…') : t('Download CSV template', 'Télécharger le modèle CSV') }}
      </button>
    </div>
    <p v-if="templateError" role="alert" class="error-text">{{ templateError }}</p>

    <form v-if="!result" class="csv-card csv-upload" @submit.prevent="loadPreview">
      <div class="csv-upload-controls">
        <div class="csv-file-control">
          <strong>{{ t('Product CSV file', 'Fichier CSV des articles') }}</strong>
          <div class="csv-file-picker">
            <input ref="fileInput" class="sr-only" type="file" tabindex="-1" accept=".csv,text/csv" :disabled="busy || locked"
              :aria-label="t('Product CSV file', 'Fichier CSV des articles')" aria-describedby="pack-csv-file-help" @change="chooseFile" />
            <button ref="chooseFileButton" type="button" class="secondary" :disabled="busy || locked" @click="fileInput?.click()">
              {{ t('Choose CSV file', 'Choisir un fichier CSV') }}
            </button>
            <span class="subtle" role="status">{{ file?.name || t('No file selected', 'Aucun fichier sélectionné') }}</span>
          </div>
        </div>
        <button type="submit" class="primary" :disabled="busy || locked || !file">
          {{ previewLoading ? t('Preparing preview…', 'Préparation de l’aperçu…') : t('Preview CSV', 'Prévisualiser le CSV') }}
        </button>
      </div>
      <p class="subtle" id="pack-csv-file-help">{{ t('UTF-8 CSV · Up to 100 data rows and 256 KiB. Format barcodes as text to keep leading zeros.',
        'CSV UTF-8 · Jusqu’à 100 lignes de données et 256 Kio. Utilisez le format texte pour conserver les zéros initiaux des codes-barres.') }}</p>
      <details>
        <summary>{{ t('CSV columns and decimal format', 'Colonnes du CSV et format décimal') }}</summary>
        <p>{{ t('Use the template headings. Include name, category, subcategory, family ID, packaging type, net quantity, net unit and pack count. Supply either a brand from the library or set unbranded to true.',
          'Reprenez les en-têtes du modèle. Renseignez le nom, la catégorie, la sous-catégorie, l’identifiant de la famille, le type d’emballage, la quantité nette, son unité et le nombre d’unités par lot. Indiquez une marque de la bibliothèque ou renseignez true dans unbranded.') }}</p>
        <p>{{ t('Use ML, L, G, KG or UNIT. With comma-separated columns, use 0.5 or quote “0,5”. With semicolon-separated columns, you can enter 0,5 directly.',
          'Utilisez ML, L, G, KG ou UNIT. Avec une virgule comme séparateur, saisissez 0.5 ou mettez « 0,5 » entre guillemets. Avec un point-virgule, vous pouvez saisir 0,5 directement.') }}</p>
        <p>{{ t('Supported packaging codes', 'Codes d’emballage acceptés') }} <code>{{ packForms.join(', ') }}</code></p>
        <p>{{ t('Optional columns include the French name, variant, barcode, descriptions and gross delivery weight. Empty optional cells retain existing draft values when updating. Add media separately through the packaged item’s photo workflow.',
          'Le nom français, la variante, le code-barres, les descriptions et le poids brut de livraison sont facultatifs. Lors d’une mise à jour, les cellules facultatives vides conservent les valeurs du brouillon. Ajoutez les images depuis la fiche de l’article.') }}</p>
        <div v-if="categories.length || families.length" class="csv-reference" :aria-label="t('Library codes', 'Codes de la bibliothèque')">
          <div v-if="categories.length">
            <h5>{{ t('Category codes', 'Codes de catégorie') }}</h5>
            <ul><li v-for="category in categories" :key="category.key">{{ category.title }} · <code>{{ category.key }}</code></li></ul>
          </div>
          <div v-if="families.length">
            <h5>{{ t('Family IDs', 'Identifiants des familles') }}</h5>
            <ul><li v-for="family in families" :key="family.id">{{ family.name }} · <CopyableReference plain :reference="family.id"
              :label="t('Copy family ID', 'Copier l’identifiant de la famille')" /></li></ul>
          </div>
        </div>
      </details>
      <p v-if="uploadError" role="alert" class="error-text">{{ uploadError }}</p>
    </form>

    <section v-if="preview && !result" class="csv-card csv-report" aria-labelledby="pack-csv-preview-heading">
      <div class="section-caption csv-heading">
        <div>
          <h4 id="pack-csv-preview-heading" ref="previewHeading" tabindex="-1">{{ t('Review the CSV preview', 'Vérifier l’aperçu du CSV') }}</h4>
          <p>{{ t('Preview expires', 'Expiration de l’aperçu') }} · {{ formatAdminDateTime(preview.expiresAt) }}</p>
        </div>
        <div class="csv-counts" role="status">
          <span><strong>{{ preview.acceptedCount }}</strong> {{ t('eligible', 'admissibles') }}</span>
          <span><strong>{{ preview.skippedCount }}</strong> {{ t('skipped or to review', 'ignorées ou à vérifier') }}</span>
        </div>
      </div>
      <p v-if="!canApply" class="subtle">{{ t('A staff manager can select and apply changes.', 'Un responsable du personnel peut sélectionner et appliquer les modifications.') }}</p>
      <p v-else-if="!requiresNewPreview" class="subtle">{{ t('Select each row you want to apply. Leave the other rows unchecked.',
        'Cochez chaque ligne à appliquer. Laissez les autres lignes décochées.') }}</p>
      <p v-if="!preview.rows.length" class="subtle">{{ t('This CSV has no data rows.', 'Ce fichier CSV ne contient aucune ligne de données.') }}</p>
      <div v-else class="resource-table-wrap">
        <table class="resource-table csv-table">
          <thead><tr>
            <th v-if="canApply" scope="col">{{ t('Apply', 'Appliquer') }}</th>
            <th scope="col">{{ t('CSV line', 'Ligne CSV') }}</th>
            <th scope="col">{{ t('Parsed pack', 'Conditionnement lu') }}</th>
            <th scope="col">{{ t('Assessment', 'Évaluation') }}</th>
            <th scope="col">{{ t('Corrections', 'Corrections') }}</th>
          </tr></thead>
          <tbody><tr v-for="row in preview.rows" :key="row.line">
            <td v-if="canApply" class="csv-select"><input v-if="previewSelection(row)" type="checkbox" :checked="selected.has(row.line)"
              :disabled="busy || locked || requiresNewPreview" :aria-label="t(`Select CSV line ${row.line}`, `Sélectionner la ligne CSV ${row.line}`)"
              @change="toggleSelection(row.line, $event)" /><span v-else aria-hidden="true">—</span></td>
            <th scope="row">{{ row.line }}</th>
            <td v-if="row.pack">
              <strong>{{ packTitle({ name: row.pack.name, nameFr: row.pack.nameFr ?? null }) }}</strong>
              <small>{{ [row.pack.unbranded ? t('Unbranded', 'Sans marque') : row.pack.brand, row.pack.variant, packSummary(row.pack)].filter(Boolean).join(' · ') }}</small>
              <small>{{ [packClassification(row.pack), familyName(row.pack)].filter(Boolean).join(' · ') }}</small>
              <small v-if="row.pack.barcode">{{ t('Barcode', 'Code-barres') }} · <code>{{ row.pack.barcode }}</code></small>
            </td>
            <td v-else>—</td>
            <td>
              <span class="csv-tag" :class="{ 'csv-positive': Boolean(previewSelection(row)), 'csv-warning': row.status === 'REVIEW' }">{{ csvStatus(row.status) }}</span>
              <small v-if="row.existing">{{ row.existing.name }} · {{ packStateLabel(row.existing.status) }}</small>
            </td>
            <td>
              <ul v-if="row.issues.length" class="csv-issues"><li v-for="(issue, index) in row.issues" :key="index">
                <strong>{{ csvIssue(issue).message }}</strong><code v-if="issue.column">{{ issue.column }}</code>
                <small>{{ csvIssue(issue).fix }}</small>
              </li></ul>
              <span v-else>—</span>
            </td>
          </tr></tbody>
        </table>
      </div>

      <form v-if="canApply && preview.rows.some(previewSelection) && !requiresNewPreview" class="csv-apply" @submit.prevent="startApply">
        <label>
          <strong>{{ t('Reason for the audit log', 'Motif à consigner dans le journal d’audit') }}</strong>
          <textarea v-model="reason" rows="2" maxlength="500" required :disabled="busy || locked" />
        </label>
        <div class="csv-actions">
          <button v-if="!locked" type="submit" class="primary" :disabled="busy || !selections.length || !reason.trim()">
            {{ t('Apply selected drafts', 'Appliquer les brouillons sélectionnés') }}
          </button>
          <button v-else type="button" class="primary" :disabled="busy" @click="sendApply">
            {{ applying ? t('Applying drafts…', 'Enregistrement des brouillons…') : t('Retry original selection', 'Réessayer la sélection d’origine') }}
          </button>
          <span class="subtle">{{ selections.length }} {{ t('selected', 'sélectionnées') }}</span>
        </div>
      </form>
    </section>

    <section v-if="result" class="csv-card csv-report" aria-labelledby="pack-csv-result-heading">
      <div class="section-caption csv-heading">
        <div>
          <h4 id="pack-csv-result-heading" ref="resultHeading" tabindex="-1">{{ t('CSV import result', 'Résultat de l’importation CSV') }}</h4>
          <p>{{ t('Created and updated items are saved as drafts.', 'Les articles créés ou modifiés sont enregistrés comme brouillons.') }}</p>
        </div>
        <div class="csv-counts" role="status">
          <span><strong>{{ result.acceptedCount }}</strong> {{ t('applied', 'appliquées') }}</span>
          <span><strong>{{ result.skippedCount }}</strong> {{ t('skipped', 'ignorées') }}</span>
          <span><strong>{{ result.failedCount }}</strong> {{ t('failed', 'en échec') }}</span>
        </div>
      </div>
      <div class="resource-table-wrap">
        <table class="resource-table csv-table">
          <thead><tr><th scope="col">{{ t('CSV line', 'Ligne CSV') }}</th><th scope="col">{{ t('Result', 'Résultat') }}</th>
            <th scope="col">{{ t('Corrections', 'Corrections') }}</th></tr></thead>
          <tbody><tr v-for="row in result.rows" :key="row.line">
            <th scope="row">{{ row.line }}</th>
            <td>
              <span class="csv-tag" :class="{ 'csv-positive': ['CREATED', 'UPDATED'].includes(row.status), 'csv-warning': row.status === 'FAILED' }">
                {{ csvStatus(row.status) }}
              </span><small v-if="row.itemId"><CopyableReference plain :reference="row.itemId" :label="t('Copy item reference', 'Copier la référence de l’article')" /></small>
            </td>
            <td>
              <ul v-if="row.issues.length" class="csv-issues"><li v-for="(issue, index) in row.issues" :key="index">
                <strong>{{ csvIssue(issue).message }}</strong><code v-if="issue.column">{{ issue.column }}</code>
                <small>{{ csvIssue(issue).fix }}</small>
              </li></ul>
              <span v-else>—</span>
            </td>
          </tr></tbody>
        </table>
      </div>
      <div class="csv-actions">
        <button v-if="locked && canApply" type="button" class="primary" :disabled="busy" @click="sendApply">
          {{ applying ? t('Rechecking drafts…', 'Vérification des brouillons…') : t('Retry original selection', 'Réessayer la sélection d’origine') }}
        </button>
        <button type="button" class="secondary" :disabled="busy" @click="startAnotherImport">{{ t('Start another import', 'Commencer une autre importation') }}</button>
      </div>
      <p v-if="result.failedCount && !locked" class="subtle">{{ t('Check the reported corrections, then start a new preview to use current revisions.',
        'Vérifiez les corrections indiquées, puis lancez un nouvel aperçu pour utiliser les versions actuelles.') }}</p>
    </section>
    <p v-if="applyError" role="alert" class="error-text">{{ applyError }}</p>
  </div>
</template>

<style scoped>
.pack-csv, .csv-card { display: grid; min-width: 0; gap: .8rem; }
.csv-card { padding: 1rem; border: 1px solid var(--line); border-radius: .55rem; background: var(--surface); }
.csv-heading { margin: 0; align-items: flex-start; gap: .65rem; }
.csv-heading h3, .csv-heading h4 { margin: 0 0 .25rem; }
.csv-heading p, .csv-card p { margin: 0; }
.csv-upload-controls, .csv-counts, .csv-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.csv-upload-controls { align-items: flex-end; }
.csv-file-control { flex: 0 1 30rem; }
.csv-file-control, .csv-apply label { display: grid; gap: .35rem; min-width: 0; }
.csv-file-picker { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.csv-file-picker span { overflow-wrap: anywhere; }
.csv-upload summary { color: var(--green); font-weight: 650; cursor: pointer; }
.csv-upload details p { margin-top: .5rem; }
.csv-reference { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr)); gap: .75rem; margin-top: .65rem; }
.csv-reference h5 { margin: 0 0 .25rem; }
.csv-reference ul { margin: 0; padding-inline-start: 1.15rem; max-height: 12rem; overflow: auto; }
.csv-counts span { font-size: .83rem; padding: .3rem .6rem; border: 1px solid var(--line); border-radius: 100rem; }
.csv-table td, .csv-table tbody th { vertical-align: top; }
.csv-table tbody th { font-weight: 650; text-align: start; padding: .6rem .7rem; }
.csv-table .csv-select input { width: 1rem; min-height: 1rem; accent-color: var(--green); }
.csv-tag { display: inline-block; font-size: .8rem; font-weight: 650; padding: .2rem .52rem; border: 1px solid var(--line); border-radius: 100rem; }
.csv-positive { color: var(--green); border-color: var(--accent); }
.csv-warning { color: var(--warn, #8b5a11); }
.csv-issues { list-style: none; padding: 0; margin: 0; }
.csv-issues li + li { margin-top: .45rem; }
.csv-issues code { margin-inline-start: .35rem; }
.csv-issues small { display: block; margin-top: .13rem; }
.csv-apply { display: grid; gap: .6rem; }
.csv-apply textarea { max-width: 48rem; }
</style>
