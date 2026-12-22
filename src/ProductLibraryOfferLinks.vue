<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CooperativeMerchantPicker from './CooperativeMerchantPicker.vue'
import CopyableReference from './CopyableReference.vue'
import type { AdminControlRequest } from './adminControls'
import { formatAdminCode } from './adminControlCopy'
import type { AdminDirectoryPage } from './adminDirectory'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { adminLanguage, t } from './adminLocale'
import {
  displayPackSummary, libraryPack, packBrand, packDraft, packFormLabel, packForms, packPath, packTitle, packUnits,
  type LibraryBrand, type LibraryCategory, type LibraryFamily, type LibraryPack,
} from './adminPackagedItems'
import {
  emptyReviewEvidence, offerReviewSearch, packagedOfferLinksPath, readReviewPreview, reviewCode,
  reviewEvidence, reviewNeedsReload, reviewOfferPage, reviewWriteError, unbrandedEvidence, verifyReviewWrite,
  type ReviewCandidate, type ReviewEvidence, type ReviewOffer, type ReviewPreview, type ReviewWrite,
} from './adminPackagedOfferLinks'
import { referenceText } from './adminReferences'
import type { CooperativeMerchant } from './cooperativeForm'
import { formatPaymentCfa } from './paymentDisplay'

const props = defineProps<{
  request: AdminControlRequest
  active: boolean
  refreshKey: number
  canWrite: boolean
  brands: readonly LibraryBrand[]
  categories: readonly LibraryCategory[]
  families: readonly LibraryFamily[]
  moreBrands: boolean
}>()
const emit = defineEmits<{ changed: []; loadMoreBrands: [] }>()
const shops = ref<CooperativeMerchant[]>([])
const shop = computed(() => shops.value[0])
const query = ref('')
const filters = ref({ query: '', page: 0 })
const result = ref<AdminDirectoryPage<ReviewOffer>>()
const listLoading = ref(false)
const listError = ref('')
const listRetry = ref(0)
const searchInput = ref<HTMLInputElement>()
const reviewHeading = ref<HTMLElement>()
const confirmHeading = ref<HTMLElement>()
const shopHeading = ref<HTMLElement>()
const selectedOffer = ref<ReviewOffer>()
const evidence = ref(emptyReviewEvidence())
const preview = ref<ReviewPreview>()
const reviewedEvidence = shallowRef<ReviewEvidence>()
const evidenceSnapshot = ref('')
const previewLoading = ref(false)
const previewError = ref('')
const linkedItem = ref<LibraryPack>()
const linkedItemUnavailable = ref(false)
const confirmation = shallowRef<{ kind: 'approve'; candidate: ReviewCandidate } | { kind: 'reverse' }>()
const reason = ref('')
const confirmed = ref(false)
const pendingWrite = shallowRef<ReviewWrite>()
const saving = ref(false)
const writeError = ref('')
const notice = ref('')
const auditReference = ref('')
let previewRequest = 0

const current = computed(() => preview.value?.offer ?? selectedOffer.value)
const modifiedEvidence = computed(() => evidenceSnapshot.value !== JSON.stringify(evidence.value))
const exactCandidates = computed(() => preview.value?.candidates.filter(candidate => candidate.decision === 'EXACT') ?? [])
const otherCandidates = computed(() => preview.value?.candidates.filter(candidate => candidate.decision !== 'EXACT') ?? [])
const currentLink = computed(() => preview.value?.currentLinkId ?? current.value?.currentLinkId)
const canApprove = computed(() => props.canWrite && !current.value?.productLibraryItemId &&
  Boolean(preview.value?.reviewToken) && !preview.value?.conflicts.length && !modifiedEvidence.value && !previewLoading.value && !pendingWrite.value)
const canReverse = computed(() => props.canWrite && Boolean(current.value?.productLibraryItemId && currentLink.value) &&
  Boolean(preview.value) && !previewLoading.value && !pendingWrite.value)

const shopReference = computed(() => shop.value ? referenceText(shop.value, 'id', '') : '')
const currentCategory = computed(() => props.categories.find(category => category.key === current.value?.category)?.title)
const currentFamily = computed(() => props.families.find(family => family.id === current.value?.familyId)?.name)

