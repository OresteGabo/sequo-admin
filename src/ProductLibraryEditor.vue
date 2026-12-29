<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, provide, ref, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CopyableReference from './CopyableReference.vue'
import ProductLibraryField from './ProductLibraryField.vue'
import GroceryDeliveryNotice from './GroceryDeliveryNotice.vue'
import ProductLibrarySuggestionBrand from './ProductLibrarySuggestionBrand.vue'
import ProductLibrarySuggestionEvidence from './ProductLibrarySuggestionEvidence.vue'
import ProductLibrarySuggestionPicker from './ProductLibrarySuggestionPicker.vue'
import {
  draftFromSuggestion, draftPublicationRequirements, isStaleSuggestion, isSuggestionBrandConflict, suggestionBrand,
  suggestionBrandMatchesPath, type SuggestionBrandCandidate, type SuggestionBrandMatches, type SuggestionSelection,
} from './adminProductSuggestions'
import { catalogCategoryOptionLabel, catalogCategoryTitle } from './adminCatalog'
import type { AdminControlRequest } from './adminControls'
import { AdminDisplayError, AdminRequestError, isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { packFieldHelpOpener, type PackHelpTopic } from './productLibraryFieldHelp'
import {
  displayPackSummary, libraryAliases, libraryBrandWrite, libraryError, libraryPack, libraryPage, packagedBrandsPath, packagedItemsPath, packBrand, packDraft, packFormLabel,
  packForms, packPath, packSearch, packStateLabel, packTitle, packUnits, packWrite, publishRequirement, unitLabel,
  type LibraryBrand, type LibraryCategory, type LibraryFamily, type LibraryPack, type PackFormDraft, type PackImage,
} from './adminPackagedItems'

const props = defineProps<{
  item: LibraryPack | null
  seed?: Partial<PackFormDraft>
  request: AdminControlRequest
  requestPhoto: (path: string) => Promise<Blob>
  categories: LibraryCategory[]
  families: LibraryFamily[]
  brands: LibraryBrand[]
  moreBrands: boolean
  canEdit: boolean
  canPublish: boolean
}>()
const emit = defineEmits<{
  close: []; saved: [item: LibraryPack]; loadMoreBrands: []
  familyCreated: [family: LibraryFamily]; brandCreated: [brand: LibraryBrand]
  categoryGuide: [trigger: HTMLButtonElement]
  fieldHelp: [trigger: HTMLButtonElement, topic: PackHelpTopic]
}>()
provide(packFieldHelpOpener, (topic, trigger) => emit('fieldHelp', trigger, topic))
const item = ref(props.item)
const draft = ref({ ...packDraft(props.item ?? undefined), ...props.seed })
const suggestionPicker = ref<InstanceType<typeof ProductLibrarySuggestionPicker>>()
const suggestion = ref<{ selection: SuggestionSelection; baseline: PackFormDraft } | null>(null)
const suggestionReview = ref(false)
const suggestionStale = ref(false)
const blankDraft = packDraft()
const draftKeys = Object.keys(blankDraft) as (keyof PackFormDraft)[]
const suggestionFilled = computed(() => {
  const baseline = suggestion.value?.baseline
  return baseline ? draftKeys.filter(key => baseline[key] !== blankDraft[key]) : []
})
const suggestionEdited = computed(() => {
  const baseline = suggestion.value?.baseline
  return baseline ? draftKeys.filter(key => draft.value[key] !== baseline[key]) : []
})
const sourceSuggestion = computed(() => suggestion.value?.selection.item.suggestion)
const confirmedSourceBrand = computed(() => sourceSuggestion.value ? suggestionBrand(sourceSuggestion.value) : null)
const draftRequirements = computed(() => draftPublicationRequirements(draft.value))
type Section = 'identity' | 'pack' | 'photos' | 'publishing'
type PhotoPurpose = 'cover' | 'detail'

const section = ref<Section>('identity')
const sections = computed(() => [
  { id: 'identity' as const, label: t('Identity', 'Identité') },
  { id: 'pack' as const, label: t('Pack & category', 'Conditionnement et catégorie') },
  { id: 'photos' as const, label: t('Photos', 'Photos') },
  { id: 'publishing' as const, label: t('Publishing', 'Publication') },
])
const stepIndex = computed(() => sections.value.findIndex(step => step.id === section.value))
const previousStep = computed(() => sections.value[stepIndex.value - 1])
const nextStep = computed(() => sections.value[stepIndex.value + 1])
const panelHeading = ref<HTMLElement>()
const confirmationHeading = ref<HTMLElement>()
const correctionInput = ref<HTMLInputElement>()
const saveFormId = useId()
const barcodeHintId = useId()
const weightHintId = useId()
const correctionExampleId = useId()
const lifecycleExampleId = useId()
const familyExampleId = useId()
const correctionReason = ref('')
const lifecycleReason = ref('')
const file = ref<{ content: File; purpose: PhotoPurpose } | null>(null)
const mediaSource = ref('')
const exactPhoto = ref(false)
const confirmationOpen = ref<'publish' | 'retire' | null>(null)
const replacementId = ref('')
const addingBrand = ref(false)
const createdBrand = ref<LibraryBrand>()
const reviewedBrand = ref<SuggestionBrandCandidate>()
const brandMatches = ref<SuggestionBrandCandidate[]>([])
const brandMatchBusy = ref(false)
const brandMatchFailed = ref(false)
const brandMatchMore = ref(false)
const brandDuplicate = ref(false)
const brandLookup = ref<{ name: string; aliases: string[] }>()
const exactBrandMatch = computed(() => brandMatches.value.some(brand => brand.reason !== 'SIMILAR'))
const brandInputReviewed = computed(() => {
  const lookup = brandLookup.value
  if (!lookup || lookup.name !== brandName.value.trim()) return false
  try {
    return JSON.stringify(lookup.aliases) === JSON.stringify(libraryAliases(brandAliases.value))
  } catch {
    return false
  }
})
const brandSubmitBlocked = computed(() => brandMatchBusy.value || (brandInputReviewed.value &&
  (brandMatchFailed.value || exactBrandMatch.value || brandDuplicate.value)))
const showSuggestionBrandReview = computed(() => sourceSuggestion.value && (!draft.value.brandId || draft.value.unbranded) && editingExactPack.value)
let brandLookupVersion = 0
const brandPicker = ref<HTMLSelectElement>()
const brandNameInput = ref<HTMLInputElement>()
const brandName = ref('')
const brandAliases = ref('')
const brandFailure = ref('')
const pendingBrand = ref<ReturnType<typeof libraryBrandWrite> | null>(null)
const addingFamily = ref(false)
const newFamilyName = ref('')
const familyReason = ref('')
const pendingFamily = ref<{ name: string; category: string; aliases: string[]; idempotencyKey: string; reason: string } | null>(null)
const editingExactPack = computed(() => !item.value || item.value.status === 'DRAFT')
const brandMissing = computed(() => draft.value.brandId && !props.brands.some(brand => brand.id === draft.value.brandId))
const familyChoices = computed(() => props.families.filter(family => !draft.value.category || family.category === draft.value.category || family.id === draft.value.familyId))
const familyMissing = computed(() => draft.value.familyId && !props.families.some(family => family.id === draft.value.familyId))
const categoryMissing = computed(() => draft.value.category && !props.categories.some(category => category.key === draft.value.category))
const selectedCategory = computed({
  get: () => draft.value.category,
  set: (category: string) => {
    if (category === draft.value.category) return
    draft.value.category = category
    draft.value.familyId = ''
    draft.value.subcategory = ''
  },
})
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(packDraft(item.value ?? undefined)))
const liveSummary = computed(() => displayPackSummary(draft.value))
const saving = ref(false)
const failure = ref('')
const notice = ref('')
const conflicting = ref(false)
const previousVersion = ref<LibraryPack | null>(null)
const preview = ref<{ id: string; url: string } | null>(null)
const previewLoading = ref(false)
let previewVersion = 0
const comparisons = ref<LibraryPack[] | null>(null)
const comparing = ref(false)
const compareSelection = ref<LibraryPack | null>(null)

type Work = {
  path: string; method: 'POST' | 'PATCH'; body: unknown; keepDraft: boolean
  kind: 'save' | 'upload' | 'approve' | 'reorder' | 'remove' | 'publish' | 'retire'; itemId?: string
}
const pending = ref<Work | null>(null)
const locked = computed(() => saving.value || pending.value !== null || pendingFamily.value !== null || pendingBrand.value !== null)
const detailsReadOnly = computed(() => locked.value || !props.canEdit)
const classificationReadOnly = computed(() => detailsReadOnly.value || !editingExactPack.value)
const approvedImages = computed(() => item.value?.images.filter(image => image.status === 'APPROVED') ?? [])
const approvedCover = computed(() => approvedImages.value.find(image => image.cover))
const publicationReady = computed(() => item.value?.status === 'DRAFT' && !item.value.requirements.length && !dirty.value)
const categoryTitle = computed(() => {
  const key = draft.value.category
  return key ? catalogCategoryTitle(key, props.categories.find(category => category.key === key)?.title) : ''
})
const brandTitle = computed(() => {
  if (draft.value.unbranded) return t('Unbranded item', 'Article sans marque')
  const brandId = draft.value.brandId
  const matchedBrand = reviewedBrand.value
  return props.brands.find(brand => brand.id === brandId)?.name
    ?? (createdBrand.value?.id === brandId ? createdBrand.value.name : undefined)
    ?? (matchedBrand && matchedBrand.id === brandId ? matchedBrand.name : undefined)
    ?? (brandId && brandId === item.value?.brandId ? item.value.brand : '')
})
const familyTitle = computed(() => props.families.find(family => family.id === draft.value.familyId)?.name)
const pendingImageCount = computed(() => item.value?.images.filter(image => image.status === 'PENDING').length ?? 0)
const comparisonQuery = computed(() => draft.value.barcode.trim() || draft.value.name.trim() || draft.value.nameFr.trim())

