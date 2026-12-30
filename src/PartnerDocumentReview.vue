<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { AdminDisplayError, AdminRequestError, displayAdminError, isTemporaryAdminFailure } from './adminErrors'
import { t } from './adminLocale'
import type { AdminControlRequest } from './adminControls'
import {
  partnerDocumentReplacementIntent, partnerDocumentReplacementLimit, requestPartnerDocumentReplacement,
  type PartnerApplication, type PartnerDocument, type PartnerDocumentKind, type PartnerDocumentReplacementIntent,
  type RiderReviewAttachment,
} from './partnerOnboarding'

const props = defineProps<{
  application: PartnerApplication
  download: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
  request?: AdminControlRequest
  disabled?: boolean
  refreshing?: boolean
}>()
const emit = defineEmits<{
  saved: [application: PartnerApplication]
  working: [busy: boolean]
  unconfirmed: [value: boolean]
  refresh: []
}>()

const documentLabels: Record<PartnerDocumentKind, readonly [string, string, string]> = {
  IDENTITY_PHOTO: ['Identity document', 'Pièce d’identité', 'badge'],
  BUSINESS_REGISTRATION: ['Business registration', 'Immatriculation du commerce', 'receipt_long'],
  PICKUP_SITE_PROOF: ['Pickup site proof', 'Justificatif du lieu de retrait', 'storefront'],
  OPERATOR_IDENTITY: ['Operator identity document', 'Pièce d’identité du responsable', 'badge'],
  SITE_AUTHORIZATION: ['Site authorization', 'Autorisation d’exploitation du site', 'shield'],
  RELAY_SITE_PHOTO: ['Relay site photo', 'Photo du point relais', 'image'],
}
const documentStates: Record<PartnerDocument['state'], readonly [string, string]> = {
  MISSING: ['Awaiting document', 'Document attendu'],
  RECEIVED: ['Document received', 'Document reçu'],
  REPLACEMENT_REQUESTED: ['Replacement requested', 'Remplacement demandé'],
}
const documents = computed(() => props.application.documentReview?.documents ?? [])
const preview = ref<{ fileId: string; url: string }>()
const loadingFile = ref<string>()
const previewError = ref<{ fileId: string; display: () => string }>()
const target = ref<{ kind: PartnerDocumentKind; revision: string; applicationRevision: string }>()
const message = ref('')
const messageInput = ref<HTMLTextAreaElement>()
const writing = ref(false)
const retryIntent = ref<PartnerDocumentReplacementIntent>()
const requestError = ref<() => string>()
let previewVersion = 0
let mounted = true

const targetDocument = computed(() => documents.value.find(document => document.kind === target.value?.kind))
const targetCurrent = computed(() => targetDocument.value?.revision === target.value?.revision &&
  props.application.updatedAt === target.value?.applicationRevision &&
  targetDocument.value?.state === 'RECEIVED' && targetDocument.value.canRequestReplacement)
const canSubmit = computed(() => !props.disabled && !writing.value && Boolean(props.request && target.value && message.value.trim()) &&
  (Boolean(retryIntent.value) || targetCurrent.value))

function clearPreview() {
  previewVersion++
  if (preview.value) URL.revokeObjectURL(preview.value.url)
  preview.value = undefined
  loadingFile.value = undefined
  previewError.value = undefined
}

watch(documents, current => {
  const activeFileId = preview.value?.fileId ?? loadingFile.value ?? previewError.value?.fileId
  if (activeFileId && !current.some(document => document.attachment?.id === activeFileId)) clearPreview()
})
watch(() => props.disabled && !props.refreshing, disabled => {
  if (disabled) clearPreview()
})
onBeforeUnmount(() => {
  mounted = false
  clearPreview()
})