watch(shop, chosenShop => {
  query.value = ''
  filters.value = { query: '', page: 0 }
  resetReview()
  if (chosenShop) void nextTick(() => searchInput.value?.focus())
})
watch(filters, () => { result.value = undefined }, { flush: 'sync' })
watch([shop, filters, listRetry, () => props.refreshKey, () => props.active], async (_, __, onCleanup) => {
  let isCurrent = true
  onCleanup(() => { isCurrent = false })
  const merchant = shop.value
  const filter = filters.value
  if (!props.active || !merchant) {
    listLoading.value = false
    return
  }
  listLoading.value = true
  listError.value = ''
  try {
    const response = await props.request<unknown>(offerReviewSearch(merchant.id, filter.query, filter.page))
    if (isCurrent) result.value = reviewOfferPage(response, merchant.id, filter.page)
  } catch (error) {
    if (isCurrent) listError.value = displayAdminError(error,
      t('Could not load offers for this shop.', 'Impossible de charger les offres de cette boutique.'))
  } finally {
    if (isCurrent) listLoading.value = false
  }
}, { immediate: true })
watch(evidence, () => { if (!pendingWrite.value) closeConfirmation() }, { deep: true })
onBeforeUnmount(() => { previewRequest++ })

function resetReview() {
  previewRequest++
  selectedOffer.value = undefined
  preview.value = undefined
  reviewedEvidence.value = undefined
  previewLoading.value = false
  previewError.value = ''
  linkedItem.value = undefined
  linkedItemUnavailable.value = false
  notice.value = ''
  auditReference.value = ''
  evidence.value = emptyReviewEvidence()
  closeConfirmation()
}

function changeShop() {
  if (saving.value || pendingWrite.value) return
  shops.value = []
  void nextTick(() => shopHeading.value?.focus())
}

function submitSearch() {
  filters.value = { query: query.value.trim(), page: 0 }
}

function pageTo(page: number) {
  filters.value = { ...filters.value, page }
}

function openReview(offer: ReviewOffer) {
  resetReview()
  selectedOffer.value = offer
  void nextTick(() => reviewHeading.value?.focus())
  void runPreview()
}

function backToOffers() {
  if (saving.value || pendingWrite.value) return
  resetReview()
  listRetry.value++
  void nextTick(() => searchInput.value?.focus())
}

function closeConfirmation() {
  confirmation.value = undefined
  reason.value = ''
  confirmed.value = false
  writeError.value = ''
}

async function runPreview() {
  const offer = selectedOffer.value
  if (!offer || saving.value || pendingWrite.value) return
  closeConfirmation()
  previewError.value = ''
  const requestId = ++previewRequest
  const snapshot = JSON.stringify(evidence.value)
  preview.value = undefined
  linkedItem.value = undefined
  linkedItemUnavailable.value = false
  try {
    const verifiedEvidence = reviewEvidence(evidence.value)
    previewLoading.value = true
    const response = await props.request<unknown>(`${packagedOfferLinksPath}/preview`, true, 'POST', {
      merchantId: offer.merchantId, productId: offer.productId, evidence: verifiedEvidence,
    })
    if (requestId !== previewRequest) return
    const received = readReviewPreview(response, offer.merchantId, offer.productId)
    preview.value = received
    reviewedEvidence.value = verifiedEvidence
    evidenceSnapshot.value = snapshot
    const linkedPack = received.offer.productLibraryItemId
    if (linkedPack) {
      try {
        const response = await props.request<unknown>(packPath(linkedPack))
        if (requestId === previewRequest) linkedItem.value = libraryPack(response, linkedPack)
      } catch {
        if (requestId === previewRequest) linkedItemUnavailable.value = true
      }
    }
  } catch (error) {
    if (requestId === previewRequest) previewError.value = displayAdminError(error,
      t('Could not review this offer. Try again.', 'Impossible de vérifier cette offre. Réessayez.'))
  } finally {
    if (requestId === previewRequest) previewLoading.value = false
  }
}

function startApproval(candidate: ReviewCandidate) {
  if (!canApprove.value || candidate.decision !== 'EXACT' || candidate.item.status !== 'PUBLISHED') return
  closeConfirmation()
  confirmation.value = { kind: 'approve', candidate }
  void nextTick(focusConfirmation)
}