watch(comparisonQuery, () => {
  comparisons.value = null
  compareSelection.value = null
})

function openSuggestions(event: MouseEvent) {
  suggestionPicker.value?.open(event.currentTarget as HTMLButtonElement)
}

function applySuggestion(selection: SuggestionSelection) {
  if (item.value || detailsReadOnly.value) return
  const baseline = suggestion.value?.baseline ?? blankDraft
  const next = draftFromSuggestion(selection, props.categories, props.families)
  const replacesEdits = draftKeys.some(key => draft.value[key] !== baseline[key] && draft.value[key] !== next[key])
    || (addingBrand.value && Boolean(brandName.value.trim() || brandAliases.value.trim()))
    || (addingFamily.value && Boolean(newFamilyName.value.trim() || familyReason.value.trim()))
  if (replacesEdits && !window.confirm(t(
    'Replace your current entries with this suggestion? Any edits being replaced will be lost.',
    'Remplacer la saisie actuelle par cette suggestion ? Les modifications remplacées seront perdues.',
  ))) return
  suggestion.value = { selection, baseline: next }
  draft.value = { ...next }
  suggestionReview.value = true
  suggestionStale.value = false
  clearBrandForm()
  resetBrandReview()
  reviewedBrand.value = undefined
  addingFamily.value = false
  newFamilyName.value = ''
  familyReason.value = ''
  failure.value = ''
  notice.value = t('Suggestion applied. Review the fields before saving.', 'Suggestion appliquée. Vérifiez les champs avant d’enregistrer.')
}

function keepManualDraft() {
  suggestion.value = null
  resetBrandReview()
  suggestionStale.value = false
  notice.value = t('Your current fields are ready for manual review.', 'Vos champs sont conservés pour une vérification manuelle.')
}

function selectStep(next: Section) {
  if (locked.value || next === section.value) return
  setPublicationConfirmation(null)
  section.value = next
  void nextTick(() => panelHeading.value?.focus())
}

function setPublicationConfirmation(action: 'publish' | 'retire' | null) {
  if (confirmationOpen.value !== action) {
    confirmationOpen.value = action
    lifecycleReason.value = ''
    replacementId.value = ''
  }
  if (action) void nextTick(() => confirmationHeading.value?.focus())
}

function closeEditor() {
  if (locked.value) return
  if ((dirty.value || file.value) && !window.confirm(t('Leave without saving these changes?', 'Quitter sans enregistrer ces modifications ?'))) return
  emit('close')
}

function stagePhoto(photo: File | undefined, purpose: PhotoPurpose) {
  if (!photo || !item.value || !props.canEdit || locked.value || conflicting.value) return
  if (photo.type !== 'image/jpeg' || !/\.jpe?g$/i.test(photo.name) || photo.size < 1 || photo.size > 8 * 1024 * 1024) {
    file.value = null
    failure.value = new AdminDisplayError('Choose a JPEG up to 8 MiB.', 'Choisissez une image JPEG de 8 Mio maximum.').displayMessage()
    return
  }
  failure.value = ''
  file.value = { content: photo, purpose }
}

function choosePhoto(event: Event, purpose: PhotoPurpose) {
  const input = event.target as HTMLInputElement
  stagePhoto(input.files?.[0], purpose)
  input.value = ''
}

function dropPhoto(event: DragEvent) {
  stagePhoto(event.dataTransfer?.files[0], 'cover')
}

function clearPreview() {
  previewVersion++
  if (preview.value) URL.revokeObjectURL(preview.value.url)
  preview.value = null
  exactPhoto.value = false
  previewLoading.value = false
}

onBeforeUnmount(() => {
  brandLookupVersion++
  clearPreview()
})

async function viewPhoto(image: PackImage) {
  const current = item.value
  if (!current) return
  clearPreview()
  const version = previewVersion
  previewLoading.value = true
  failure.value = ''
  try {
    const photo = await props.requestPhoto(packPath(current.id, `/images/${encodeURIComponent(image.id)}`))
    if (version === previewVersion) preview.value = { id: image.id, url: URL.createObjectURL(photo) }
  } catch (error) {
    if (version === previewVersion) failure.value = libraryError(error, t('The photo could not be loaded.', 'Impossible de charger la photo.'))
  } finally {
    if (version === previewVersion) previewLoading.value = false
  }
}

async function comparePacks() {
  const query = comparisonQuery.value
  if (query.length < 2) {
    failure.value = t('Enter a product name or barcode to compare existing packs.', 'Saisissez un nom ou un code-barres pour comparer les articles existants.')
    return
  }
  failure.value = ''
  comparing.value = true
  compareSelection.value = null
  try {
    const response = await props.request<unknown>(packSearch({ query, category: '', status: '', brandId: '', missingCover: false, page: 0 }, 10))
    if (comparisonQuery.value === query) {
      comparisons.value = libraryPage<LibraryPack>(response, 0, 10).items
        .map(value => libraryPack(value)).filter(value => value.id !== item.value?.id)
    }
  } catch (error) {
    failure.value = libraryError(error, t('Existing packs could not be checked.', 'Impossible de vérifier les articles existants.'))
  } finally {
    comparing.value = false
  }
}

async function perform(operation: Work) {
  pending.value = operation
  saving.value = true
  failure.value = ''
  notice.value = ''
  try {
    const response = await props.request<unknown>(operation.path, true, operation.method, operation.body)
    const next = libraryPack(response, operation.itemId)
    item.value = next
    if (!operation.keepDraft) draft.value = packDraft(next)
    if (operation.kind === 'save') correctionReason.value = ''
    suggestionStale.value = false
    if (operation.kind === 'upload') file.value = null
    if (operation.kind === 'remove') clearPreview()
    pending.value = null
    previousVersion.value = null
    conflicting.value = false
    setPublicationConfirmation(null)
    notice.value = operation.kind === 'publish' ? t('Article published in the Product Library.', 'Article publié dans la bibliothèque de produits.')
      : operation.kind === 'retire' ? t('Article retired from new selection.', 'Article retiré de la sélection pour les nouvelles offres.')
      : operation.kind === 'save' && operation.method === 'POST' && suggestionReview.value
        ? t('Draft saved. Add and approve a cover before publishing.', 'Brouillon enregistré. Ajoutez et approuvez une couverture avant de publier.')
        : t('Changes saved.', 'Modifications enregistrées.')
    emit('saved', next)
  } catch (error) {
    if (!isTemporaryAdminFailure(error)) pending.value = null
    if (!item.value && isStaleSuggestion(error)) {
      suggestionStale.value = true
    } else {
      failure.value = libraryError(error, t('The change could not be confirmed.', 'La modification n’a pas pu être confirmée.'))
      conflicting.value = error instanceof AdminRequestError && (error.status === 412 || error.code?.includes('stale') === true)
    }
  } finally {
    saving.value = false
  }
}

async function reviewLatest() {
  const current = item.value
  if (!current) return
  saving.value = true
  try {
    const received = libraryPack(await props.request<unknown>(packPath(current.id)), current.id)
    item.value = received
    previousVersion.value = received
    conflicting.value = false
    pending.value = null
    setPublicationConfirmation(null)
    failure.value = ''
    notice.value = ''
    emit('saved', received)
  } catch (error) {
    failure.value = libraryError(error, t('The latest version could not be loaded.', 'Impossible de charger la dernière version.'))
  } finally {
    saving.value = false
  }
}

function saveDraft() {
  const current = item.value
  if (!props.canEdit || locked.value || conflicting.value || (current && !dirty.value)) return
  if (!current && suggestionReview.value) {
    if (section.value !== 'publishing' || suggestionStale.value) return
    if (!draft.value.name.trim() && !draft.value.nameFr.trim()) {
      failure.value = t('Enter a product title to save the draft.', 'Saisissez un nom de produit pour enregistrer le brouillon.')
      selectStep('identity')
      return
    }
  }
  if (current && !correctionReason.value.trim()) {
    failure.value = t('Enter a reason for this correction.', 'Saisissez un motif pour cette correction.')
    correctionInput.value?.focus()
    return
  }
  try {
    const activeSuggestion = current ? undefined : suggestion.value?.selection
    const body = packWrite(draft.value, crypto.randomUUID(),
      current ? { reason: correctionReason.value, revision: current.revision } : undefined)
    void perform({ path: current ? packPath(current.id) : packagedItemsPath,
      method: current ? 'PATCH' : 'POST',
      body: activeSuggestion ? { ...body, suggestion: {
        id: activeSuggestion.item.suggestion.id, datasetRevision: activeSuggestion.datasetRevision,
      } } : body,
      keepDraft: false, kind: 'save', itemId: current?.id })
  } catch (error) {
    failure.value = libraryError(error, t('Check the item details.', 'Vérifiez les données de l’article.'))
  }
}

