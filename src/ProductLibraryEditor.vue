<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import CopyableReference from './CopyableReference.vue'
import type { AdminControlRequest } from './adminControls'
import { AdminDisplayError, AdminRequestError, isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import {
  displayPackSummary, libraryError, libraryPack, libraryPage, packagedItemsPath, packBrand, packDraft, packFormLabel,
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
const emit = defineEmits<{ close: []; saved: [item: LibraryPack]; loadMoreBrands: []; familyCreated: [family: LibraryFamily] }>()
const item = ref(props.item)
const draft = ref({ ...packDraft(props.item ?? undefined), ...props.seed })
const section = ref<'identity' | 'pack' | 'photos' | 'publishing'>('identity')
const sections = computed(() => [
  { id: 'identity' as const, label: t('Identity', 'Identité') },
  { id: 'pack' as const, label: t('Pack & category', 'Conditionnement et catégorie') },
  { id: 'photos' as const, label: t('Photos', 'Photos') },
  { id: 'publishing' as const, label: t('Publishing', 'Publication') },
])
const reason = ref('')
const file = ref<File | null>(null)
const fileInputKey = ref(0)
const mediaSource = ref('')
const exactPhoto = ref(false)
const confirmationOpen = ref<'publish' | 'retire' | null>(null)
const replacementId = ref('')
const addingFamily = ref(false)
const newFamilyName = ref('')
const pendingFamily = ref<{ name: string; category: string; aliases: string[]; idempotencyKey: string; reason: string } | null>(null)
const editingExactPack = computed(() => !item.value || item.value.status === 'DRAFT')
const brandMissing = computed(() => draft.value.brandId && !props.brands.some(brand => brand.id === draft.value.brandId))
const familyChoices = computed(() => props.families.filter(family => !draft.value.category || family.category === draft.value.category || family.id === draft.value.familyId))
const familyMissing = computed(() => draft.value.familyId && !props.families.some(family => family.id === draft.value.familyId))
const categoryMissing = computed(() => draft.value.category && !props.categories.some(category => category.key === draft.value.category))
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
const locked = computed(() => saving.value || pending.value !== null || pendingFamily.value !== null)
const approvedImages = computed(() => item.value?.images.filter(image => image.status === 'APPROVED') ?? [])

function closeEditor() {
  if (locked.value) return
  if ((dirty.value || file.value) && !window.confirm(t('Leave without saving these changes?', 'Quitter sans enregistrer ces modifications ?'))) return
  emit('close')
}

function choosePhoto(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null
}

function clearPreview() {
  previewVersion++
  if (preview.value) URL.revokeObjectURL(preview.value.url)
  preview.value = null
  previewLoading.value = false
}

onBeforeUnmount(clearPreview)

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
  const query = draft.value.barcode.trim() || draft.value.name.trim() || draft.value.nameFr.trim()
  if (query.length < 2) {
    failure.value = t('Enter a product name or barcode to compare existing packs.', 'Saisissez un nom ou un code-barres pour comparer les articles existants.')
    return
  }
  failure.value = ''
  comparing.value = true
  compareSelection.value = null
  try {
    const response = await props.request<unknown>(packSearch({ query, category: '', status: '', brandId: '', missingCover: false, page: 0 }, 10))
    comparisons.value = libraryPage<LibraryPack>(response, 0, 10).items.map(value => libraryPack(value)).filter(value => value.id !== item.value?.id)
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
    if (operation.kind === 'upload') { file.value = null; fileInputKey.value++ }
    if (operation.kind === 'remove') clearPreview()
    pending.value = null
    previousVersion.value = null
    conflicting.value = false
    confirmationOpen.value = null
    notice.value = operation.kind === 'publish' ? t('Article published in the Product Library.', 'Article publié dans la bibliothèque de produits.')
      : operation.kind === 'retire' ? t('Article retired from new selection.', 'Article retiré de la sélection pour les nouvelles offres.')
      : t('Changes saved.', 'Modifications enregistrées.')
    emit('saved', next)
  } catch (error) {
    failure.value = libraryError(error, t('The change could not be confirmed.', 'La modification n’a pas pu être confirmée.'))
    if (!isTemporaryAdminFailure(error)) pending.value = null
    conflicting.value = error instanceof AdminRequestError && (error.status === 412 || error.code?.includes('stale') === true)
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
    confirmationOpen.value = null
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
  if (!props.canEdit || locked.value || conflicting.value) return
  if (!reason.value.trim()) {
    failure.value = t('Enter a reason for the change.', 'Saisissez un motif pour la modification.')
    return
  }
  const current = item.value
  const key = crypto.randomUUID()
  try {
    const body = packWrite(draft.value, reason.value, key, current?.revision)
    void perform({ path: current ? packPath(current.id) : packagedItemsPath,
      method: current ? 'PATCH' : 'POST', body, keepDraft: false, kind: 'save', itemId: current?.id })
  } catch (error) {
    failure.value = libraryError(error, t('Check the item details.', 'Vérifiez les données de l’article.'))
  }
}

function uploadPhoto() {
  const current = item.value
  const photo = file.value
  if (!current || !photo || !props.canEdit || locked.value || conflicting.value || !mediaSource.value.trim()) return
  if (photo.type !== 'image/jpeg' || !/\.jpe?g$/i.test(photo.name) || photo.size < 1 || photo.size > 8 * 1024 * 1024) {
    failure.value = new AdminDisplayError('Choose a JPEG up to 8 MiB.', 'Choisissez une image JPEG de 8 Mio maximum.').displayMessage()
    return
  }
  const body = new FormData()
  body.set('file', photo)
  body.set('expectedRevision', String(current.revision))
  body.set('idempotencyKey', crypto.randomUUID())
  body.set('reason', mediaSource.value.trim())
  void perform({ path: packPath(current.id, '/images'), method: 'POST', body, keepDraft: true, kind: 'upload', itemId: current.id })
}

function approvePhoto(image: PackImage, makeCover: boolean) {
  const current = item.value
  if (!current || !props.canPublish || locked.value || conflicting.value || !exactPhoto.value || !mediaSource.value.trim()) return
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

async function addFamily(replay = false) {
  if (!props.canEdit || saving.value || (!replay && (!newFamilyName.value.trim() || !draft.value.category || !reason.value.trim()))) return
  const body = replay ? pendingFamily.value : { name: newFamilyName.value.trim(), category: draft.value.category, aliases: [], idempotencyKey: crypto.randomUUID(), reason: reason.value.trim() }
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
  if (!current || !props.canPublish || locked.value || conflicting.value || dirty.value || !reason.value.trim()) return
  if (action === 'publish' && (current.status !== 'DRAFT' || current.requirements.length)) return
  if (action === 'retire' && current.status === 'RETIRED') return
  void perform({ path: packPath(current.id, `/${action}`), method: 'POST',
    body: { expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(), reason: reason.value.trim(),
      ...(action === 'retire' && replacementId.value.trim() ? { replacementItemId: replacementId.value.trim() } : {}) },
    keepDraft: true, kind: action, itemId: current.id })
}
</script>

<template>
  <div class="pack-editor">
    <div class="section-caption pack-editor-heading">
      <div>
        <button type="button" class="text-button" :disabled="locked" @click="closeEditor">
          {{ t('Back to Product Library', 'Retour à la bibliothèque de produits') }}
        </button>
        <h3>{{ item ? packTitle(item) : t('New packaged item', 'Nouvel article emballé') }}</h3>
        <p v-if="item">
          <CopyableReference :reference="item.id" :label="t('Copy item reference', 'Copier la référence de l’article')" plain />
          · {{ packStateLabel(item.status) }}
        </p>
      </div>
      <p v-if="liveSummary" class="pack-summary">{{ liveSummary }}</p>
    </div>

    <nav class="pack-editor-tabs" :aria-label="t('Packaged item sections', 'Sections de l’article emballé')">
      <button v-for="entry in sections" :key="entry.id" type="button" class="secondary"
        :aria-current="section === entry.id ? 'page' : undefined" @click="section = entry.id">{{ entry.label }}</button>
    </nav>

    <p v-if="failure" class="error-text" role="alert">{{ failure }}</p>
    <div v-if="pending && !saving" class="pack-notice" role="status">
      <p>{{ t('The server may have received this change. Retry with the same details or review the saved version.', 'Le serveur a peut-être reçu cette modification. Réessayez avec les mêmes informations ou vérifiez la version enregistrée.') }}</p>
      <button type="button" class="secondary" @click="perform(pending)">{{ t('Retry same request', 'Relancer la même demande') }}</button>
      <button v-if="item" type="button" class="text-button" @click="reviewLatest">{{ t('Review saved version', 'Vérifier la version enregistrée') }}</button>
    </div>
    <button v-if="pendingFamily && !saving" type="button" class="secondary" @click="addFamily(true)">{{ t('Retry family creation', 'Relancer la création de la famille') }}</button>
    <button v-if="conflicting" type="button" class="secondary" :disabled="saving" @click="reviewLatest">
      {{ t('Review saved version', 'Vérifier la version enregistrée') }}
    </button>
    <p v-if="previousVersion" class="pack-notice" role="status">
      {{ t('Saved version', 'Version enregistrée') }} {{ previousVersion.revision }} · {{ packTitle(previousVersion) }} · {{ previousVersion.packSummary }}.
      {{ t('Your fields are still here. Compare before saving again.', 'Vos champs sont conservés. Comparez les versions avant d’enregistrer à nouveau.') }}
    </p>
    <p v-if="notice" class="pack-notice" role="status">{{ notice }}</p>

    <fieldset v-if="section === 'identity'" class="pack-fields" :disabled="locked || !canEdit">
      <legend>{{ t('Product identity', 'Identité du produit') }}</legend>
      <label>{{ t('Product title', 'Nom du produit') }}
        <input v-model="draft.name" maxlength="180" autocomplete="off" :placeholder="t('e.g. Spring water', 'Ex. Eau de source')" />
      </label>
      <label>{{ t('French title (optional)', 'Nom en français (facultatif)') }}
        <input v-model="draft.nameFr" maxlength="180" autocomplete="off" :placeholder="t('e.g. Eau de source', 'Ex. Eau de source')" />
      </label>
      <label>{{ t('Brand', 'Marque') }}
        <select v-model="draft.brandId" :aria-label="t('Brand', 'Marque')" :disabled="draft.unbranded || !editingExactPack">
          <option value="">{{ t('Choose a brand', 'Choisir une marque') }}</option>
          <option v-if="brandMissing" :value="draft.brandId">{{ item?.brand || draft.brandId }}</option>
          <option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option>
        </select>
      </label>
      <button v-if="moreBrands" type="button" class="text-button" @click="emit('loadMoreBrands')">{{ t('More brands', 'Plus de marques') }}</button>
      <label class="pack-check"><input v-model="draft.unbranded" type="checkbox" :disabled="!editingExactPack" />{{ t('Unbranded item', 'Article sans marque') }}</label>
      <label>{{ t('Variant or formulation', 'Variante ou formulation') }}
        <input v-model="draft.variant" maxlength="100" :disabled="!editingExactPack"
          :placeholder="t('e.g. Still · Glass bottle', 'Ex. Plate · Bouteille en verre')" />
      </label>
      <div class="pack-field">
        <label>{{ t('Barcode (optional)', 'Code-barres (facultatif)') }}
          <input v-model="draft.barcode" inputmode="numeric" maxlength="14" autocomplete="off"
            :disabled="!editingExactPack && Boolean(item?.barcode)" aria-describedby="pack-barcode-hint"
            :placeholder="t('Digits printed on the pack', 'Chiffres imprimés sur l’emballage')" />
        </label>
        <small id="pack-barcode-hint" class="subtle">{{ t('Use the code on the selling pack and keep leading zeros.', 'Recopiez le code de l’emballage vendu, y compris les zéros au début.') }}</small>
      </div>
      <label>{{ t('Description (optional)', 'Description (facultative)') }}
        <textarea v-model="draft.description" maxlength="2000" rows="3"
          :placeholder="t('e.g. Still spring water in a 500 mL bottle.', 'Ex. Eau de source plate en bouteille de 500 mL.')" />
      </label>
      <label>{{ t('French description (optional)', 'Description en français (facultative)') }}
        <textarea v-model="draft.descriptionFr" maxlength="2000" rows="3"
          :placeholder="t('e.g. Eau de source plate en bouteille de 500 mL.', 'Ex. Eau de source plate en bouteille de 500 mL.')" />
      </label>
      <label class="pack-wide">{{ t('Search aliases, one per line', 'Alias de recherche, un par ligne') }}
        <textarea v-model="draft.aliases" maxlength="2000" rows="2"
          :placeholder="t('e.g. bottled spring water', 'Ex. eau de source en bouteille')" />
      </label>
    </fieldset>

    <fieldset v-if="section === 'pack'" class="pack-fields" :disabled="locked || !canEdit">
      <legend>{{ t('Pack and classification', 'Conditionnement et classification') }}</legend>
      <label>{{ t('Category', 'Catégorie') }}
        <select v-model="draft.category" :aria-label="t('Category', 'Catégorie')" :disabled="!editingExactPack" @change="draft.familyId = ''; draft.subcategory = ''">
          <option value="">{{ t('Choose a category', 'Choisir une catégorie') }}</option>
          <option v-if="categoryMissing" :value="draft.category">{{ draft.category }}</option>
          <option v-for="category in categories" :key="category.key" :value="category.key">{{ category.title }}</option>
        </select>
      </label>
      <label>{{ t('Subcategory', 'Sous-catégorie') }}
        <input v-model="draft.subcategory" maxlength="100" :disabled="!editingExactPack" :placeholder="t('e.g. beverages', 'Ex. beverages')" />
      </label>
      <label>{{ t('Product family', 'Famille de produits') }}
        <select v-model="draft.familyId" :aria-label="t('Product family', 'Famille de produits')" :disabled="!editingExactPack">
          <option value="">{{ t('Choose a product family', 'Choisir une famille de produits') }}</option>
          <option v-if="familyMissing" :value="draft.familyId">{{ draft.familyId }}</option>
          <option v-for="family in familyChoices" :key="family.id" :value="family.id">{{ family.name }}</option>
        </select>
      </label>
      <div v-if="canEdit && editingExactPack" class="pack-family-create">
        <button type="button" class="text-button" :disabled="!draft.category" @click="addingFamily = !addingFamily">{{ t('Create family', 'Créer une famille') }}</button>
        <label v-if="addingFamily">{{ t('Family name', 'Nom de la famille') }}
          <input v-model="newFamilyName" maxlength="180" :placeholder="t('e.g. Water', 'Ex. Eau')" />
        </label>
        <button v-if="addingFamily" type="button" class="secondary" :disabled="!newFamilyName.trim() || !reason.trim()" @click="addFamily()">{{ t('Add under selected category', 'Ajouter à la catégorie choisie') }}</button>
      </div>
      <label>{{ t('Packaging form', 'Type d’emballage') }}
        <select v-model="draft.packType" :aria-label="t('Packaging form', 'Type d’emballage')" :disabled="!editingExactPack">
          <option value="">{{ t('Choose an option', 'Choisir une option') }}</option>
          <option v-for="form in packForms" :key="form" :value="form">{{ packFormLabel(form) }}</option>
        </select>
      </label>
      <label>{{ t('Net amount per item', 'Quantité nette par article') }}
        <input v-model="draft.netQuantity" inputmode="decimal" maxlength="20" :disabled="!editingExactPack"
          :placeholder="t('e.g. 500 or 18.9', 'Ex. 500 ou 18,9')" />
      </label>
      <label>{{ t('Unit of measure', 'Unité de mesure') }}
        <select v-model="draft.netUnit" :aria-label="t('Unit of measure', 'Unité de mesure')" :disabled="!editingExactPack">
          <option value="">{{ t('Choose a unit', 'Choisir une unité') }}</option>
          <option v-for="unit in packUnits" :key="unit" :value="unit">{{ unitLabel[unit] }}</option>
        </select>
      </label>
      <label>{{ t('Items in one selling pack', 'Nombre d’articles dans le lot vendu') }}
        <input v-model="draft.packCount" inputmode="numeric" maxlength="8" :disabled="!editingExactPack"
          :placeholder="t('e.g. 1 for a bottle, 12 for a carton', 'Ex. 1 par bouteille, 12 par carton')" />
      </label>
      <div class="pack-field">
        <label>{{ t('Gross delivery weight (g, optional)', 'Poids brut pour la livraison (g, facultatif)') }}
          <input v-model="draft.grossWeightGrams" inputmode="numeric" maxlength="10" aria-describedby="pack-weight-hint"
            :placeholder="t('e.g. 545', 'Ex. 545')" />
        </label>
        <small id="pack-weight-hint" class="subtle">{{ t('Weigh the whole selling pack, including its packaging.', 'Pesez le lot vendu au complet, emballage compris.') }}</small>
      </div>
    </fieldset>

    <div v-if="section === 'identity' || section === 'pack'" class="pack-comparison">
      <p v-if="!editingExactPack" class="subtle">{{ t('Create a separate item for a different brand, formulation, size or selling pack.', 'Créez un article distinct si la marque, la formulation, la taille ou le lot vendu diffère.') }}</p>
      <button type="button" class="secondary" :disabled="comparing || saving" @click="comparePacks">{{ t('Compare similar items', 'Comparer les articles similaires') }}</button>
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
      <p v-if="!item" class="subtle">{{ t('Save the item before adding photos.', 'Enregistrez l’article avant d’ajouter des photos.') }}</p>
      <template v-else>
        <p class="subtle">{{ t('Review the exact brand, formulation, packaging and amount before approving an image.', 'Vérifiez la marque, la formulation, l’emballage et la quantité exacts avant d’approuver une photo.') }}</p>
        <p v-if="!item.images.length" class="subtle">{{ t('No photos have been added.', 'Aucune photo n’a été ajoutée.') }}</p>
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
        <fieldset v-if="canEdit || canPublish" class="pack-fields" :disabled="locked || conflicting">
          <legend>{{ t('Add or review a photo', 'Ajouter ou examiner une photo') }}</legend>
          <label v-if="canEdit">{{ t('JPEG file (up to 8 MiB)', 'Fichier JPEG (8 Mio maximum)') }}
            <input :key="fileInputKey" type="file" accept="image/jpeg,.jpg,.jpeg" @change="choosePhoto" />
          </label>
          <label>{{ t('Image source or review reason', 'Source de l’image ou motif de validation') }}
            <textarea v-model="mediaSource" maxlength="300" rows="2"
              :placeholder="t('e.g. Photo of the exact pack taken by our team', 'Ex. Photo de l’emballage exact prise par notre équipe')" />
          </label>
          <label v-if="canPublish" class="pack-check pack-wide"><input v-model="exactPhoto" type="checkbox" />{{ t('I reviewed the selected photo and confirmed it matches this exact pack.', 'J’ai vérifié que la photo sélectionnée correspond exactement à cet emballage.') }}</label>
          <button v-if="canEdit" type="button" class="secondary" :disabled="!file || !mediaSource.trim()" @click="uploadPhoto">{{ t('Upload for review', 'Importer pour validation') }}</button>
        </fieldset>
      </template>
    </section>

    <section v-if="section === 'publishing'" class="pack-publication" :aria-label="t('Publication status', 'État de publication')">
      <p v-if="!item" class="subtle">{{ t('Save a draft to check what publication requires.', 'Enregistrez un brouillon pour voir ce qui manque avant publication.') }}</p>
      <template v-else>
        <p><strong>{{ packStateLabel(item.status) }}</strong> · {{ item.linkedOfferCount }} {{ t('linked shop offers', 'offres de boutique liées') }}</p>
        <ul v-if="item.requirements.length && item.status === 'DRAFT'">
          <li v-for="code in item.requirements" :key="code">{{ publishRequirement(code) }}</li>
        </ul>
        <p v-if="item.status === 'RETIRED'" class="subtle">{{ t('Sellers can no longer choose this item for a new offer. Existing offer and order references remain available.', 'Les vendeurs ne peuvent plus choisir cet article pour une nouvelle offre. Les références des offres et commandes existantes restent disponibles.') }}</p>
        <p v-if="item.replacementItemId" class="subtle">{{ t('Published replacement', 'Article de remplacement publié') }} · <CopyableReference :reference="item.replacementItemId" :label="t('Copy replacement reference', 'Copier la référence de remplacement')" plain /></p>
        <p v-if="!canPublish && item.status !== 'RETIRED'" class="subtle">{{ t('A staff manager or owner can change publication.', 'Un responsable du personnel ou un propriétaire peut modifier la publication.') }}</p>
        <p v-if="dirty" class="subtle">{{ t('Save your edits before changing publication.', 'Enregistrez vos modifications avant de changer la publication.') }}</p>
        <div v-if="canPublish && item.status !== 'RETIRED'" class="pack-actions">
          <button v-if="item.status === 'DRAFT'" type="button" class="primary" :disabled="Boolean(item.requirements.length) || dirty || locked || conflicting" @click="confirmationOpen = 'publish'">{{ t('Review publication', 'Vérifier la publication') }}</button>
          <button type="button" class="secondary" :disabled="dirty || locked || conflicting" @click="confirmationOpen = 'retire'">{{ t('Review retirement', 'Vérifier le retrait') }}</button>
        </div>
        <div v-if="confirmationOpen" class="pack-notice">
          <p v-if="confirmationOpen === 'publish'">{{ t('Publish this exact pack so sellers can choose it when creating an offer?', 'Publier cet article pour que les vendeurs puissent le choisir en créant une offre ?') }}</p>
          <template v-else>
            <p>{{ t('Retire this pack from new selection? Existing offers and orders keep their history.', 'Retirer cet article de la sélection ? Les offres et commandes existantes conservent leur historique.') }}</p>
            <label>{{ t('Published replacement reference (optional)', 'Référence de l’article de remplacement publié (facultative)') }}
              <input v-model="replacementId" maxlength="128" :disabled="locked"
                :placeholder="t('Paste the published item reference', 'Collez la référence de l’article publié')" />
            </label>
          </template>
          <div class="pack-actions">
            <button type="button" class="primary" :disabled="locked || !reason.trim()" @click="changePublication(confirmationOpen)">
              {{ confirmationOpen === 'publish' ? t('Confirm publication', 'Confirmer la publication') : t('Confirm retirement', 'Confirmer le retrait') }}
            </button>
            <button type="button" class="secondary" :disabled="locked" @click="confirmationOpen = null">{{ t('Cancel', 'Annuler') }}</button>
          </div>
        </div>
      </template>
    </section>

    <form v-if="section !== 'photos' && (canEdit || canPublish)" class="pack-save" @submit.prevent="saveDraft">
      <label>{{ t('Reason for change', 'Motif de la modification') }}
        <input v-model="reason" maxlength="1000" :disabled="locked"
          :placeholder="t('e.g. Pack size checked on the label', 'Ex. Quantité vérifiée sur l’emballage')" />
      </label>
      <button v-if="canEdit" type="submit" class="primary" :disabled="locked || conflicting || (!dirty && Boolean(item))">
        {{ saving ? t('Saving…', 'Enregistrement…') : !item || item.status === 'DRAFT' ? t('Save draft', 'Enregistrer le brouillon') : t('Save changes', 'Enregistrer les modifications') }}
      </button>
    </form>
  </div>
</template>

<style scoped>
.pack-editor { display: grid; gap: .9rem; }
.pack-editor-heading { margin: 0; gap: 1rem; }
.pack-editor-heading h3 { margin: .4rem 0 .25rem; }
.pack-editor-heading p { margin: 0; }
.pack-summary { align-self: flex-start; background: var(--surface-dim); padding: .5rem .75rem; border-radius: .55rem; font-weight: 650; }
.pack-editor-tabs, .pack-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.pack-editor-tabs [aria-current] { border-color: var(--accent); background: var(--surface-dim); }
.pack-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: .75rem; padding: .8rem 1rem 1rem; border: 1px solid var(--line); border-radius: .55rem; margin: 0; }
.pack-fields legend { font-weight: 700; padding-inline: .35rem; }
.pack-fields label, .pack-save label { display: grid; gap: .3rem; min-width: 0; }
.pack-field { display: grid; align-content: start; gap: .3rem; min-width: 0; }
.pack-fields label.pack-check { display: flex; align-items: center; gap: .5rem; }
.pack-check input { flex: 0 0 auto; width: 1rem; min-height: 0; }
.pack-wide { grid-column: 1 / -1; }
.pack-notice { padding: .75rem; border: 1px solid var(--line); border-radius: .55rem; background: var(--surface-dim); }
.pack-notice p { margin: 0 0 .5rem; }
.pack-image-list { display: grid; gap: .5rem; list-style: none; padding: 0; }
.pack-image-list li { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; padding: .6rem; border: 1px solid var(--line); border-radius: .45rem; }
.pack-image-list li > div { margin-right: auto; }
.pack-image-list small { display: block; color: var(--muted); }
.pack-photo-preview img { display: block; max-width: min(100%, 22rem); max-height: 19rem; object-fit: contain; border-radius: .5rem; }
.pack-save { display: flex; align-items: end; flex-wrap: wrap; gap: .6rem; }
.pack-save label { flex: 1 1 16rem; }
</style>