function startReversal() {
  if (!canReverse.value) return
  closeConfirmation()
  confirmation.value = { kind: 'reverse' }
  void nextTick(focusConfirmation)
}

function focusConfirmation() {
  confirmHeading.value?.focus({ preventScroll: true })
  confirmHeading.value?.scrollIntoView({ block: 'center' })
}

function submitWrite() {
  const intent = confirmation.value
  const offer = current.value
  const validReason = reason.value.trim()
  if (!props.canWrite || !intent || !offer || !confirmed.value || !validReason || pendingWrite.value) return
  const scope = {
    merchantId: offer.merchantId, productId: offer.productId, expectedOfferRevision: offer.revision,
    reason: validReason, idempotencyKey: crypto.randomUUID(),
  }
  if (intent.kind === 'approve') {
    const token = preview.value?.reviewToken
    if (!canApprove.value || !token || !reviewedEvidence.value) return
    pendingWrite.value = { kind: 'approve', body: { ...scope, itemId: intent.candidate.item.id,
      expectedItemRevision: intent.candidate.item.revision, reviewToken: token, evidence: reviewedEvidence.value } }
  } else {
    const linkId = currentLink.value
    if (!canReverse.value || !linkId) return
    pendingWrite.value = { kind: 'reverse', body: { ...scope, linkId } }
  }
  void sendWrite()
}

async function sendWrite() {
  const operation = pendingWrite.value
  if (!operation || saving.value || !props.canWrite) return
  saving.value = true
  writeError.value = ''
  let newPreview = false
  try {
    const response = await props.request<unknown>(`${packagedOfferLinksPath}/${operation.kind}`, true, 'POST', operation.body)
    const updated = verifyReviewWrite(response, operation)
    if (selectedOffer.value && updated.revision !== undefined) {
      selectedOffer.value = { ...selectedOffer.value, revision: updated.revision,
        productLibraryItemId: updated.productLibraryItemId, currentLinkId: updated.currentLinkId }
    }
    preview.value = undefined
    auditReference.value = updated.auditId ?? ''
    pendingWrite.value = undefined
    closeConfirmation()
    notice.value = operation.kind === 'approve'
      ? t('Offer linked to the packaged item. The change was recorded in the audit log.', 'Offre liée à l’article emballé. La modification figure dans le journal d’audit.')
      : t('The reviewed link was reversed. The change was recorded in the audit log.', 'Le lien vérifié a été annulé. La modification figure dans le journal d’audit.')
    listRetry.value++
    newPreview = true
    emit('changed')
  } catch (error) {
    writeError.value = reviewWriteError(error)
    const rejected = error instanceof AdminRequestError && [400, 403, 422].includes(error.status ?? 0)
    if (reviewNeedsReload(error) || rejected) {
      pendingWrite.value = undefined
      confirmation.value = undefined
      preview.value = undefined
      linkedItem.value = undefined
      notice.value = ''
      auditReference.value = ''
      listRetry.value++
    }
  } finally {
    saving.value = false
  }
  if (newPreview) await runPreview()
}

function packSummary(item: LibraryPack) {
  return displayPackSummary(packDraft(item)) || item.packSummary || '—'
}
function candidateState(candidate: ReviewCandidate) {
  switch (candidate.decision) {
    case 'EXACT': return t('Exact match', 'Correspondance exacte')
    case 'NEAR_MATCH': return t('Near match', 'Correspondance proche')
    case 'CONFLICT': return t('Conflicting pack', 'Conditionnement incompatible')
  }
}
function offerState(offer: ReviewOffer) {
  return offer.productLibraryItemId ? t('Linked', 'Liée') : t('Unlinked', 'Sans lien')
}
</script>