function uploadPhoto() {
  const current = item.value
  const photo = file.value?.content
  if (!current || !photo || !props.canEdit || locked.value || conflicting.value || !mediaSource.value.trim()) return
  const body = new FormData()
  body.set('file', photo)
  body.set('expectedRevision', String(current.revision))
  body.set('idempotencyKey', crypto.randomUUID())
  body.set('reason', mediaSource.value.trim())
  void perform({ path: packPath(current.id, '/images'), method: 'POST', body, keepDraft: true, kind: 'upload', itemId: current.id })
}

function approvePhoto(image: PackImage, makeCover: boolean) {
  const current = item.value
  if (!current || !props.canPublish || locked.value || conflicting.value ||
    !exactPhoto.value || preview.value?.id !== image.id || !mediaSource.value.trim()) return
  void perform({ path: packPath(current.id, `/images/${encodeURIComponent(image.id)}/approve`), method: 'POST',
    body: { expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(), reason: mediaSource.value.trim(), makeCover },
    keepDraft: true, kind: 'approve', itemId: current.id })
}

function reorderPhoto(image: PackImage, direction: -1 | 1) {
  const current = item.value
  if (!current || !props.canPublish || locked.value || conflicting.value || !mediaSource.value.trim()) return
  const ids = approvedImages.value.map(value => value.id)
  const from = ids.indexOf(image.id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= ids.length) return
  ids.splice(to, 0, ...ids.splice(from, 1))
  void perform({ path: packPath(current.id, '/images/reorder'), method: 'POST',
    body: { imageIds: ids, expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(), reason: mediaSource.value.trim() },
    keepDraft: true, kind: 'reorder', itemId: current.id })
}

function removePhoto(image: PackImage) {
  const current = item.value
  if (!current || !props.canPublish || locked.value || conflicting.value || !mediaSource.value.trim()) return
  if (!window.confirm(t('Remove this photo from the packaged item?', 'Retirer cette photo de l’article emballé ?'))) return
  void perform({ path: packPath(current.id, `/images/${encodeURIComponent(image.id)}/remove`), method: 'POST',
    body: { expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(), reason: mediaSource.value.trim() },
    keepDraft: true, kind: 'remove', itemId: current.id })
}

function clearBrandForm() {
  addingBrand.value = false
  brandName.value = ''
  brandAliases.value = ''
  brandFailure.value = ''
}

function resetBrandReview() {
  brandLookupVersion++
  brandMatches.value = []
  brandMatchBusy.value = false
  brandMatchFailed.value = false
  brandMatchMore.value = false
  brandDuplicate.value = false
  brandLookup.value = undefined
  const source = sourceSuggestion.value?.brand
  if (source && props.canEdit) void lookupBrandMatches(source.name, source.aliases)
}

async function lookupBrandMatches(name: string, aliases: string[]) {
  if (!props.canEdit) return false
  const version = ++brandLookupVersion
  brandLookup.value = { name, aliases }
  brandMatchBusy.value = true
  brandMatchFailed.value = false
  brandMatches.value = []
  brandMatchMore.value = false
  try {
    const result = await props.request<SuggestionBrandMatches>(suggestionBrandMatchesPath(name, aliases))
    if (version !== brandLookupVersion) return false
    if (!result || !Array.isArray(result.items) || typeof result.hasMore !== 'boolean') {
      throw new Error('Invalid brand matches')
    }
    brandMatches.value = result.items
    brandMatchMore.value = result.hasMore
    return true
  } catch {
    if (version === brandLookupVersion) brandMatchFailed.value = true
    return false
  } finally {
    if (version === brandLookupVersion) brandMatchBusy.value = false
  }
}

function retryBrandMatches() {
  const lookup = brandLookup.value
  if (lookup) void lookupBrandMatches(lookup.name, lookup.aliases)
}

function chooseSuggestedBrand(brand: SuggestionBrandCandidate) {
  if (classificationReadOnly.value || draft.value.unbranded) return
  reviewedBrand.value = brand
  draft.value.brandId = brand.id
  brandDuplicate.value = false
  clearBrandForm()
  void nextTick(() => brandPicker.value?.focus())
}

function openBrandCreation(fromSuggestion = false) {
  if (classificationReadOnly.value || draft.value.unbranded) return
  if (fromSuggestion && (brandMatchBusy.value || brandMatchFailed.value || exactBrandMatch.value || brandDuplicate.value)) return
  const confirmedBrand = fromSuggestion ? confirmedSourceBrand.value : null
  if (!addingBrand.value && confirmedBrand) {
    brandName.value = confirmedBrand.name
    brandAliases.value = confirmedBrand.aliases.join('\n')
  }
  addingBrand.value = true
  void nextTick(() => brandNameInput.value?.focus())
}

function chooseBrand(event: Event) {
  const selector = event.target as HTMLSelectElement
  if (selector.value === '+new') {
    selector.value = draft.value.brandId
    openBrandCreation()
  } else {
    draft.value.brandId = selector.value
    clearBrandForm()
  }
}

function cancelBrandCreation() {
  clearBrandForm()
  if (suggestion.value && !brandDuplicate.value) resetBrandReview()
  void nextTick(() => brandPicker.value?.focus())
}

async function submitBrand() {
  if (classificationReadOnly.value || !editingExactPack.value || draft.value.unbranded ||
      brandSubmitBlocked.value || !brandName.value.trim()) return
  try {
    const body = libraryBrandWrite(brandName.value, brandAliases.value, crypto.randomUUID())
    if (suggestion.value && !brandInputReviewed.value) {
      brandFailure.value = ''
      brandDuplicate.value = false
      if (!await lookupBrandMatches(body.name, body.aliases) || !addingBrand.value ||
          section.value !== 'identity' || brandMatches.value.length) return
    }
    void createBrand(body)
  } catch (error) {
    brandFailure.value = libraryError(error, t('Check the brand details.', 'Vérifiez les données de la marque.'))
  }
}

async function createBrand(body: NonNullable<typeof pendingBrand.value>) {
  if (!props.canEdit || saving.value) return
  pendingBrand.value = body
  saving.value = true
  brandFailure.value = ''
  notice.value = ''
  try {
    const brand = await props.request<LibraryBrand | null>(packagedBrandsPath, true, 'POST', body)
    if (!brand || typeof brand.id !== 'string' || !brand.id || typeof brand.name !== 'string' ||
        !brand.name || !Array.isArray(brand.aliases) || !Number.isSafeInteger(brand.revision)) {
      brandFailure.value = t('The saved brand could not be read. Retry the same creation request.',
        'La marque enregistrée est illisible. Relancez la même demande de création.')
      return
    }
    createdBrand.value = brand
    emit('brandCreated', brand)
    draft.value.brandId = brand.id
    pendingBrand.value = null
    clearBrandForm()
    notice.value = t('Brand created and selected.', 'Marque créée et sélectionnée.')
    void nextTick(() => brandPicker.value?.focus())
  } catch (error) {
    if (!isTemporaryAdminFailure(error)) pendingBrand.value = null
    if (suggestion.value && isSuggestionBrandConflict(error)) {
      brandDuplicate.value = true
      void lookupBrandMatches(body.name, body.aliases)
    } else {
      brandFailure.value = libraryError(error, t('The brand could not be saved.', 'Impossible d’enregistrer la marque.'))
    }
  } finally {
    saving.value = false
  }
}

async function addFamily(replay = false) {
  if (!props.canEdit || saving.value || (!replay && (!newFamilyName.value.trim() || !draft.value.category || !familyReason.value.trim()))) return
  const body = replay ? pendingFamily.value : {
    name: newFamilyName.value.trim(), category: draft.value.category, aliases: [],
    idempotencyKey: crypto.randomUUID(), reason: familyReason.value.trim(),
  }
  if (!body) return
  pendingFamily.value = body
  saving.value = true
  failure.value = ''
  try {
    const family = await props.request<LibraryFamily>('/api/admin/web/catalog/packaged-families', true, 'POST', body)
    if (!family?.id || family.category !== body.category) throw new Error('Invalid family response')
    emit('familyCreated', family)
    draft.value.familyId = family.id
    pendingFamily.value = null
    addingFamily.value = false
    newFamilyName.value = ''
    familyReason.value = ''
    notice.value = t('Family created and selected.', 'Famille créée et sélectionnée.')
  } catch (error) {
    failure.value = libraryError(error, t('This family could not be saved.', 'Impossible d’enregistrer cette famille.'))
    if (!isTemporaryAdminFailure(error)) pendingFamily.value = null
  } finally {
    saving.value = false
  }
}

function changePublication(action: 'publish' | 'retire') {
  const current = item.value
  if (!current || !props.canPublish || locked.value || conflicting.value || dirty.value || !lifecycleReason.value.trim()) return
  if (action === 'publish' && (current.status !== 'DRAFT' || current.requirements.length)) return
  if (action === 'retire' && current.status === 'RETIRED') return
  void perform({ path: packPath(current.id, `/${action}`), method: 'POST',
    body: { expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(), reason: lifecycleReason.value.trim(),
      ...(action === 'retire' && replacementId.value.trim() ? { replacementItemId: replacementId.value.trim() } : {}) },
    keepDraft: true, kind: action, itemId: current.id })
}
</script>