async function viewDocument(file: RiderReviewAttachment) {
  if (props.disabled || loadingFile.value) return
  clearPreview()
  const version = previewVersion
  loadingFile.value = file.id
  try {
    const maxDocumentBytes = 1024 * 1024
    if (file.contentType !== 'image/jpeg' || !Number.isSafeInteger(file.byteSize) || file.byteSize < 1 || file.byteSize > maxDocumentBytes) {
      throw new AdminDisplayError('The document format could not be verified.', 'Impossible de vérifier le format du document.')
    }
    const image = await props.download(props.application.id, file)
    if (version === previewVersion) preview.value = { fileId: file.id, url: URL.createObjectURL(image) }
  } catch (failure) {
    if (version === previewVersion) previewError.value = { fileId: file.id, display: () => displayAdminError(failure,
      t('Could not open this private document.', 'Impossible d’ouvrir ce document confidentiel.')) }
  } finally {
    if (version === previewVersion) loadingFile.value = undefined
  }
}

function previewUnavailable(fileId: string) {
  if (preview.value?.fileId !== fileId) return
  clearPreview()
  previewError.value = { fileId, display: () => t('Could not display this document.', 'Impossible d’afficher ce document.') }
}

async function startReplacement(document: PartnerDocument) {
  if (!props.request || props.disabled || retryIntent.value || target.value || !document.canRequestReplacement) return
  clearPreview()
  target.value = { kind: document.kind, revision: document.revision, applicationRevision: props.application.updatedAt }
  await nextTick()
  messageInput.value?.focus()
}

function closeReplacement() {
  target.value = undefined
  message.value = ''
  requestError.value = undefined
}

async function sendReplacement() {
  const { application, request } = props
  const kind = target.value?.kind
  if (!request || !kind || !canSubmit.value) return
  let intent = retryIntent.value
  let refreshRequired = false
  requestError.value = undefined
  try {
    intent ??= partnerDocumentReplacementIntent(application, kind, message.value, crypto.randomUUID())
    message.value = intent.message
    writing.value = true
    emit('working', true)
    const confirmed = await requestPartnerDocumentReplacement(request, application, kind, intent)
    if (!mounted) return
    retryIntent.value = undefined
    emit('unconfirmed', false)
    closeReplacement()
    emit('saved', confirmed)
  } catch (failure) {
    if (!mounted) return
    if (failure instanceof AdminRequestError && failure.status === 409) {
      retryIntent.value = undefined
      emit('unconfirmed', false)
      refreshRequired = true
    } else if (writing.value && (isTemporaryAdminFailure(failure) || !(failure instanceof AdminRequestError))) {
      retryIntent.value = intent
      emit('unconfirmed', true)
    }
    requestError.value = () => displayAdminError(failure,
      t('Could not confirm the replacement request.', 'Impossible de confirmer la demande de remplacement.'))
  } finally {
    if (mounted && writing.value) {
      writing.value = false
      emit('working', false)
      if (refreshRequired) emit('refresh')
    }
  }
}
</script>