<template>
  <div class="offer-link-review">
    <div v-if="!selectedOffer" class="section-caption review-heading">
      <div>
        <h3 ref="shopHeading" tabindex="-1">{{ t('Review existing offers', 'Vérifier les offres existantes') }}</h3>
        <p>{{ t('Choose a shop and verify its offers against published packs, one offer at a time.',
          'Choisissez une boutique et vérifiez ses offres une par une à partir des articles emballés publiés.') }}</p>
      </div>
    </div>

    <template v-if="!shop">
      <CooperativeMerchantPicker v-model="shops" :request="request" :excluded-ids="[]" :limit="1" :disabled="false" />
    </template>
    <template v-else-if="!selectedOffer">
      <div class="review-scope">
        <AdminIcon name="storefront" :size="19" />
        <strong>{{ shop.name }}</strong>
        <CopyableReference v-if="shopReference" :reference="shopReference" :label="t('Copy shop reference', 'Copier la référence de la boutique')" plain />
        <button type="button" class="text-button" @click="changeShop">{{ t('Change shop', 'Changer de boutique') }}</button>
      </div>
      <form class="review-search" @submit.prevent="submitSearch">
        <label class="search-field">
          <AdminIcon name="search" :size="17" />
          <input ref="searchInput" v-model="query" type="search" maxlength="160" :placeholder="t('Offer name or reference', 'Nom ou référence de l’offre')"
            :aria-label="t('Offer name or reference', 'Nom ou référence de l’offre')" />
        </label>
        <button class="secondary" type="submit">{{ t('Find offers', 'Rechercher des offres') }}</button>
      </form>
      <p v-if="listLoading" role="status" class="subtle">{{ t('Loading shop offers…', 'Chargement des offres de la boutique…') }}</p>
      <p v-else-if="listError" role="alert" class="error-text">{{ listError }} <button type="button" class="text-button" @click="listRetry++">{{ t('Retry', 'Réessayer') }}</button></p>
      <p v-else-if="result && !result.items.length" class="subtle">{{ t('No offers match this search.', 'Aucune offre ne correspond à cette recherche.') }}</p>
      <div v-else-if="result?.items.length" class="resource-table-wrap">
        <table class="resource-table review-list">
          <thead><tr>
            <th scope="col">{{ t('Offer', 'Offre') }}</th><th scope="col">{{ t('Price', 'Prix') }}</th>
            <th scope="col">{{ t('Pack link', 'Lien au conditionnement') }}</th>
            <th scope="col"><span class="sr-only">{{ t('Review offer', 'Vérifier l’offre') }}</span></th>
          </tr></thead>
          <tbody><tr v-for="offer in result.items" :key="offer.productId">
            <td><strong>{{ offer.name }}</strong><small v-if="offer.productPublicReference">
              <CopyableReference :reference="offer.productPublicReference" :label="t('Copy offer reference', 'Copier la référence de l’offre')" plain /></small></td>
            <td>{{ offer.priceCfa == null ? '—' : formatPaymentCfa(offer.priceCfa, adminLanguage) }}</td>
            <td><span class="review-tag" :class="{ 'review-positive': offer.productLibraryItemId }">{{ offerState(offer) }}</span></td>
            <td><button class="text-button" type="button" @click="openReview(offer)">{{ t('Review offer', 'Vérifier l’offre') }} <AdminIcon name="chevron_right" :size="15" /></button></td>
          </tr></tbody>
        </table>
      </div>
      <nav v-if="result && (result.page > 0 || result.hasNext)" class="review-pages" :aria-label="t('Offer pages', 'Pages d’offres')">
        <button type="button" class="secondary" :disabled="!result.page || listLoading" @click="pageTo(result.page - 1)">{{ t('Previous', 'Précédent') }}</button>
        <span>{{ t('Page', 'Page') }} {{ result.page + 1 }}</span>
        <button type="button" class="secondary" :disabled="!result.hasNext || listLoading" @click="pageTo(result.page + 1)">{{ t('Next', 'Suivant') }}</button>
      </nav>
    </template>

    <template v-else-if="current">
      <div class="review-navigation"><button type="button" class="text-button" :disabled="saving || Boolean(pendingWrite)" @click="backToOffers">{{ t('Back to shop offers', 'Retour aux offres de la boutique') }}</button></div>
      <div class="review-card review-offer-card">
        <div class="review-heading section-caption">
          <div>
            <h3 ref="reviewHeading" tabindex="-1">{{ current.name }}</h3>
            <p>{{ current.merchantName }} <span v-if="current.productPublicReference">· {{ current.productPublicReference }}</span></p>
          </div>
          <span class="review-tag" :class="{ 'review-positive': current.productLibraryItemId }">{{ offerState(current) }}</span>
        </div>
        <dl class="review-details">
          <div><dt>{{ t('Seller price', 'Prix vendeur') }}</dt><dd>{{ current.priceCfa == null ? '—' : formatPaymentCfa(current.priceCfa, adminLanguage) }}</dd></div>
          <div><dt>{{ t('Offer status', 'État de l’offre') }}</dt><dd>{{ formatAdminCode(current.status, adminLanguage) }}<span v-if="current.outOfStock"> · {{ t('Out of stock', 'En rupture de stock') }}</span></dd></div>
          <div v-if="currentCategory || current.subcategory"><dt>{{ t('Category', 'Catégorie') }}</dt><dd>{{ [currentCategory, current.subcategory].filter(Boolean).join(' · ') }}</dd></div>
          <div v-if="currentFamily"><dt>{{ t('Product family', 'Famille de produit') }}</dt><dd>{{ currentFamily }}</dd></div>
          <div v-if="current.packageVolumeMl"><dt>{{ t('Recorded volume', 'Volume enregistré') }}</dt><dd>{{ current.packageVolumeMl }} mL</dd></div>
          <div v-if="current.cameraVerified"><dt>{{ t('Seller photo', 'Photo vendeur') }}</dt><dd>{{ t('Camera evidence on record', 'Photo prise par le vendeur au dossier') }}</dd></div>
        </dl>
      </div>

      <div v-if="notice" class="review-notice" role="status">
        {{ notice }}
        <CopyableReference v-if="auditReference" :reference="auditReference" :label="t('Copy audit reference', 'Copier la référence d’audit')" plain />
      </div>
      <p v-if="!canWrite" class="subtle">{{ t('A staff manager can approve or reverse a link after review.',
        'Un responsable du personnel peut approuver ou annuler un lien après vérification.') }}</p>

      <div v-if="current.productLibraryItemId" class="review-card">
        <h4>{{ t('Current packaged item', 'Article emballé lié') }}</h4>
        <template v-if="linkedItem">
          <p><strong>{{ packTitle(linkedItem) }}</strong> · {{ packBrand(linkedItem) }} · {{ packSummary(linkedItem) }}</p>
        </template>
        <p v-else-if="linkedItemUnavailable" class="subtle">{{ t('Pack details could not be loaded.', 'Impossible de charger les détails de l’article.') }}</p>
        <CopyableReference :reference="current.productLibraryItemId" :label="t('Copy linked item reference', 'Copier la référence de l’article lié')" plain />
        <p class="subtle">{{ currentLink
          ? t('This offer already has a reviewed link.', 'Cette offre a déjà un lien vérifié.')
          : t('This offer already has a packaged item. It can be managed through its original workflow.',
            'Cette offre est déjà liée à un article emballé. Le lien se gère depuis son parcours d’origine.') }}</p>
        <button v-if="canReverse && !confirmation" type="button" class="secondary" @click="startReversal">{{ t('Reverse reviewed link', 'Annuler le lien vérifié') }}</button>
      </div>

      <form v-else class="review-card review-evidence" @submit.prevent="runPreview">
        <div class="review-heading section-caption"><div>
          <h4>{{ t('Match preview', 'Aperçu de la correspondance') }}</h4>
          <p>{{ t('The preview checks the listing and any verified evidence. Approving a link requires a separate confirmation.',
            'L’aperçu vérifie l’offre et les éléments confirmés. L’approbation du lien exige une confirmation distincte.') }}</p>
        </div></div>
        <details>
          <summary>{{ t('Add verified packaging details', 'Ajouter des caractéristiques vérifiées') }}</summary>
          <p class="subtle">{{ t('Use the exact selling pack and record where you verified its details. For a case, record the quantity in each unit and the number of units sold together.',
            'Utilisez le conditionnement réellement vendu et indiquez d’où viennent les informations vérifiées. Pour un lot, indiquez la quantité de chaque unité et le nombre vendu ensemble.') }}</p>
          <fieldset class="review-fields" :disabled="saving || Boolean(pendingWrite)">
            <label>{{ t('Brand', 'Marque') }} <select v-model="evidence.brand" :aria-label="t('Brand', 'Marque')">
              <option value="">{{ t('Unknown', 'Inconnue') }}</option><option :value="unbrandedEvidence">{{ t('Confirmed unbranded', 'Sans marque, vérifié') }}</option>
              <option v-for="brand in brands" :key="brand.id" :value="brand.id">{{ brand.name }}</option>
            </select></label>
            <label>{{ t('Packaging type', 'Type d’emballage') }} <select v-model="evidence.packType" :aria-label="t('Packaging type', 'Type d’emballage')">
              <option value="">{{ t('Unknown', 'Inconnu') }}</option><option v-for="form in packForms" :key="form" :value="form">{{ packFormLabel(form) }}</option>
            </select></label>
            <label>{{ t('Net quantity per unit', 'Quantité nette par unité') }} <input v-model="evidence.netQuantity" inputmode="decimal" maxlength="15" /></label>
            <label>{{ t('Quantity unit', 'Unité de mesure') }} <select v-model="evidence.netUnit" :aria-label="t('Quantity unit', 'Unité de mesure')">
              <option value="">{{ t('Choose a unit', 'Choisir une unité') }}</option>
              <option v-for="unit in packUnits" :key="unit" :value="unit">{{ unit === 'UNIT' ? t('Unit', 'Unité') : unit === 'ML' ? 'mL' : unit === 'L' ? 'L' : unit.toLowerCase() }}</option>
            </select></label>
            <label>{{ t('Units per selling pack', 'Unités par lot vendu') }} <input v-model="evidence.packCount" inputmode="numeric" maxlength="4" /></label>
            <label>{{ t('Variant or formulation', 'Variante ou formulation') }} <input v-model="evidence.variant" maxlength="100" /></label>
            <label class="review-wide">{{ t('Source for verified packaging details', 'Source des caractéristiques vérifiées') }} <input v-model="evidence.identitySource" maxlength="300"
              :placeholder="t('e.g. sealed pack label inspected in the shop', 'Ex. étiquette de l’emballage scellé inspectée en boutique')" /></label>
            <label>{{ t('Verified pack barcode', 'Code-barres vérifié du conditionnement') }} <input v-model="evidence.barcode" inputmode="numeric" maxlength="14" /></label>
            <label>{{ t('Source for verified barcode', 'Source du code-barres vérifié') }} <input v-model="evidence.barcodeSource" maxlength="300"
              :placeholder="t('e.g. label on the sold case', 'Ex. étiquette sur le carton vendu')" /></label>
          </fieldset>
          <button v-if="moreBrands" class="text-button" type="button" :disabled="saving || Boolean(pendingWrite)" @click="emit('loadMoreBrands')">{{ t('More brands', 'Plus de marques') }}</button>
        </details>
        <div class="review-actions">
          <button class="secondary" type="submit" :disabled="previewLoading || saving || Boolean(pendingWrite)">{{ t('Run match preview', 'Relancer l’aperçu') }}</button>
          <span v-if="preview && modifiedEvidence" class="subtle">{{ t('Run a fresh preview to use the edited evidence.', 'Relancez l’aperçu pour utiliser les éléments modifiés.') }}</span>
        </div>
      </form>

      <p v-if="previewLoading" class="subtle" role="status">{{ t('Checking for a matching pack…', 'Recherche d’un conditionnement correspondant…') }}</p>
      <p v-if="previewError" class="error-text" role="alert">{{ previewError }}
        <button v-if="current.productLibraryItemId" type="button" class="text-button" :disabled="previewLoading" @click="runPreview">{{ t('Retry', 'Réessayer') }}</button>
      </p>
      <form v-if="confirmation" class="review-card review-confirm" @submit.prevent="submitWrite">
        <h4 ref="confirmHeading" tabindex="-1">{{ confirmation.kind === 'approve' ? t('Approve this offer link', 'Approuver le lien de cette offre') : t('Reverse this offer link', 'Annuler le lien de cette offre') }}</h4>
        <p><strong>{{ current.name }}</strong> · {{ current.merchantName }}
          <span v-if="confirmation.kind === 'approve'"> → {{ packTitle(confirmation.candidate.item) }} · {{ packBrand(confirmation.candidate.item) }} · {{ packSummary(confirmation.candidate.item) }}</span>
          <span v-else-if="linkedItem"> → {{ packTitle(linkedItem) }} · {{ packSummary(linkedItem) }}</span>
        </p>
        <p class="subtle">{{ t('The offer keeps its reference, price, stock, seller options and photo evidence. Previous orders keep their original details.',
          'L’offre conserve sa référence, son prix, son stock, ses options et ses justificatifs photo. Les commandes précédentes conservent leurs données d’origine.') }}</p>
        <label class="review-reason">{{ t('Reason for the audit log', 'Motif à consigner dans le journal d’audit') }}
          <textarea v-model="reason" required rows="3" maxlength="500" :disabled="saving || Boolean(pendingWrite)" />
        </label>
        <label class="review-checkbox"><input v-model="confirmed" type="checkbox" required :disabled="saving || Boolean(pendingWrite)" />
          {{ confirmation.kind === 'approve' ? t('I verified that this is the exact selling pack.', 'J’ai vérifié qu’il s’agit du conditionnement vendu.')
            : t('I confirm the removal of this reviewed link.', 'Je confirme l’annulation de ce lien vérifié.') }}
        </label>
        <div class="review-actions">
          <button v-if="pendingWrite" type="button" class="primary" :disabled="saving || !canWrite" @click="sendWrite">{{ saving ? t('Checking change…', 'Vérification en cours…') : t('Retry original change', 'Réessayer la modification d’origine') }}</button>
          <template v-else>
            <button type="submit" class="primary" :disabled="saving || !canWrite || !reason.trim() || !confirmed">
              {{ confirmation.kind === 'approve' ? t('Approve link', 'Approuver le lien') : t('Confirm reversal', 'Confirmer l’annulation') }}
            </button>
            <button type="button" class="secondary" :disabled="saving" @click="closeConfirmation">{{ t('Cancel', 'Annuler') }}</button>
          </template>
        </div>
      </form>
      <div v-if="preview && !current.productLibraryItemId" class="review-results">
        <div v-if="preview.conflicts.length || preview.missingFacts.length" class="review-card review-facts">
          <div v-if="preview.conflicts.length">
            <h4>{{ t('Offer conflicts', 'Incompatibilités de l’offre') }}</h4>
            <ul><li v-for="code in preview.conflicts" :key="code">{{ reviewCode(code) }}</li></ul>
          </div>
          <div v-if="preview.missingFacts.length">
            <h4>{{ t('Details to verify', 'Informations à vérifier') }}</h4>
            <ul><li v-for="code in preview.missingFacts" :key="code">{{ reviewCode(code) }}</li></ul>
          </div>
        </div>
        <p v-if="!exactCandidates.length" class="review-notice">
          {{ t('Leave this offer unlinked until the exact selling pack can be verified.', 'Laissez cette offre sans lien jusqu’à ce que le conditionnement exact soit vérifié.') }}
        </p>
        <section v-for="group in [{ exact: true, candidates: exactCandidates }, { exact: false, candidates: otherCandidates }]"
          v-show="group.candidates.length" :key="String(group.exact)" class="review-results">
          <h4>{{ group.exact ? t('Exact matches', 'Correspondances exactes') : t('Other candidates', 'Autres articles possibles') }}</h4>
          <article v-for="candidate in group.candidates" :key="candidate.item.id" class="review-card">
            <header class="review-heading">
              <div><h5>{{ packTitle(candidate.item) }}</h5><p>{{ [packBrand(candidate.item), candidate.item.variant, packSummary(candidate.item)].filter(Boolean).join(' · ') }}</p></div>
              <span class="review-tag" :class="{ 'review-positive': group.exact }">{{ candidateState(candidate) }}</span>
            </header>
            <div class="review-facts">
              <div v-if="candidate.evidence.length" :class="{ 'review-concordant': candidate.evidence.length > 4 && !candidate.retainedEvidence.length && !candidate.codes.length && !candidate.missingFacts.length }"><strong>{{ t('Matching evidence', 'Éléments concordants') }}</strong>
                <ul><li v-for="code in candidate.evidence" :key="code">{{ reviewCode(code) }}</li></ul></div>
              <div v-if="candidate.retainedEvidence.length"><strong>{{ t('Kept on the offer', 'Conservé sur l’offre') }}</strong>
                <ul><li v-for="code in candidate.retainedEvidence" :key="code">{{ reviewCode(code) }}</li></ul></div>
              <div v-if="candidate.codes.length"><strong>{{ t('Match assessment', 'Évaluation de la correspondance') }}</strong>
                <ul><li v-for="code in candidate.codes" :key="code">{{ reviewCode(code) }}</li></ul></div>
              <div v-if="candidate.missingFacts.length"><strong>{{ t('Missing details', 'Informations manquantes') }}</strong>
                <ul><li v-for="code in candidate.missingFacts" :key="code">{{ reviewCode(code) }}</li></ul></div>
            </div>
            <button v-if="group.exact && candidate.item.status === 'PUBLISHED' && canApprove && !confirmation" class="primary" type="button" @click="startApproval(candidate)">
              {{ t('Review link approval', 'Vérifier avant approbation') }}
            </button>
          </article>
        </section>
        <p v-if="preview.hasMoreCandidates" class="subtle">{{ t('More candidates exist. Add verified packaging details to narrow the results.',
          'D’autres articles sont possibles. Ajoutez des caractéristiques vérifiées pour affiner les résultats.') }}</p>
      </div>

      <div v-if="writeError" class="error-text" role="alert">{{ writeError }}
        <button v-if="!pendingWrite" type="button" class="text-button" :disabled="previewLoading" @click="runPreview">{{ t('Reload review', 'Recharger le dossier') }}</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.offer-link-review, .review-results { display: grid; gap: .85rem; min-width: 0; }