<template>
  <div class="pack-editor">
    <header class="pack-editor-heading">
      <button type="button" class="text-button pack-back" :disabled="locked" @click="closeEditor">
        <AdminIcon name="arrow_forward" :size="14" class="pack-back-icon" />
        {{ t('Back to Product Library', 'Retour à la bibliothèque de produits') }}
      </button>
      <div class="pack-title-row">
        <div>
          <h1>{{ props.item ? packTitle(item ?? props.item) : t('New packaged item', 'Nouvel article emballé') }}</h1>
          <p class="subtle">
            {{ t('Step', 'Étape') }} {{ stepIndex + 1 }} {{ t('of', 'sur') }} {{ sections.length }} · {{ sections[stepIndex]?.label }}
          </p>
        </div>
        <div v-if="item" class="pack-item-status">
          <span class="pack-badge">{{ packStateLabel(item.status) }}</span>
          <CopyableReference :reference="item.id" :label="t('Copy item reference', 'Copier la référence de l’article')" plain />
        </div>
        <button v-else-if="canEdit" type="button" class="secondary pack-suggestion-trigger" aria-haspopup="dialog"
          :disabled="locked" @click="openSuggestions">
          <AdminIcon name="search" :size="16" /> {{ t('Use a suggestion', 'Utiliser une suggestion') }}
        </button>
      </div>
    </header>

    <ProductLibrarySuggestionPicker v-if="!item && canEdit" ref="suggestionPicker" :request="request" @selected="applySuggestion" />

    <nav class="pack-editor-tabs" :aria-label="t('Packaged item steps', 'Étapes de l’article emballé')">
      <button v-for="(entry, index) in sections" :key="entry.id" type="button" class="text-button"
        :aria-current="section === entry.id ? 'step' : undefined" :disabled="locked" @click="selectStep(entry.id)">
        <span class="pack-step-number" aria-hidden="true">{{ index + 1 }}</span>
        {{ entry.label }}
      </button>
    </nav>

    <p v-if="failure" class="error-text" role="alert">{{ failure }}</p>
    <div v-if="suggestionStale" class="pack-notice">
      <p role="alert">{{ t('This suggestion has changed or is no longer available. Your entries are still here.',
        'Cette suggestion a changé ou n’est plus disponible. Vos champs sont conservés.') }}</p>
      <div class="pack-actions">
        <button type="button" class="secondary" aria-haspopup="dialog" @click="openSuggestions">
          {{ t('Review current suggestions', 'Vérifier les suggestions à jour') }}
        </button>
        <button type="button" class="text-button" @click="keepManualDraft">
          {{ t('Continue with manual entry', 'Continuer en saisie manuelle') }}
        </button>
      </div>
    </div>
    <div v-if="pending && !saving" class="pack-notice" role="status">
      <p>{{ t('The server may have received this change. Retry with the same details or review the saved version.', 'Le serveur a peut-être reçu cette modification. Réessayez avec les mêmes informations ou vérifiez la version enregistrée.') }}</p>
      <button type="button" class="secondary" @click="perform(pending)">{{ t('Retry same request', 'Relancer la même demande') }}</button>
      <button v-if="item" type="button" class="text-button" @click="reviewLatest">{{ t('Review saved version', 'Vérifier la version enregistrée') }}</button>
    </div>
    <button v-if="pendingFamily && !saving" type="button" class="secondary" @click="addFamily(true)">{{ t('Retry family creation', 'Relancer la création de la famille') }}</button>
    <button v-if="pendingBrand && !saving" type="button" class="secondary" @click="createBrand(pendingBrand)">
      {{ t('Retry brand creation', 'Relancer la création de la marque') }}
    </button>
    <button v-if="conflicting" type="button" class="secondary" :disabled="saving" @click="reviewLatest">
      {{ t('Review saved version', 'Vérifier la version enregistrée') }}
    </button>
    <p v-if="previousVersion" class="pack-notice" role="status">
      {{ t('Saved version', 'Version enregistrée') }} {{ previousVersion.revision }} · {{ packTitle(previousVersion) }} · {{ previousVersion.packSummary }}.
      {{ t('Your fields are still here. Compare before saving again.', 'Vos champs sont conservés. Comparez les versions avant d’enregistrer à nouveau.') }}
    </p>
    <p v-if="notice" class="pack-notice" role="status">{{ notice }}</p>

    <div class="pack-card">
      <ProductLibrarySuggestionEvidence v-if="suggestion && section !== 'publishing'"
        :selected="suggestion.selection" :step="section" :filled="suggestionFilled" :edited="suggestionEdited" />
      <template v-if="section === 'identity'">
        <div class="pack-pane-heading">
          <h4 ref="panelHeading" tabindex="-1">{{ t('Product identity', 'Identité du produit') }}</h4>
          <p>{{ t('Use the name, brand and barcode printed on the pack.', 'Reprenez le nom, la marque et le code-barres indiqués sur l’emballage.') }}</p>
        </div>
        <fieldset class="pack-fields pack-identity-grid" :aria-label="t('Product identity', 'Identité du produit')">
          <ProductLibraryField v-slot="{ id }" field="title"
            :label="t('Product title', 'Nom du produit')" :disabled="detailsReadOnly">
            <input :id="id" v-model="draft.name" maxlength="180" autocomplete="off" :placeholder="t('e.g. Spring water', 'Ex. Eau de source')" />
          </ProductLibraryField>
          <ProductLibraryField v-slot="{ id }" field="frenchTitle"
            :label="t('French title (optional)', 'Nom en français (facultatif)')" :disabled="detailsReadOnly">
            <input :id="id" v-model="draft.nameFr" maxlength="180" autocomplete="off" :placeholder="t('e.g. Eau de source', 'Ex. Eau de source')" />
          </ProductLibraryField>
          <div class="pack-brand-field">
            <ProductLibraryField v-slot="{ id }" field="brand"
              :label="t('Brand', 'Marque')" :disabled="classificationReadOnly || draft.unbranded">
              <select :id="id" ref="brandPicker" :value="draft.brandId" :aria-label="t('Brand', 'Marque')"
                @change="chooseBrand">
                <option v-if="canEdit && editingExactPack && !suggestion" value="+new">{{ t('Create a brand', 'Créer une marque') }}</option>
                <option value="">{{ t('Choose a brand', 'Choisir une marque') }}</option>
                <option v-if="brandMissing" :value="draft.brandId">{{ brandTitle || draft.brandId }}</option>
                <option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option>
              </select>
            </ProductLibraryField>
            <div class="pack-brand-actions">
              <label class="pack-check">
                <input v-model="draft.unbranded" type="checkbox" :disabled="classificationReadOnly" @change="clearBrandForm" />
                {{ t('Unbranded item', 'Article sans marque') }}
              </label>
              <button v-if="moreBrands && editingExactPack && !draft.unbranded" type="button" class="text-button"
                :disabled="detailsReadOnly" @click="emit('loadMoreBrands')">
                {{ t('More brands', 'Plus de marques') }}
              </button>
            </div>
          </div>
          <div v-if="showSuggestionBrandReview || addingBrand" class="pack-brand-review"
            :class="{ 'pack-brand-review-split': showSuggestionBrandReview && addingBrand, 'pack-brand-review-manual': !showSuggestionBrandReview }">
            <ProductLibrarySuggestionBrand v-if="showSuggestionBrandReview && sourceSuggestion"
              :brand="sourceSuggestion.brand" :confirmed="Boolean(confirmedSourceBrand)" :unbranded="draft.unbranded"
              :source-unbranded="suggestion?.baseline.unbranded" :query-name="brandLookup?.name"
              :source-count="sourceSuggestion.evidence.sourceCount" :market-source-count="sourceSuggestion.evidence.marketSourceCount"
              :candidates="brandMatches" :busy="brandMatchBusy" :failed="brandMatchFailed"
              :duplicate="brandDuplicate" :creating="addingBrand" :has-more="brandMatchMore" :disabled="classificationReadOnly"
              @select="chooseSuggestedBrand" @create="openBrandCreation(true)" @retry="retryBrandMatches" />
            <form v-if="addingBrand && !draft.unbranded" class="pack-brand-create" @submit.prevent="submitBrand">
              <h4>{{ t('New brand', 'Nouvelle marque') }}</h4>
              <ProductLibraryField v-slot="{ id }" field="brandName"
                :label="t('Brand name', 'Nom de la marque')" :disabled="classificationReadOnly || brandMatchBusy">
                <input :id="id" ref="brandNameInput" v-model="brandName" maxlength="120" autocomplete="off" required />
              </ProductLibraryField>
              <ProductLibraryField v-slot="{ id }" field="brandAliases"
                :label="t('Brand aliases (optional, one per line)', 'Alias de la marque (facultatifs, un par ligne)')"
                :disabled="classificationReadOnly || brandMatchBusy">
                <textarea :id="id" v-model="brandAliases" maxlength="2000" rows="2" />
              </ProductLibraryField>
              <p v-if="brandFailure" class="error-text" role="alert">{{ brandFailure }}</p>
              <div class="pack-brand-actions">
                <button type="submit" class="primary" :disabled="classificationReadOnly || brandSubmitBlocked || !brandName.trim()">
                  {{ t('Create and select', 'Créer et sélectionner') }}
                </button>
                <button type="button" class="text-button" :disabled="classificationReadOnly" @click="cancelBrandCreation">
                  {{ t('Cancel brand creation', 'Annuler la création') }}
                </button>
              </div>
            </form>
          </div>
          <ProductLibraryField v-slot="{ id }" field="variant"
            :label="t('Variant or formulation', 'Variante ou formulation')" :disabled="classificationReadOnly">
            <input :id="id" v-model="draft.variant" maxlength="100"
              :placeholder="t('e.g. Still · Glass bottle', 'Ex. Plate · Bouteille en verre')" />
          </ProductLibraryField>
          <div class="pack-field">
            <ProductLibraryField v-slot="{ id }" field="barcode"
              :label="t('Barcode (optional)', 'Code-barres (facultatif)')" :disabled="detailsReadOnly || (!editingExactPack && Boolean(item?.barcode))">
              <input :id="id" v-model="draft.barcode" inputmode="numeric" maxlength="14" autocomplete="off"
                :aria-describedby="barcodeHintId"
                :placeholder="t('Digits printed on the pack', 'Chiffres imprimés sur l’emballage')" />
            </ProductLibraryField>
            <small :id="barcodeHintId" class="subtle">{{ t('Use the code on the selling pack and keep leading zeros.', 'Recopiez le code de l’emballage vendu, y compris les zéros au début.') }}</small>
          </div>
          <ProductLibraryField v-slot="{ id }" field="aliases"
            :label="t('Search aliases, one per line', 'Alias de recherche, un par ligne')" :disabled="detailsReadOnly">
            <textarea :id="id" v-model="draft.aliases" maxlength="2000" rows="2"
              :placeholder="t('e.g. bottled spring water', 'Ex. eau de source en bouteille')" />
          </ProductLibraryField>
          <ProductLibraryField class="pack-half" v-slot="{ id }" field="description"
            :label="t('Description (optional)', 'Description (facultative)')" :disabled="detailsReadOnly">
            <textarea :id="id" v-model="draft.description" maxlength="2000" rows="3"
              :placeholder="t('e.g. Still spring water in a 500 mL bottle.', 'Ex. Eau de source plate en bouteille de 500 mL.')" />
          </ProductLibraryField>
          <ProductLibraryField class="pack-half" v-slot="{ id }" field="frenchDescription"
            :label="t('French description (optional)', 'Description en français (facultative)')" :disabled="detailsReadOnly">
            <textarea :id="id" v-model="draft.descriptionFr" maxlength="2000" rows="3"
              :placeholder="t('e.g. Eau de source plate en bouteille de 500 mL.', 'Ex. Eau de source plate en bouteille de 500 mL.')" />
          </ProductLibraryField>
        </fieldset>
      </template>

      <template v-if="section === 'pack'">
        <div class="pack-pane-heading">
          <h4 ref="panelHeading" tabindex="-1">{{ t('Pack and classification', 'Conditionnement et classification') }}</h4>
          <p>{{ t('Describe the exact format the shop will sell.', 'Décrivez le format exact vendu par la boutique.') }}</p>
        </div>
        <fieldset class="pack-fields pack-two-columns" :aria-label="t('Classification', 'Classification')">
          <div class="pack-category-field">
            <ProductLibraryField v-slot="{ id }" field="category"
              :label="t('Category', 'Catégorie')" :disabled="classificationReadOnly">
              <select :id="id" v-model="selectedCategory" :aria-label="t('Category', 'Catégorie')">
                <option value="">{{ t('Choose a category', 'Choisir une catégorie') }}</option>
                <option v-if="categoryMissing" :value="draft.category">{{ catalogCategoryOptionLabel(draft.category) }}</option>
                <option v-for="category in categories" :key="category.key" :value="category.key">
                  {{ catalogCategoryOptionLabel(category.key, category.title) }}
                </option>
              </select>
            </ProductLibraryField>
            <button type="button" class="text-button pack-category-help" aria-haspopup="dialog"
              @click="emit('categoryGuide', $event.currentTarget as HTMLButtonElement)">
              {{ t('Need help choosing a category?', 'Besoin d’aide pour choisir une catégorie ?') }}
            </button>
          </div>
          <ProductLibraryField v-slot="{ id }" field="subcategory"
            :label="t('Subcategory', 'Sous-catégorie')" :disabled="classificationReadOnly">
            <input :id="id" v-model="draft.subcategory" maxlength="100" :placeholder="t('e.g. Beverages', 'Ex. Boissons')" />
          </ProductLibraryField>
          <GroceryDeliveryNotice class="pack-delivery-guidance" :category="draft.category" />
          <ProductLibraryField v-slot="{ id }" field="family"
            :label="t('Product family', 'Famille de produits')" :disabled="classificationReadOnly">
            <select :id="id" v-model="draft.familyId" :aria-label="t('Product family', 'Famille de produits')">
              <option value="">{{ t('Choose a product family', 'Choisir une famille de produits') }}</option>
              <option v-if="familyMissing" :value="draft.familyId">{{ draft.familyId }}</option>
              <option v-for="family in familyChoices" :key="family.id" :value="family.id">{{ family.name }}</option>
            </select>
          </ProductLibraryField>
          <div v-if="canEdit && editingExactPack" class="pack-field pack-family-create">
            <button type="button" class="text-button" :disabled="locked || !draft.category" @click="addingFamily = !addingFamily">{{ t('Create family', 'Créer une famille') }}</button>
            <ProductLibraryField v-if="addingFamily" v-slot="{ id }" field="familyName"
              :label="t('Family name', 'Nom de la famille')" :disabled="locked">
              <input :id="id" v-model="newFamilyName" maxlength="180" :placeholder="t('e.g. Water', 'Ex. Eau')" />
            </ProductLibraryField>
            <div v-if="addingFamily" class="pack-field">
              <ProductLibraryField v-slot="{ id }" field="familyReason"
                :label="t('Reason for creating the family', 'Motif de création de la famille')" :disabled="locked">
                <input :id="id" v-model="familyReason" maxlength="500"
                  aria-required="true" :aria-describedby="familyExampleId" />
              </ProductLibraryField>
              <small :id="familyExampleId" class="subtle">
                {{ t('Example · This category has no family for this type of product.',
                  'Exemple · Cette catégorie ne contient pas encore de famille pour ce type de produit.') }}
              </small>
            </div>
            <button v-if="addingFamily" type="button" class="secondary"
              :disabled="locked || !newFamilyName.trim() || !familyReason.trim()" @click="addFamily()">
              {{ t('Add under selected category', 'Ajouter à la catégorie choisie') }}
            </button>
          </div>
        </fieldset>

        <h5 class="pack-group-title">{{ t('Format and net content', 'Format et contenance') }}</h5>
        <fieldset class="pack-fields pack-three-columns" :aria-label="t('Format and net content', 'Format et contenance')">
          <ProductLibraryField v-slot="{ id }" field="packaging"
            :label="t('Packaging form', 'Type d’emballage')" :disabled="classificationReadOnly">
            <select :id="id" v-model="draft.packType" :aria-label="t('Packaging form', 'Type d’emballage')">
              <option value="">{{ t('Choose an option', 'Choisir une option') }}</option>
              <option v-for="form in packForms" :key="form" :value="form">{{ packFormLabel(form) }}</option>
            </select>
          </ProductLibraryField>
          <div class="pack-net">
            <ProductLibraryField v-slot="{ id }" field="netAmount"
              :label="t('Net amount per item', 'Quantité nette par article')" :disabled="classificationReadOnly">
              <input :id="id" v-model="draft.netQuantity" inputmode="decimal" maxlength="20"
                :placeholder="t('e.g. 500 or 18.9', 'Ex. 500 ou 18,9')" />
            </ProductLibraryField>
            <ProductLibraryField v-slot="{ id }" field="netUnit" :label="t('Unit', 'Unité')" :disabled="classificationReadOnly">
              <select :id="id" v-model="draft.netUnit" :aria-label="t('Unit of measure', 'Unité de mesure')">
                <option value="">{{ t('Unit', 'Unité') }}</option>
                <option v-for="unit in packUnits" :key="unit" :value="unit">{{ unitLabel[unit] }}</option>
              </select>
            </ProductLibraryField>
          </div>
          <ProductLibraryField v-slot="{ id }" field="packCount"
            :label="t('Items in one selling pack', 'Nombre d’articles dans le lot vendu')" :disabled="classificationReadOnly">
            <input :id="id" v-model="draft.packCount" inputmode="numeric" maxlength="8"
              :placeholder="t('e.g. 1 for a bottle, 12 for a carton', 'Ex. 1 par bouteille, 12 par carton')" />
          </ProductLibraryField>
        </fieldset>

        <h5 class="pack-group-title">{{ t('Delivery', 'Livraison') }}</h5>
        <fieldset class="pack-fields pack-two-columns" :aria-label="t('Delivery', 'Livraison')">
          <div class="pack-field">
            <ProductLibraryField v-slot="{ id }" field="grossWeight"
              :label="t('Gross delivery weight (g, optional)', 'Poids brut pour la livraison (g, facultatif)')" :disabled="detailsReadOnly">
              <input :id="id" v-model="draft.grossWeightGrams" inputmode="numeric" maxlength="10" :aria-describedby="weightHintId"
                :placeholder="t('e.g. 545', 'Ex. 545')" />
            </ProductLibraryField>
            <small :id="weightHintId" class="subtle">{{ t('Weigh the whole selling pack, including its packaging.', 'Pesez le lot vendu au complet, emballage compris.') }}</small>
          </div>
          <div v-if="liveSummary" class="pack-field pack-format-preview">
            <strong>{{ t('Selling pack', 'Lot vendu') }}</strong>
            <span>{{ liveSummary }}</span>
          </div>
        </fieldset>
      </template>

      <div v-if="section === 'identity'" class="pack-comparison pack-card-divider">
        <p v-if="!editingExactPack" class="subtle">{{ t('Create a separate item for a different brand, formulation, size or selling pack.', 'Créez un article distinct si la marque, la formulation, la taille ou le lot vendu diffère.') }}</p>
        <button type="button" class="secondary" :disabled="comparing || locked" @click="comparePacks">
          <AdminIcon name="search" :size="16" /> {{ t('Compare similar items', 'Comparer les articles similaires') }}
        </button>
        <p v-if="comparing" role="status">{{ t('Checking existing items…', 'Vérification des articles existants…') }}</p>
        <p v-else-if="comparisons && !comparisons.length" class="subtle">{{ t('No similar item appeared in this search.', 'Aucun article similaire dans cette recherche.') }}</p>
        <ul v-else-if="comparisons?.length">
          <li v-for="candidate in comparisons" :key="candidate.id">
            <button type="button" class="text-button" @click="compareSelection = candidate">{{ packTitle(candidate) }} · {{ packBrand(candidate) }} · {{ candidate.packSummary || displayPackSummary(packDraft(candidate)) }}</button>
          </li>
        </ul>
        <div v-if="compareSelection" class="pack-notice">
          <strong>{{ packTitle(compareSelection) }}</strong>
          <p>{{ packBrand(compareSelection) }} · {{ compareSelection.variant || '—' }} · {{ compareSelection.packSummary || displayPackSummary(packDraft(compareSelection)) }}</p>
          <p>{{ t('Barcode', 'Code-barres') }} {{ compareSelection.barcode || '—' }} · {{ packStateLabel(compareSelection.status) }} · {{ compareSelection.id }}</p>
        </div>
      </div>

      <section v-if="section === 'photos'" class="pack-media" :aria-label="t('Pack photos', 'Photos de l’emballage')">
        <div class="pack-pane-heading">
          <h4 ref="panelHeading" tabindex="-1">{{ t('Item photos', 'Photos de l’article') }}</h4>
          <p>{{ t('An approved cover of the exact pack is required for publication.', 'Une couverture approuvée de l’emballage exact est obligatoire pour publier.') }}</p>
        </div>
        <p v-if="!item && !suggestion" class="pack-notice" role="status">
          {{ t('Save the draft before uploading photos.', 'Enregistrez le brouillon pour pouvoir importer des photos.') }}
        </p>
        <fieldset v-if="canEdit" class="pack-fields pack-two-columns pack-photo-choices" :disabled="!item || locked || conflicting">
          <div class="pack-field">
            <strong>{{ t('Main photo (cover)', 'Photo principale (couverture)') }}</strong>
            <label class="pack-dropzone" :class="{ 'pack-dropzone-selected': file?.purpose === 'cover' }"
              @dragover.prevent @drop.prevent="dropPhoto">
              <input class="sr-only" type="file" accept="image/jpeg,.jpg,.jpeg"
                :aria-label="t('Main photo (cover)', 'Photo principale (couverture)')" @change="choosePhoto($event, 'cover')" />
              <AdminIcon name="image" :size="30" />
              <strong>{{ approvedCover ? t('Choose a new cover photo', 'Choisir une nouvelle photo de couverture')
                : t('Drop your cover photo here', 'Glissez-déposez la photo principale ici') }}</strong>
              <small>{{ t('Or browse files · JPEG up to 8 MiB', 'Ou parcourir les fichiers · JPEG, 8 Mio maximum') }}</small>
            </label>
            <small class="subtle">{{ t('Show the whole pack from the front.', 'Montrez l’emballage entier de face.') }}</small>
          </div>
          <div class="pack-field">
            <strong>{{ t('Detail photos (optional)', 'Photos de détail (facultatives)') }}</strong>
            <label class="pack-dropzone pack-dropzone-detail" :class="{ 'pack-dropzone-selected': file?.purpose === 'detail' }">
              <input class="sr-only" type="file" accept="image/jpeg,.jpg,.jpeg"
                :aria-label="t('Add a detail photo', 'Ajouter une photo de détail')" @change="choosePhoto($event, 'detail')" />
              <AdminIcon name="image" :size="24" />
              <strong>{{ t('Add a detail photo', 'Ajouter une photo de détail') }}</strong>
              <small>{{ t('Back of pack, label or barcode', 'Dos de l’emballage, étiquette ou code-barres') }}</small>
            </label>
          </div>
        </fieldset>
        <fieldset v-if="item && (canEdit || canPublish)" class="pack-fields pack-two-columns pack-media-review">
          <ProductLibraryField v-slot="{ id }" field="photoSource"
            :label="t('Image source or review reason', 'Source de l’image ou motif de validation')" :disabled="locked || conflicting">
            <textarea :id="id" v-model="mediaSource" maxlength="300" rows="2"
              :placeholder="t('e.g. Photo of the exact pack taken by our team', 'Ex. Photo de l’emballage exact prise par notre équipe')" />
          </ProductLibraryField>
          <div v-if="canEdit" class="pack-upload-action">
            <div v-if="file" class="pack-selected-photo">
              <p class="subtle" role="status">{{ file.content.name }}</p>
              <button type="button" class="text-button" @click="file = null">{{ t('Clear selection', 'Effacer la sélection') }}</button>
            </div>
            <button type="button" class="secondary" :disabled="locked || conflicting || !file || !mediaSource.trim()" @click="uploadPhoto">
              {{ t('Upload for review', 'Importer pour validation') }}
            </button>
          </div>
          <label v-if="canPublish && preview" class="pack-check pack-wide">
            <input v-model="exactPhoto" type="checkbox" :disabled="locked || conflicting" />
            {{ t('I reviewed the selected photo and confirmed it matches this exact pack.', 'J’ai vérifié que la photo sélectionnée correspond exactement à cet emballage.') }}
          </label>
        </fieldset>
        <template v-if="item">
          <div v-if="preview" class="pack-photo-preview">
            <img :src="preview.url" :alt="t('Selected product photo', 'Photo sélectionnée du produit')" />
            <button type="button" class="text-button" @click="clearPreview">{{ t('Close preview', 'Fermer l’aperçu') }}</button>
          </div>
          <p v-if="previewLoading" class="subtle" role="status">{{ t('Loading photo…', 'Chargement de la photo…') }}</p>
          <ul v-if="item.images.length" class="pack-image-list">
            <li v-for="image in item.images" :key="image.id">
              <div>
                <strong>{{ image.cover ? t('Cover', 'Couverture') : image.status === 'APPROVED' ? t('Approved photo', 'Photo approuvée') : t('Awaiting review', 'En attente de validation') }}</strong>
                <small>{{ formatAdminDateTime(image.createdAt) }}<template v-if="image.source"> · {{ image.source }}</template></small>
              </div>
              <button v-if="canPublish && image.status === 'APPROVED'" type="button" class="text-button"
                :disabled="locked || !mediaSource.trim() || approvedImages.indexOf(image) === 0" @click="reorderPhoto(image, -1)">{{ t('Move earlier', 'Remonter') }}</button>
              <button v-if="canPublish && image.status === 'APPROVED'" type="button" class="text-button"
                :disabled="locked || !mediaSource.trim() || approvedImages.indexOf(image) === approvedImages.length - 1" @click="reorderPhoto(image, 1)">{{ t('Move later', 'Descendre') }}</button>
              <button v-if="canPublish" type="button" class="text-button" :disabled="locked || !mediaSource.trim()" @click="removePhoto(image)">{{ t('Remove photo', 'Retirer la photo') }}</button>
              <button type="button" class="text-button" @click="viewPhoto(image)">{{ t('Preview', 'Aperçu') }}</button>
              <button v-if="canPublish && image.status === 'PENDING'" type="button" class="secondary"
                :disabled="locked || pending !== null || !exactPhoto || !mediaSource.trim() || preview?.id !== image.id" @click="approvePhoto(image, false)">{{ t('Approve photo', 'Approuver la photo') }}</button>
              <button v-if="canPublish && !image.cover" type="button" class="secondary"
                :disabled="locked || !exactPhoto || !mediaSource.trim() || preview?.id !== image.id" @click="approvePhoto(image, true)">{{ t('Use as cover', 'Utiliser comme couverture') }}</button>
            </li>
          </ul>
        </template>
      </section>

      <section v-if="section === 'publishing'" class="pack-publication" :aria-label="t('Publication status', 'État de publication')">
        <div class="pack-pane-heading">
          <h4 ref="panelHeading" tabindex="-1">{{ t('Review and publish', 'Vérification et publication') }}</h4>
          <p>{{ t('Review the exact pack sellers will be able to select.', 'Vérifiez l’article exact que les commerçants pourront sélectionner.') }}</p>
        </div>
        <div class="pack-review-grid">
          <section>
            <h5>{{ t('Product identity', 'Identité du produit') }}</h5>
            <dl>
              <div><dt>{{ t('Name', 'Nom') }}</dt><dd>{{ packTitle(draft) || '—' }}</dd></div>
              <div><dt>{{ t('Brand', 'Marque') }}</dt><dd>{{ brandTitle || '—' }}</dd></div>
              <div v-if="draft.variant"><dt>{{ t('Variant', 'Variante') }}</dt><dd>{{ draft.variant }}</dd></div>
              <div><dt>{{ t('Barcode', 'Code-barres') }}</dt><dd>{{ draft.barcode || '—' }}</dd></div>
            </dl>
          </section>
          <section>
            <h5>{{ t('Pack and delivery', 'Conditionnement et livraison') }}</h5>
            <dl>
              <div><dt>{{ t('Category', 'Catégorie') }}</dt><dd>{{ categoryTitle || '—' }}</dd></div>
              <div v-if="draft.subcategory"><dt>{{ t('Subcategory', 'Sous-catégorie') }}</dt><dd>{{ draft.subcategory }}</dd></div>
              <div v-if="familyTitle"><dt>{{ t('Product family', 'Famille de produits') }}</dt><dd>{{ familyTitle }}</dd></div>
              <div><dt>{{ t('Format', 'Format') }}</dt><dd>{{ liveSummary || '—' }}</dd></div>
              <div v-if="draft.grossWeightGrams"><dt>{{ t('Gross weight', 'Poids brut') }}</dt><dd>{{ draft.grossWeightGrams }} g</dd></div>
            </dl>
          </section>
          <section>
            <h5>{{ t('Photos', 'Photos') }}</h5>
            <dl>
              <div><dt>{{ t('Cover', 'Couverture') }}</dt>
                <dd>{{ approvedCover ? t('Approved', 'Approuvée') : t('Approval required', 'Approbation requise') }}</dd></div>
              <div><dt>{{ t('Approved photos', 'Photos approuvées') }}</dt><dd>{{ approvedImages.length }}</dd></div>
              <div><dt>{{ t('Awaiting review', 'En attente de validation') }}</dt><dd>{{ pendingImageCount }}</dd></div>
            </dl>
          </section>
        </div>
        <div class="pack-card-divider pack-publication-state">
          <h5>{{ t('Library visibility', 'Visibilité dans la bibliothèque') }}</h5>
          <template v-if="!item && suggestionReview">
            <p>{{ t('Save this item as a draft. Complete these checks before publishing.',
              'Enregistrez cet article en brouillon. Terminez les vérifications suivantes avant de publier.') }}</p>
            <ul>
              <li v-for="code in draftRequirements" :key="code">{{ publishRequirement(code) }}</li>
            </ul>
          </template>
          <p v-else-if="!item">{{ t('Save a draft to check what publication requires.', 'Enregistrez un brouillon pour voir ce qui manque avant publication.') }}</p>
          <template v-else>
            <p><span class="pack-badge">{{ packStateLabel(item.status) }}</span>
              · {{ item.linkedOfferCount }} {{ t('linked shop offers', 'offres de boutique liées') }}</p>
            <p v-if="dirty">{{ t('Save your edits before changing publication.', 'Enregistrez vos modifications avant de changer la publication.') }}</p>
            <ul v-else-if="item.requirements.length && item.status === 'DRAFT'">
              <li v-for="code in item.requirements" :key="code">{{ publishRequirement(code) }}</li>
            </ul>
            <p v-else-if="publicationReady && canPublish">
              {{ t('Ready to publish. Sellers can select this pack once you confirm.', 'Prêt à publier. Les commerçants pourront sélectionner cet article après votre confirmation.') }}
            </p>
            <p v-if="item.status === 'PUBLISHED'">{{ t('Sellers can select this item when creating an offer.', 'Les commerçants peuvent sélectionner cet article en créant une offre.') }}</p>
            <p v-if="item.status === 'RETIRED'">{{ t('Sellers can no longer choose this item for a new offer. Existing offer and order references remain available.', 'Les vendeurs ne peuvent plus choisir cet article pour une nouvelle offre. Les références des offres et commandes existantes restent disponibles.') }}</p>
            <p v-if="item.replacementItemId">{{ t('Published replacement', 'Article de remplacement publié') }} · <CopyableReference :reference="item.replacementItemId" :label="t('Copy replacement reference', 'Copier la référence de remplacement')" plain /></p>
            <p v-if="!canPublish && item.status !== 'RETIRED'">{{ t('A staff manager or owner can change publication.', 'Un responsable du personnel ou un propriétaire peut modifier la publication.') }}</p>
            <button v-if="canPublish && item.status !== 'RETIRED'" type="button" class="text-button pack-retire"
              :disabled="dirty || locked || conflicting" @click="setPublicationConfirmation('retire')">
              {{ t('Review retirement', 'Vérifier le retrait') }}
            </button>
          </template>
        </div>
        <ProductLibrarySuggestionEvidence v-if="suggestion" :selected="suggestion.selection" step="publishing"
          :filled="suggestionFilled" :edited="suggestionEdited" />
        <div v-if="confirmationOpen" class="pack-notice pack-confirm">
          <h5 ref="confirmationHeading" tabindex="-1">{{ confirmationOpen === 'publish' ? t('Confirm publication', 'Confirmer la publication')
            : t('Confirm retirement', 'Confirmer le retrait') }}</h5>
          <GroceryDeliveryNotice v-if="confirmationOpen === 'publish'" :category="draft.category" />
          <p v-if="confirmationOpen === 'publish'">{{ t('Publish this exact pack so sellers can choose it when creating an offer?', 'Publier cet article pour que les vendeurs puissent le choisir en créant une offre ?') }}</p>
          <template v-else>
            <p>{{ t('Retire this pack from new selection? Existing offers and orders keep their history.', 'Retirer cet article de la sélection ? Les offres et commandes existantes conservent leur historique.') }}</p>
            <ProductLibraryField v-slot="{ id }" field="replacement"
              :label="t('Published replacement reference (optional)', 'Référence de l’article de remplacement publié (facultative)')" :disabled="locked">
              <input :id="id" v-model="replacementId" maxlength="128"
                :placeholder="t('Paste the published item reference', 'Collez la référence de l’article publié')" />
            </ProductLibraryField>
          </template>
          <div class="pack-field pack-lifecycle-reason">
            <ProductLibraryField v-slot="{ id }" :field="confirmationOpen === 'publish' ? 'publicationReason' : 'retirementReason'"
              :label="confirmationOpen === 'publish' ? t('Reason for publication', 'Motif de publication')
                : t('Reason for retirement', 'Motif du retrait')" :disabled="locked">
              <input :id="id" v-model="lifecycleReason" maxlength="500" aria-required="true" :aria-describedby="lifecycleExampleId" />
            </ProductLibraryField>
            <small :id="lifecycleExampleId" class="subtle">
              {{ confirmationOpen === 'publish'
                ? t('Example · Checked the exact pack details and approved the cover photo.',
                  'Exemple · Caractéristiques vérifiées sur l’emballage et photo de couverture approuvée.')
                : t('Example · The manufacturer discontinued this pack size.', 'Exemple · Le fabricant a arrêté ce format.') }}
            </small>
          </div>
          <div class="pack-actions">
            <button type="button" class="primary" :disabled="locked || conflicting || dirty || !lifecycleReason.trim()"
              @click="changePublication(confirmationOpen)">
              {{ confirmationOpen === 'publish' ? t('Confirm publication', 'Confirmer la publication') : t('Confirm retirement', 'Confirmer le retrait') }}
            </button>
            <button type="button" class="secondary" :disabled="locked" @click="setPublicationConfirmation(null)">{{ t('Cancel', 'Annuler') }}</button>
          </div>
        </div>
      </section>

      <form v-if="canEdit" :id="saveFormId" v-show="item && dirty"
        class="pack-save pack-card-divider" @submit.prevent="saveDraft">
        <div v-if="item && dirty" class="pack-field">
          <ProductLibraryField v-slot="{ id }" field="correctionReason"
            :label="t('Reason for this correction', 'Motif de la correction')" :disabled="locked">
            <input :id="id" ref="correctionInput" v-model="correctionReason" maxlength="500"
              aria-required="true" :aria-describedby="correctionExampleId" />
          </ProductLibraryField>
          <small :id="correctionExampleId" class="subtle">
            {{ item.status === 'DRAFT'
              ? t('Example · Corrected the bottle volume from 500 mL to 1 L after checking the label.',
                'Exemple · Contenance corrigée de 500 mL à 1 L après vérification de l’étiquette.')
              : t('Example · Corrected a typo in the French description after checking the label.',
                'Exemple · Faute corrigée dans la description française après vérification de l’étiquette.') }}
          </small>
        </div>
      </form>
    </div>

    <footer class="pack-footer">
      <button v-if="previousStep" type="button" class="secondary" :disabled="locked" @click="selectStep(previousStep.id)">
        <AdminIcon name="arrow_forward" :size="15" class="pack-back-icon" /> {{ t('Previous', 'Précédent') }}
      </button>
      <button v-else type="button" class="secondary" :disabled="locked" @click="closeEditor">{{ t('Cancel', 'Annuler') }}</button>
      <div class="pack-footer-actions">
        <button v-if="canEdit && (item || !suggestionReview || section === 'publishing')" type="submit"
          :class="!item && suggestionReview ? 'primary' : 'secondary'" :form="saveFormId"
          :disabled="locked || conflicting || suggestionStale || (!dirty && Boolean(item))">
          {{ saving ? t('Saving…', 'Enregistrement…') : !item || item.status === 'DRAFT'
            ? t('Save draft', 'Enregistrer le brouillon') : t('Save changes', 'Enregistrer les modifications') }}
        </button>
        <button v-if="nextStep" type="button" class="primary" :disabled="locked" @click="selectStep(nextStep.id)">
          {{ t('Next', 'Suivant') }} · {{ nextStep.label }} <AdminIcon name="arrow_forward" :size="15" />
        </button>
        <button v-else-if="canPublish && (item?.status === 'DRAFT' || (!item && !suggestionReview))" type="button" class="primary"
          :disabled="!publicationReady || locked || conflicting" @click="setPublicationConfirmation('publish')">
          {{ t('Publish in the library', 'Publier dans la bibliothèque') }} <AdminIcon name="check" :size="15" />
        </button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.pack-editor { display: grid; gap: .75rem; min-width: 0; }