<template>
  <ul class="partner-document-list" :aria-label="t('Required documents', 'Documents requis')">
    <li v-for="document in documents" :key="document.kind">
      <div class="partner-document-row">
        <span class="partner-document-icon" aria-hidden="true">
          <AdminIcon :name="documentLabels[document.kind][2]" :size="19" />
        </span>
        <div class="partner-document-name">
          <strong>{{ t(documentLabels[document.kind][0], documentLabels[document.kind][1]) }}</strong>
          <span :data-state="document.state">{{ t(...documentStates[document.state]) }}</span>
        </div>
        <div v-if="document.attachment" class="partner-document-actions">
          <button v-if="preview?.fileId === document.attachment.id" type="button" class="secondary"
            @click="clearPreview">
            <AdminIcon name="close" :size="16" />{{ t('Close preview', 'Fermer l’aperçu') }}
          </button>
          <button v-else type="button" class="secondary" :disabled="disabled || Boolean(loadingFile)"
            :aria-label="t('View document', 'Voir le document') + ' · ' + t(documentLabels[document.kind][0], documentLabels[document.kind][1])"
            @click="viewDocument(document.attachment)">
            <AdminIcon name="image" :size="16" />
            {{ loadingFile === document.attachment.id ? t('Loading…', 'Chargement…') : t('View document', 'Voir le document') }}
          </button>
          <button v-if="request && document.canRequestReplacement" type="button" class="secondary"
            :disabled="disabled || Boolean(target)"
            :aria-label="t('Request replacement', 'Demander un remplacement') + ' · ' + t(documentLabels[document.kind][0], documentLabels[document.kind][1])"
            @click="startReplacement(document)">
            <AdminIcon name="negotiations" :size="15" />{{ t('Request replacement', 'Demander un remplacement') }}
          </button>
        </div>
      </div>
      <p v-if="document.replacementReason" class="partner-document-note">{{ document.replacementReason }}</p>
      <p v-if="loadingFile && loadingFile === document.attachment?.id" role="status" class="partner-document-note">
        {{ t('Loading private document…', 'Chargement du document confidentiel…') }}
      </p>
      <p v-if="previewError && previewError.fileId === document.attachment?.id" role="alert" class="error-text">{{ previewError.display() }}</p>
      <figure v-if="document.attachment && preview?.fileId === document.attachment.id" class="partner-document-preview">
        <img :src="preview.url" :alt="t(documentLabels[document.kind][0], documentLabels[document.kind][1])"
          @error="previewUnavailable(document.attachment.id)" />
      </figure>
    </li>
  </ul>
  <form v-if="target" class="partner-document-replacement" @submit.prevent="sendReplacement">
    <h5>
      {{ t('Request replacement', 'Demander un remplacement') }} · {{ t(documentLabels[target.kind][0], documentLabels[target.kind][1]) }}
    </h5>
    <label>
      {{ t('Reason shown to the applicant', 'Motif communiqué à la personne candidate') }}
      <textarea ref="messageInput" v-model="message" rows="3" required :maxlength="partnerDocumentReplacementLimit"
        :readonly="disabled || Boolean(retryIntent)" />
    </label>
    <p v-if="requestError" role="alert" class="error-text">{{ requestError() }}</p>
    <p v-if="retryIntent" role="status" class="partner-document-note">
      {{ t('Retry the same request to confirm whether it was recorded.', 'Relancez la même demande pour vérifier si elle a été enregistrée.') }}
    </p>
    <p v-else-if="!targetCurrent" role="status" class="partner-document-note">
      {{ t('The application changed. Review the current document before making a new request.',
        'La candidature a changé. Examinez le document actuel avant de faire une nouvelle demande.') }}
    </p>
    <div class="partner-document-actions">
      <button type="submit" :disabled="!canSubmit">
        {{ retryIntent ? t('Retry the same request', 'Relancer la même demande') : t('Send replacement request', 'Envoyer la demande de remplacement') }}
      </button>
      <button v-if="!retryIntent" type="button" class="secondary" :disabled="writing" @click="closeReplacement">{{ t('Cancel', 'Annuler') }}</button>
    </div>
  </form>
</template>

<style scoped>
.partner-document-list { margin: 0; padding: 0; list-style: none; border-block-start: 1px solid var(--line); }
.partner-document-list > li { padding-block: 10px; border-block-end: 1px solid var(--line); }
.partner-document-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.partner-document-icon {
  display: grid;
  flex: 0 0 32px;
  height: 32px;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-soft);
}
.partner-document-name { flex: 1 1 7rem; display: grid; gap: 2px; overflow-wrap: anywhere; }
.partner-document-name strong { font-size: .86rem; }
.partner-document-name span,
.partner-document-note { color: var(--muted); font-size: .79rem; }
.partner-document-name span[data-state='REPLACEMENT_REQUESTED'] { color: var(--amber); }
.partner-document-note { margin: 6px 0 0; overflow-wrap: anywhere; }
.partner-document-actions { display: flex; flex-wrap: wrap; gap: 5px; }
.partner-document-actions button { min-height: 32px; padding: 4px 7px; font-size: .75rem; }
.partner-document-preview {
  display: grid;
  place-items: center;
  margin: 8px 0 0;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-soft);
}
.partner-document-preview img { display: block; max-width: 100%; max-height: min(60vh, 500px); object-fit: contain; }
.partner-document-replacement {
  display: grid;
  gap: 9px;
  margin: 0;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-soft);
}
.partner-document-replacement h5 { margin: 0; font-size: .86rem; }
.partner-document-replacement label { display: grid; gap: 4px; font-size: .82rem; }
.partner-document-replacement .error-text,
.partner-document-list .error-text { margin: 6px 0 0; }
@media (max-width: 430px) {
  .partner-document-row .partner-document-actions { flex-basis: 100%; padding-inline-start: 40px; }
}
</style>