.review-heading, .review-scope, .review-search, .review-actions, .review-pages { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.review-heading { justify-content: space-between; margin: 0; }
.review-heading h3, .review-heading h4, .review-heading h5 { margin: 0 0 .25rem; }
.review-heading p { margin: 0; }
.review-scope .text-button { margin-inline-start: auto; }
.review-search .search-field { flex: 0 1 24rem; max-width: 100%; }
.review-pages { justify-content: flex-end; }
.review-card { display: grid; gap: .65rem; min-width: 0; padding: 1rem; border: 1px solid var(--line); border-radius: .55rem; background: var(--surface); }
.review-card h4, .review-card h5, .review-card p, .review-results h4 { margin: 0; }
.review-card h5 { font-size: 1rem; }
.review-card > button { justify-self: start; }
.review-details, .review-fields, .review-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); gap: .65rem 1rem; min-width: 0; }
.review-details { margin: .25rem 0 0; }
.review-details dt { font-size: .82rem; color: var(--muted); }
.review-details dd { margin: .15rem 0 0; overflow-wrap: anywhere; }
.review-fields { border: 0; padding: 0; margin: .7rem 0 0; }
.review-fields label, .review-reason { display: grid; gap: .3rem; min-width: 0; }
.review-wide { grid-column: 1 / -1; }
.review-tag { font-size: .8rem; font-weight: 650; padding: .25rem .55rem; background: var(--surface-dim); border: 1px solid var(--line); border-radius: 100rem; }
.review-positive { color: var(--green); border-color: var(--accent); }
.review-notice { margin: 0; padding: .65rem .85rem; border-inline-start: 3px solid var(--accent); background: var(--surface-dim); }
.review-evidence summary { margin-bottom: .45rem; cursor: pointer; color: var(--green); font-weight: 650; }
.review-list td:last-child { white-space: nowrap; }
.review-facts ul { padding-inline-start: 1.2rem; margin: .35rem 0 0; }
.review-concordant ul { column-width: 20rem; }
.review-concordant li { break-inside: avoid; }
.review-confirm { border-color: var(--accent); }
.review-checkbox { display: flex; gap: .55rem; align-items: center; }
.review-checkbox input { width: 1rem; min-height: 1rem; accent-color: var(--green); }
.review-navigation { display: flex; }
</style>