.pack-editor-heading, .pack-pane-heading { min-width: 0; }
.pack-editor-heading h1 { margin: .2rem 0; font-size: 1.25rem; overflow-wrap: anywhere; }
.pack-editor-heading p { margin: 0; }
.pack-back { padding-inline: 0; color: var(--muted); }
.pack-back-icon { transform: rotate(180deg); }
.pack-title-row, .pack-item-status, .pack-actions, .pack-footer, .pack-footer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .55rem;
}
.pack-title-row { justify-content: space-between; }
.pack-item-status { align-self: start; }
.pack-suggestion-trigger { align-self: end; }
.pack-editor-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border: 1px solid var(--line);
  border-radius: .4rem;
  background: var(--surface);
}
.pack-editor-tabs .text-button {
  display: flex;
  align-items: center;
  justify-content: start;
  gap: .45rem;
  min-height: 2.65rem;
  padding: .55rem .65rem;
  border-radius: 0;
  text-align: start;
}
.pack-editor-tabs .text-button + .text-button { border-inline-start: 1px solid var(--line); }
.pack-editor-tabs .text-button[aria-current] { color: var(--green-ink); background: var(--dispatch-attention); }
.pack-step-number {
  display: grid;
  flex: 0 0 1.35rem;
  aspect-ratio: 1;
  place-items: center;
  border-radius: 50%;
  color: var(--ink-soft);
  background: var(--surface-soft);
  font-size: .75rem;
  font-variant-numeric: tabular-nums;
}
[aria-current] > .pack-step-number { color: white; background: var(--green); }
.pack-card {
  display: grid;
  gap: .85rem;
  min-width: 0;
  padding: .9rem 1rem 1rem;
  border: 1px solid var(--line);
  border-radius: .45rem;
  background: var(--surface);
}
.pack-card-divider { border-top: 1px solid var(--line); padding-top: .75rem; }
.pack-pane-heading h4 { margin: 0; font-size: 1.02rem; }
.pack-pane-heading p { margin: .2rem 0 0; color: var(--muted); }
.pack-group-title { margin: .1rem 0 -.35rem; font-size: .92rem; }
.pack-fields {
  display: grid;
  align-items: start;
  gap: .7rem .85rem;
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.pack-identity-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.pack-identity-grid > * { grid-column: span 2; }
.pack-identity-grid > .pack-half { grid-column: span 3; }
.pack-two-columns { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pack-delivery-guidance { grid-column: 1 / -1; }
.pack-three-columns, .pack-review-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pack-fields label, .pack-save label, .pack-confirm label { display: grid; gap: .25rem; min-width: 0; }
.pack-category-field { display: grid; min-width: 0; gap: .1rem; }
.pack-category-field select { min-width: 0; width: 100%; text-overflow: ellipsis; }
.pack-category-field .pack-category-help {
  justify-self: start;
  min-height: 28px;
  padding-inline: 0;
  text-align: start;
  text-decoration: underline;
  text-underline-offset: .15em;
}
.pack-fields textarea { resize: vertical; }
.pack-field { display: grid; align-content: start; gap: .3rem; min-width: 0; }
.pack-family-create { align-self: end; justify-items: start; }
.pack-family-create label { width: 100%; }
.pack-net { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: .25rem; }
.pack-format-preview { align-content: center; padding: .45rem .65rem; background: var(--surface-soft); border-radius: .35rem; }
.pack-fields label.pack-check { display: flex; align-items: center; gap: .45rem; }
.pack-check input { flex: 0 0 auto; width: 1rem; min-height: 0; accent-color: var(--green); }
.pack-wide { grid-column: 1 / -1; }
.pack-notice { margin: 0; padding: .65rem .75rem; border: 1px solid var(--line); border-radius: .35rem; background: var(--surface-soft); }
.pack-notice p { margin: 0 0 .45rem; }
.pack-comparison { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.pack-comparison p { margin: 0; }
.pack-comparison > .subtle:first-child, .pack-comparison ul, .pack-comparison .pack-notice { flex-basis: 100%; }
.pack-media, .pack-publication { display: grid; gap: .8rem; }
.pack-photo-choices label.pack-dropzone {
  position: relative;
  display: grid;
  min-height: 8.6rem;
  align-content: center;
  justify-items: center;
  gap: .35rem;
  padding: .8rem;
  border: 1px dashed var(--line-strong);
  border-radius: .4rem;
  color: var(--ink);
  background: var(--surface-soft);
  text-align: center;
  cursor: pointer;
}
.pack-dropzone svg { color: var(--green-ink); }
.pack-dropzone small { color: var(--muted); }
.pack-photo-choices label.pack-dropzone-detail { min-height: 7rem; }
.pack-photo-choices label.pack-dropzone-selected { border-color: var(--green); background: var(--dispatch-attention); }
.pack-photo-choices label.pack-dropzone:focus-within { outline: 2px solid var(--dispatch-focus); outline-offset: 2px; }
.pack-photo-choices:disabled label { opacity: .7; cursor: default; }
.pack-media-review { align-items: end; }
.pack-upload-action { display: grid; justify-items: start; gap: .35rem; min-width: 0; }
.pack-upload-action p { margin: 0; overflow-wrap: anywhere; }
.pack-selected-photo { display: flex; flex-wrap: wrap; align-items: center; gap: .2rem .5rem; }
.pack-image-list { display: grid; gap: .5rem; list-style: none; margin: 0; padding: 0; }
.pack-image-list li { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; padding: .55rem; border: 1px solid var(--line); border-radius: .35rem; }
.pack-image-list li > div { margin-inline-end: auto; }
.pack-image-list small { display: block; color: var(--muted); }
.pack-photo-preview img { display: block; max-width: min(100%, 22rem); max-height: 19rem; object-fit: contain; border-radius: .35rem; }
.pack-review-grid { display: grid; gap: .7rem; }
.pack-review-grid > section { min-width: 0; padding: .65rem; border: 1px solid var(--line); border-radius: .35rem; overflow-wrap: anywhere; }
.pack-review-grid h5, .pack-publication-state h5, .pack-confirm h5 { margin: 0 0 .35rem; font-size: .9rem; }
.pack-review-grid dl, .pack-review-grid dd { margin: 0; }
.pack-review-grid dl > div { display: flex; flex-wrap: wrap; gap: .15rem .35rem; }
.pack-review-grid dt, .pack-publication-state p { color: var(--muted); }
.pack-publication-state p { margin: .3rem 0; }
.pack-badge { display: inline-flex; padding: .15rem .45rem; border-radius: .3rem; color: var(--green-ink); background: var(--dispatch-attention); }
.pack-retire { padding-inline: 0; }
.pack-confirm > :deep(.pack-labeled-field), .pack-lifecycle-reason { margin-bottom: .5rem; }
.pack-footer {
  position: sticky;
  z-index: 1;
  bottom: 0;
  justify-content: space-between;
  padding: .6rem 0;
  border-top: 1px solid var(--line);
  background: var(--paper);
}
.pack-footer-actions { justify-content: end; }
@media (max-width: 850px) {
  .pack-category-field { grid-column: 1 / -1; }
  .pack-identity-grid > * { grid-column: span 3; }
  .pack-three-columns, .pack-review-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 550px) {
  .pack-card { padding-inline: .75rem; }
  .pack-category-field select { padding-inline: .25rem; }
  .pack-editor-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pack-editor-tabs .text-button:nth-child(3) { border-inline-start: 0; }
  .pack-editor-tabs .text-button:nth-child(n + 3) { border-top: 1px solid var(--line); }
  .pack-identity-grid > *, .pack-identity-grid > .pack-half { grid-column: span 6; }
  .pack-two-columns, .pack-three-columns, .pack-review-grid { grid-template-columns: minmax(0, 1fr); }
  .pack-footer-actions { justify-content: start; }
}

.pack-identity-grid > .pack-brand-review {
  display: grid;
  grid-column: 1 / -1;
  gap: .75rem;
  align-items: start;
}
.pack-brand-review-split { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pack-brand-review-manual .pack-brand-create { max-width: 34rem; }
@media (max-width: 730px) {
  .pack-brand-review-split { grid-template-columns: minmax(0, 1fr); }
}
.pack-brand-field, .pack-brand-create {
  display: grid;
  align-content: start;
  gap: .45rem;
  min-width: 0;
}
.pack-brand-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .55rem; }
.pack-brand-actions .text-button { padding-inline: 0; }
.pack-brand-create {
  padding: .65rem;
  border: 1px solid var(--line);
  border-radius: .35rem;
  background: var(--surface-soft);
}
.pack-brand-create h4, .pack-brand-create .error-text { margin: 0; font-size: .85rem; }
</style>
