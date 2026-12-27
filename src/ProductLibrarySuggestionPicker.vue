<script setup lang="ts">
import { computed, inject, nextTick, ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { catalogCategoryTitle } from './adminCatalog'
import type { AdminControlRequest } from './adminControls'
import { AdminRequestError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import { libraryError, libraryPack, packFormLabel, packPath, packStateLabel, packTitle, unitLabel, type LibraryPack } from './adminPackagedItems'
import {
  isStaleSuggestion, suggestionDetailPath, suggestionSearch,
  type SuggestionPage, type SuggestionResult, type SuggestionSelection,
} from './adminProductSuggestions'
import { packFieldHelpOpener } from './productLibraryFieldHelp'

const props = defineProps<{ request: AdminControlRequest }>()
const emit = defineEmits<{ selected: [selection: SuggestionSelection] }>()
type Suggestion = SuggestionResult['suggestion']
type Match = NonNullable<SuggestionResult['matches']['exact']>

const dialog = ref<HTMLDialogElement>()
const searchInput = ref<HTMLInputElement>()
const resultsRegion = ref<HTMLElement>()
const previewHeading = ref<HTMLElement>()
const inspectionHeading = ref<HTMLElement>()
const staleHeading = ref<HTMLElement>()
const titleId = useId()
const inspectionId = useId()
const help = inject(packFieldHelpOpener, undefined)
const query = ref('')
const submitted = ref('')
const result = ref<SuggestionPage>()
const preview = ref<SuggestionSelection>()
const inspection = ref<LibraryPack>()
const inspecting = ref<Match>()
const busy = ref<'search' | 'preview' | 'inspect'>()
const failure = ref('')
const inspectionError = ref('')
const stale = ref(false)
const readingSuggestion = ref('')
let opener: HTMLElement | undefined
let reviewedButton: HTMLButtonElement | undefined
let generation = 0

const candidate = computed(() => preview.value?.item.suggestion)
const matches = computed(() => {
  const record = preview.value?.item.matches
  if (!record) return []
  return [
    ...(record.exact ? [{ match: record.exact, exact: true }] : []),
    ...record.near.map(match => ({ match, exact: false })),
  ]
})
const numberFormat = computed(() => new Intl.NumberFormat(adminLanguage.value, { maximumFractionDigits: 6 }))

function title(suggestion: Suggestion) {
  return t(suggestion.nameEn || suggestion.name, suggestion.nameFr || suggestion.name)
}

function amount(value: number | null | undefined, unit: Suggestion['netUnit']) {
  return value == null || !unit ? t('Check the label', 'À relever sur l’étiquette') : `${numberFormat.value.format(value)} ${unitLabel[unit]}`
}

function count(value: number | null | undefined) {
  if (value == null) return t('Count the items', 'À compter')
  const formatted = numberFormat.value.format(value)
  return value === 1 ? t(`${formatted} unit`, `${formatted} unité`) : t(`${formatted} units`, `${formatted} unités`)
}

function material(value: string | null | undefined) {
  if (!value) return t('To check', 'À vérifier')
  switch (value.trim().toLowerCase()) {
    case 'glass': case 'verre': return t('Glass', 'Verre')
    case 'cardboard': case 'carton': return t('Cardboard', 'Carton')
    case 'plastic': case 'plastique': return t('Plastic', 'Plastique')
    case 'metal': case 'métal': return t('Metal', 'Métal')
    case 'aluminum': case 'aluminium': return t('Aluminum', 'Aluminium')
    default: return value
  }
}

function brand(suggestion: Suggestion) {
  return suggestion.unbranded === true ? t('Unbranded item', 'Article sans marque')
    : suggestion.brand?.name ?? t('Brand to check', 'Marque à vérifier')
}

function completeness(suggestion: Suggestion) {
  if (suggestion.completeness === 'COMPLETE') return t('Identity documented', 'Identité documentée')
  if (suggestion.completeness === 'NEEDS_REVIEW') return t('Review needed', 'Vérification requise')
  return t('Details missing', 'Données à compléter')
}

function evidence(suggestion: Suggestion) {
  const { sourceCount, marketSourceCount } = suggestion.evidence
  const total = numberFormat.value.format(sourceCount)
  const local = numberFormat.value.format(marketSourceCount)
  if (sourceCount === 0) return t('Evidence pending', 'Preuves à compléter')
  return t(
    `${total} ${sourceCount === 1 ? 'source' : 'sources'} · ${local} for the Togolese market`,
    `${total} ${sourceCount === 1 ? 'source' : 'sources'} · ${local} pour le marché togolais`,
  )
}

function matchLabel(reason: Match['reason'], exact = false) {
  if (reason === 'BARCODE_CONFLICT') return t('Barcode conflict', 'Conflit de code-barres')
  return exact ? t('Exact match', 'Correspondance exacte') : t('Similar pack', 'Conditionnement proche')
}

function isCurrent(version: number) {
  return generation === version && dialog.value?.open === true
}

function clearInspection() {
  inspection.value = undefined
  inspecting.value = undefined
  inspectionError.value = ''
}

async function open(trigger?: HTMLElement) {
  const panel = dialog.value
  if (!panel || panel.open) return
  opener = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined)
  panel.showModal()
  await nextTick()
  if (!panel.open) return
  searchInput.value?.focus({ preventScroll: true })
  await search(0, true)
}

function close() {
  generation++
  dialog.value?.close()
  restoreFocus()
}

function restoreFocus() {
  if (dialog.value?.open) return
  opener?.focus({ preventScroll: true })
  opener = undefined
}

function markStale() {
  stale.value = true
  result.value = undefined
  preview.value = undefined
  clearInspection()
  void nextTick(() => staleHeading.value?.focus())
}

async function search(page = 0, submit = false) {
  const version = ++generation
  const priorRevision = page > 0 || !submit ? result.value?.datasetRevision : undefined
  if (submit) submitted.value = query.value.trim()
  busy.value = 'search'
  stale.value = false
  failure.value = ''
  result.value = undefined
  preview.value = undefined
  readingSuggestion.value = ''
  reviewedButton = undefined
  clearInspection()
  try {
    const data = await props.request<SuggestionPage>(suggestionSearch(submitted.value, page))
    if (!isCurrent(version)) return
    if (!data || !Array.isArray(data.items) || typeof data.hasMore !== 'boolean'
      || (data.datasetRevision !== null && typeof data.datasetRevision !== 'string')) {
      throw new Error('Invalid suggestion page')
    }
    if (priorRevision && data.datasetRevision !== priorRevision) {
      markStale()
      return
    }
    result.value = data
  } catch (error) {
    if (!isCurrent(version)) return
    if (isStaleSuggestion(error)) markStale()
    else if (error instanceof AdminRequestError && error.status === 404) {
      result.value = { datasetRevision: null, items: [], page: 0, limit: 0, hasMore: false }
    } else failure.value = libraryError(error, t('Suggestions could not be loaded.', 'Impossible de charger les suggestions.'))
  } finally {
    if (isCurrent(version)) {
      busy.value = undefined
      if (!submit && !stale.value) {
        await nextTick()
        if (isCurrent(version)) resultsRegion.value?.focus()
      }
    }
  }
}

async function review(row: SuggestionResult, trigger: HTMLButtonElement) {
  const revision = result.value?.datasetRevision
  if (!revision || readingSuggestion.value === row.suggestion.id) return
  const version = ++generation
  busy.value = 'preview'
  reviewedButton = trigger
  readingSuggestion.value = row.suggestion.id
  failure.value = ''
  preview.value = undefined
  clearInspection()
  try {
    const data = await props.request<SuggestionSelection>(suggestionDetailPath(row.suggestion.id, revision))
    if (!isCurrent(version)) return
    if (!data || data.datasetRevision !== revision || data.item?.suggestion?.id !== row.suggestion.id) {
      markStale()
      return
    }
    preview.value = data
    busy.value = undefined
    await nextTick()
    if (isCurrent(version)) previewHeading.value?.focus()
  } catch (error) {
    if (!isCurrent(version)) return
    if (isStaleSuggestion(error)) markStale()
    else {
      failure.value = libraryError(error, t('This suggestion could not be opened.', 'Impossible d’ouvrir cette suggestion.'))
      readingSuggestion.value = ''
      await nextTick()
      if (isCurrent(version)) trigger.focus()
    }
  } finally {
    if (isCurrent(version)) {
      readingSuggestion.value = ''
      busy.value = undefined
    }
  }
}

async function backToResults() {
  preview.value = undefined
  clearInspection()
  await nextTick()
  reviewedButton?.focus()
}

async function inspect(match: Match) {
  const version = ++generation
  busy.value = 'inspect'
  clearInspection()
  inspecting.value = match
  await nextTick()
  if (!isCurrent(version)) return
  inspectionHeading.value?.focus()
  try {
    const data = await props.request<unknown>(packPath(match.id))
    if (isCurrent(version)) inspection.value = libraryPack(data, match.id)
  } catch (error) {
    if (isCurrent(version)) inspectionError.value = libraryError(error,
      t('This library item could not be opened.', 'Impossible d’ouvrir cet article de la bibliothèque.'))
  } finally {
    if (isCurrent(version)) busy.value = undefined
  }
}

function select() {
  if (!preview.value || busy.value || stale.value) return
  const selected = preview.value
  close()
  emit('selected', selected)
}

defineExpose({ open, close })
</script>

<template>
  <dialog id="product-library-suggestions" ref="dialog" class="suggestion-picker"
    :aria-labelledby="titleId" @close="restoreFocus" @cancel.prevent="close" @keydown.stop>
    <header class="suggestion-header">
      <div class="suggestion-title">
        <div>
          <h2 :id="titleId">{{ t('Use a suggestion', 'Utiliser une suggestion') }}</h2>
          <p>{{ t('Compare the packaging with the item you have before choosing a suggestion.',
            'Comparez le conditionnement avec l’article que vous avez en main avant de choisir une suggestion.') }}</p>
        </div>
        <button type="button" class="secondary suggestion-close" @click="close"
          :aria-label="t('Close suggestions', 'Fermer les suggestions')">
          <AdminIcon name="close" :size="18" />
        </button>
      </div>
      <form class="suggestion-search" @submit.prevent="search(0, true)">
        <label class="search-field">
          <AdminIcon name="search" :size="17" />
          <input ref="searchInput" v-model="query" type="search" maxlength="120" autocomplete="off" autofocus
            :aria-label="t('Name, brand or barcode', 'Nom, marque ou code-barres')"
            :placeholder="t('Name, brand or barcode', 'Nom, marque ou code-barres')" />
        </label>
        <button type="submit" class="primary">{{ t('Search', 'Rechercher') }}</button>
      </form>
    </header>
    <div v-if="stale" class="suggestion-message" role="alert">
      <h3 ref="staleHeading" tabindex="-1">{{ t('The suggestions have changed', 'Les suggestions ont changé') }}</h3>
      <p>{{ t('Refresh the results and review the current packaging before selecting it.',
        'Actualisez les résultats et revérifiez le conditionnement avant de le sélectionner.') }}</p>
      <button type="button" class="secondary" @click="search(0, true)">
        {{ t('Refresh suggestions', 'Actualiser les suggestions') }}
      </button>
    </div>
    <div v-else class="suggestion-content" :class="{ 'suggestion-show-preview': candidate, 'suggestion-no-results': !result?.items.length }">
      <section ref="resultsRegion" class="suggestion-results" tabindex="-1"
        :aria-label="t('Search results', 'Résultats de recherche')" :aria-busy="busy === 'search'">
        <p v-if="busy === 'search'" class="suggestion-message" role="status">{{ t('Loading suggestions…', 'Chargement des suggestions…') }}</p>
        <p v-if="result?.items.length" class="sr-only" role="status">{{ t(
          result.items.length === 1 ? 'One suggestion on this page' : `${result.items.length} suggestions on this page`,
          result.items.length === 1 ? 'Une suggestion sur cette page' : `${result.items.length} suggestions sur cette page`,
        ) }}</p>
        <p v-if="failure" class="error-text suggestion-message" role="alert">{{ failure }}</p>
        <div v-if="result && !result.items.length && !busy" class="suggestion-message" role="status">
          <h3>{{ result.datasetRevision ? t('No suggestions found', 'Aucune suggestion trouvée')
            : t('Suggestions unavailable', 'Suggestions indisponibles') }}</h3>
          <p>{{ result.datasetRevision
            ? t('Try a different name, brand or complete barcode.', 'Essayez un autre nom, une autre marque ou un code-barres complet.')
            : t('You can still enter the product manually.', 'Vous pouvez toujours saisir l’article manuellement.') }}</p>
        </div>
        <ul v-if="result?.items.length" class="suggestion-list">
          <li v-for="row in result.items" :key="row.suggestion.id" class="suggestion-row"
            :class="{ 'suggestion-row-selected': candidate?.id === row.suggestion.id }">
            <div class="suggestion-row-heading">
              <div>
                <h3>{{ title(row.suggestion) }}</h3>
                <p>{{ brand(row.suggestion) }}</p>
              </div>
              <button type="button" class="secondary"
                :aria-label="t(`Review ${title(row.suggestion)}`, `Vérifier ${title(row.suggestion)}`)"
                :aria-current="candidate?.id === row.suggestion.id || undefined"
                :aria-busy="readingSuggestion === row.suggestion.id" @click="review(row, $event.currentTarget as HTMLButtonElement)">
                {{ t('Review', 'Vérifier') }}
              </button>
            </div>
            <dl class="suggestion-facts">
              <div><dt>{{ t('Net per unit', 'Contenu net par article') }}</dt><dd>{{ amount(row.suggestion.netQuantity, row.suggestion.netUnit) }}</dd></div>
              <div><dt>{{ t('Material', 'Matière') }}</dt><dd>{{ material(row.suggestion.packagingMaterial) }}</dd></div>
              <div><dt>{{ t('Sold together', 'Vendu ensemble') }}</dt><dd>{{ count(row.suggestion.packCount) }}</dd></div>
            </dl>
            <div class="suggestion-badges">
              <span class="status-pill" :class="row.suggestion.completeness === 'COMPLETE' ? 'positive' : 'warning'">{{ completeness(row.suggestion) }}</span>
              <span v-if="row.matches.exact" class="status-pill neutral">{{ t('Exact match in library', 'Correspondance exacte dans la bibliothèque') }}</span>
              <span v-else-if="row.matches.near.length" class="status-pill neutral">{{ t('Library matches to review', 'Correspondances à vérifier') }}</span>
            </div>
          </li>
        </ul>
        <nav v-if="result?.datasetRevision && (result.page > 0 || result.hasMore)" class="suggestion-pages"
          :aria-label="t('Suggestion pages', 'Pages de suggestions')">
          <button type="button" class="secondary" :disabled="result.page <= 0" @click="search(result.page - 1)">
            {{ t('Previous', 'Précédent') }}
          </button>
          <span>{{ t(`Page ${result.page + 1}`, `Page ${result.page + 1}`) }}</span>
          <button type="button" class="secondary" :disabled="!result.hasMore" @click="search(result.page + 1)">
            {{ t('Next', 'Suivant') }}
          </button>
        </nav>
      </section>
      <section v-if="result?.items.length" class="suggestion-preview"
        :class="{ 'suggestion-preview-empty': !candidate && busy !== 'preview' }" :aria-busy="busy === 'preview'">
        <div v-if="busy === 'preview'" class="suggestion-message" role="status">
          {{ t('Loading the packaging details…', 'Chargement des détails du conditionnement…') }}
        </div>
        <template v-else-if="candidate">
          <div class="suggestion-preview-main">
            <button type="button" class="text-button suggestion-mobile-back" @click="backToResults">{{ t('Back to results', 'Retour aux résultats') }}</button>
            <h3 ref="previewHeading" tabindex="-1">{{ t('Review the packaging', 'Vérifier le conditionnement') }}</h3>
            <p class="suggestion-product-title">{{ title(candidate) }}</p>
            <p>{{ brand(candidate) }}<template v-if="candidate.category"> · {{ catalogCategoryTitle(candidate.category) }}</template></p>
            <dl class="suggestion-facts suggestion-preview-facts">
              <div><dt>{{ t('Packaging', 'Emballage') }}</dt><dd>{{ candidate.packType ? packFormLabel(candidate.packType) : t('To check', 'À vérifier') }}</dd></div>
              <div><dt>{{ t('Material', 'Matière') }}</dt><dd>{{ material(candidate.packagingMaterial) }}</dd></div>
              <div><dt>{{ t('Net per unit', 'Contenu net par article') }}</dt><dd>{{ amount(candidate.netQuantity, candidate.netUnit) }}</dd></div>
              <div><dt>{{ t('Sold together', 'Vendu ensemble') }}</dt><dd>{{ count(candidate.packCount) }}</dd></div>
              <div v-if="candidate.variant"><dt>{{ t('Variant', 'Variante') }}</dt><dd>{{ candidate.variant }}</dd></div>
              <div v-if="candidate.barcode">
                <dt>{{ candidate.barcode.level === 'OUTER_PACK' ? t('Outer pack GTIN', 'GTIN du lot vendu') : t('Item GTIN', 'GTIN de l’article') }}</dt>
                <dd><code>{{ candidate.barcode.value }}</code></dd>
              </div>
            </dl>
            <div class="suggestion-evidence">
              <p><strong>{{ completeness(candidate) }}</strong> · {{ evidence(candidate) }}</p>
              <p v-if="candidate.conflictingFields.length">{{ t('Compare the label. Some fields conflict and need manual review.',
                'Comparez l’étiquette. Certains champs se contredisent et doivent être vérifiés manuellement.') }}</p>
              <p v-else-if="candidate.missingFields.length">{{ t('Check the label for any missing values before publication.',
                'Relevez les valeurs manquantes sur l’étiquette avant la publication.') }}</p>
              <button v-if="help" type="button" class="text-button"
                @click="help('pack', $event.currentTarget as HTMLButtonElement)">
                <AdminIcon name="help" :size="15" /> {{ t('Packaging help', 'Aide sur le conditionnement') }}
              </button>
            </div>
            <div v-if="matches.length" class="suggestion-matches">
              <h4>{{ t('Existing library items', 'Articles de la bibliothèque') }}</h4>
              <ul>
                <li v-for="{ match, exact } in matches" :key="match.id">
                  <div><strong>{{ match.name }}</strong><span>{{ matchLabel(match.reason, exact) }} · {{ packStateLabel(match.status) }}</span></div>
                  <a class="text-button" :href="`#${inspectionId}`" :title="match.name" @click.prevent="inspect(match)">
                    {{ t('View item', 'Voir la fiche') }} <AdminIcon name="arrow_forward" :size="14" />
                  </a>
                </li>
              </ul>
            </div>
            <section v-if="inspecting" :id="inspectionId" class="suggestion-inspection" :aria-busy="busy === 'inspect'">
              <h4 ref="inspectionHeading" tabindex="-1">{{ inspection ? packTitle(inspection) : inspecting.name }}</h4>
              <p v-if="busy === 'inspect'" role="status">{{ t('Loading the existing item…', 'Chargement de l’article existant…') }}</p>
              <p v-if="inspectionError" role="alert" class="error-text">{{ inspectionError }}</p>
              <template v-else-if="inspection">
                <p>{{ packStateLabel(inspection.status) }}<template v-if="inspection.brand"> · {{ inspection.brand }}</template></p>
                <dl class="suggestion-facts suggestion-preview-facts">
                  <div><dt>{{ t('Packaging', 'Emballage') }}</dt><dd>{{ inspection.packType ? packFormLabel(inspection.packType) : t('To check', 'À vérifier') }}</dd></div>
                  <div><dt>{{ t('Net per unit', 'Contenu net par article') }}</dt><dd>{{ amount(inspection.netQuantity, inspection.netUnit) }}</dd></div>
                  <div><dt>{{ t('Sold together', 'Vendu ensemble') }}</dt><dd>{{ count(inspection.packCount) }}</dd></div>
                  <div v-if="inspection.variant"><dt>{{ t('Variant', 'Variante') }}</dt><dd>{{ inspection.variant }}</dd></div>
                  <div v-if="inspection.barcode"><dt>{{ t('Barcode', 'Code-barres') }}</dt><dd><code>{{ inspection.barcode }}</code></dd></div>
                </dl>
              </template>
            </section>
          </div>
          <footer class="suggestion-actions">
            <button type="button" class="primary" :disabled="!!busy" @click="select">
              {{ t('Use this suggestion', 'Utiliser cette suggestion') }}
            </button>
          </footer>
        </template>
        <div v-else class="suggestion-message suggestion-placeholder">
          <AdminIcon name="inventory_2" :size="28" />
          <h3>{{ t('Review a result', 'Vérifier un résultat') }}</h3>
          <p>{{ t('Open a suggestion to check the pack size, material and any similar library items.',
            'Ouvrez une suggestion pour vérifier la contenance, la matière et les articles proches dans la bibliothèque.') }}</p>
        </div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.suggestion-picker {
  width: min(66rem, calc(100% - 2rem));
  max-width: none;
  max-height: 89dvh;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: .75rem;
  background: var(--paper);
  color: var(--ink);
  box-shadow: var(--shadow-md);
}
.suggestion-picker[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); overflow: hidden; }
.suggestion-picker::backdrop { background: rgb(25 24 20 / 50%); }
.suggestion-header { display: grid; gap: .9rem; padding: 1.15rem 1.35rem; background: var(--surface); border-bottom: 1px solid var(--line); }
.suggestion-title, .suggestion-search, .suggestion-row-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: .9rem; }
.suggestion-title h2 { margin: 0; font-size: 1.32rem; }
.suggestion-title p, .suggestion-preview p, .suggestion-message p, .suggestion-row p { margin: .2rem 0 0; color: var(--muted); line-height: 1.5; }
.suggestion-close { flex: 0 0 auto; padding: .5rem; }
.suggestion-search { justify-content: flex-start; gap: .55rem; }
.suggestion-search .search-field { margin: 0; min-width: 0; max-width: none; flex: 1 1 0; }
.suggestion-search input { width: 100%; }
.suggestion-content { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr); min-height: 0; }
.suggestion-no-results { grid-template-columns: 1fr; }
.suggestion-results, .suggestion-preview { min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.suggestion-results { padding: .9rem; min-height: min(32rem, 63dvh); }
.suggestion-no-results .suggestion-results { min-height: 0; }
.suggestion-list, .suggestion-matches ul { display: grid; gap: .65rem; padding: 0; margin: 0; list-style: none; }
.suggestion-row { display: grid; gap: .7rem; border: 1px solid var(--line); border-radius: .55rem; padding: .8rem; background: var(--surface); overflow-wrap: anywhere; }
.suggestion-row-selected { border-color: var(--green); box-shadow: inset 3px 0 0 var(--green); }
.suggestion-row h3, .suggestion-preview h3, .suggestion-message h3 { margin: 0; font-size: 1rem; }
.suggestion-row-heading button { flex-shrink: 0; }
.suggestion-facts { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem .75rem; }
.suggestion-facts > div { display: block; min-width: 0; padding: 0; border: 0; }
.suggestion-facts dt { font-size: .75rem; color: var(--muted); }
.suggestion-facts dd { margin: .18rem 0 0; color: var(--ink); font-weight: 600; overflow-wrap: anywhere; }
.suggestion-badges { display: flex; flex-wrap: wrap; gap: .35rem; }
.suggestion-pages { display: flex; align-items: center; justify-content: space-between; gap: .45rem; margin-block-start: .7rem; }
.suggestion-preview { border-inline-start: 1px solid var(--line); background: var(--surface); }
.suggestion-preview-main { padding: 1rem 1.15rem; overflow-wrap: anywhere; }
.suggestion-mobile-back { display: none; }
.suggestion-preview .suggestion-product-title { color: var(--ink); margin-block-start: .5rem; font-size: 1.15rem; font-weight: 680; }
.suggestion-preview-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-block: .7rem; }
.suggestion-preview-facts > div { background: var(--surface-soft); border-radius: .4rem; padding: .45rem .55rem; }
.suggestion-evidence { display: grid; gap: .25rem; padding-block: .45rem; }
.suggestion-evidence button { justify-self: start; padding-inline: 0; text-align: start; }
.suggestion-matches h4, .suggestion-inspection h4 { margin: 0 0 .45rem; font-size: .93rem; }
.suggestion-matches li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .35rem .65rem; border-top: 1px solid var(--line); padding-block-start: .5rem; }
.suggestion-matches li span { display: block; color: var(--muted); font-size: .8rem; }
.suggestion-matches a { display: inline-flex; align-items: center; gap: .2rem; }
.suggestion-inspection { margin-block-start: .8rem; border: 1px solid var(--line); border-radius: .4rem; padding: .65rem; }
.suggestion-actions { position: sticky; bottom: 0; display: flex; justify-content: end; padding: .7rem 1.15rem; background: var(--surface); border-top: 1px solid var(--line); }
.suggestion-message { padding: .9rem 1.1rem; }
.suggestion-message > button { margin-block-start: .65rem; }
.suggestion-placeholder { display: grid; align-content: center; justify-items: start; gap: .35rem; min-height: min(15rem, 45dvh); }
.suggestion-placeholder :deep(.admin-icon) { color: var(--green); }
@media (max-width: 740px) {
  .suggestion-picker { width: calc(100% - .8rem); max-height: 95dvh; }
  .suggestion-content { grid-template-columns: 1fr; overflow-y: auto; }
  .suggestion-results, .suggestion-preview { overflow-y: visible; min-height: auto; }
  .suggestion-preview { border-inline-start: 0; border-top: 1px solid var(--line); }
  .suggestion-show-preview .suggestion-results, .suggestion-preview-empty { display: none; }
  .suggestion-mobile-back { display: inline-flex; margin-block-end: .45rem; }
  .suggestion-header, .suggestion-preview-main { padding: .8rem; }
  .suggestion-actions { padding: .65rem .8rem; }
}
@media (pointer: coarse) {
  .suggestion-picker button, .suggestion-picker input, .suggestion-picker a { min-height: 44px; }
}
</style>
