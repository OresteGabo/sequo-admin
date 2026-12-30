<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import AdminIcon from './AdminIcon.vue'
import RiderVerificationEvidence from './RiderVerificationEvidence.vue'
import RiderInPersonReview from './RiderInPersonReview.vue'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import type { AdminControlRequest } from './adminControls'
import {
  requestRiderInformation, riderInformationIntent, riderReviewDownloadName, riderReviewMessageLimit,
  type PartnerApplication, type RiderInformationIntent, type RiderReviewAttachment,
} from './partnerOnboarding'

const props = defineProps<{
  application: PartnerApplication
  request: AdminControlRequest
  download: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
  disabled: boolean
  visitCode?: string
  compact?: boolean
  refreshing?: boolean
}>()
const emit = defineEmits<{
  saved: [application: PartnerApplication]
  verified: [application: PartnerApplication]
  working: [busy: boolean]
  unconfirmed: [value: boolean]
  refresh: []
}>()
const inPerson = computed(() => props.application.verification?.method === 'IN_PERSON')
const verifications = computed(() => props.application.reviewRequests?.filter(item => item.requiredPhotoKinds?.length &&
  (!inPerson.value || item.attachments?.some(attachment => attachment.photoKind))) ?? [])
const requests = computed(() => props.application.reviewRequests?.filter(item => !item.requiredPhotoKinds?.length) ?? [])
const showForm = ref(false)
const messageInput = ref<HTMLTextAreaElement>()
const message = ref('')
const attachmentRequired = ref(false)
const writing = ref(false)
const retryIntent = ref<RiderInformationIntent>()
const downloading = ref<string>()
const requestError = ref<(() => string) | null>(null)
const downloadError = ref<{ id: string; display: () => string }>()
let mounted = true
onBeforeUnmount(() => { mounted = false })

async function openInformationRequest(documentLabel?: string) {
  if (props.disabled || !props.application.canRequestInformation || retryIntent.value) return
  showForm.value = true
  if (documentLabel) {
    attachmentRequired.value = true
    if (!message.value.trim()) {
      message.value = t(`Please send a new photo for “${documentLabel}”.`, `Merci d’envoyer une nouvelle photo pour « ${documentLabel} ».`)
    }
  }
  await nextTick()
  messageInput.value?.focus()
}

defineExpose({ openInformationRequest })

function closeForm() {
  showForm.value = false
  message.value = ''
  attachmentRequired.value = false
  requestError.value = null
}

async function send() {
  if (props.disabled || writing.value) return
  const application = props.application
  let intent = retryIntent.value
  let refreshRequired = false
  requestError.value = null
  try {
    intent ??= riderInformationIntent(application, message.value, attachmentRequired.value, crypto.randomUUID())
    message.value = intent.message
    attachmentRequired.value = intent.attachmentRequired
    writing.value = true
    emit('working', true)
    const confirmed = await requestRiderInformation(props.request, application.id, intent)
    if (!mounted || props.application.id !== application.id) return
    retryIntent.value = undefined
    emit('unconfirmed', false)
    closeForm()
    emit('saved', confirmed)
  } catch (failure) {
    if (!mounted || props.application.id !== application.id) return
    if (failure instanceof AdminRequestError && failure.status === 409) {
      retryIntent.value = undefined
      emit('unconfirmed', false)
      refreshRequired = true
    } else if (writing.value && (!(failure instanceof AdminRequestError) || failure.status == null || failure.status >= 500 || failure.status === 408 || failure.status === 429)) {
      retryIntent.value = intent
      emit('unconfirmed', true)
    }
    requestError.value = () => displayAdminError(failure,
      t('Could not confirm the information request.', 'Impossible de confirmer la demande de complément.'))
  } finally {
    if (mounted && writing.value) {
      writing.value = false
      emit('working', false)
      if (refreshRequired) emit('refresh')
    }
  }
}

async function downloadAttachment(attachment: RiderReviewAttachment) {
  if (props.disabled || downloading.value) return
  const applicationId = props.application.id
  downloading.value = attachment.id
  downloadError.value = undefined
  try {
    const safeName = riderReviewDownloadName(attachment)
    const file = await props.download(applicationId, attachment)
    if (!mounted || props.application.id !== applicationId || !props.application.reviewRequests?.some(
      item => item.attachments.some(candidate => candidate.id === attachment.id),
    )) return
    const objectUrl = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = safeName
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    }
  } catch (failure) {
    if (mounted) downloadError.value = { id: attachment.id, display: () => displayAdminError(failure,
      t('Could not download this private attachment.', 'Impossible de télécharger ce document confidentiel.')) }
  } finally {
    if (mounted) downloading.value = undefined
  }
}
</script>

<template>
  <RiderInPersonReview v-if="inPerson" :application="application" :request="request" :disabled="disabled" :visit-code="visitCode"
    @verified="emit('verified', $event)" @working="emit('working', $event)" @unconfirmed="emit('unconfirmed', $event)"
    @refresh="emit('refresh')" />
  <RiderVerificationEvidence v-for="verification in verifications" :key="verification.id" :verification="verification"
    :application-id="application.id" :state="application.state" :download="download" :disabled="disabled"
    :compact="compact" :refreshing="refreshing" :can-request-replacement="compact && application.canRequestInformation && !retryIntent"
    @request-replacement="openInformationRequest" />
  <section v-if="!compact || requests.length || showForm" class="rider-review-requests" :aria-label="t('Information requests', 'Demandes de complément')">
    <header class="rider-review-header">
      <h4>{{ t('Information requests', 'Demandes de complément') }}</h4>
      <button v-if="!compact && application.canRequestInformation && !showForm" type="button" class="secondary"
        :disabled="disabled" @click="openInformationRequest()">
        {{ t('Request more information', 'Demander un complément') }}
      </button>
    </header>
    <p v-if="!requests.length && !showForm" class="subtle">
      {{ t('No information requests recorded.', 'Aucune demande de complément enregistrée.') }}
    </p>

    <form v-if="showForm" class="rider-review-form" @submit.prevent="send">
      <label>
        {{ t('Message to the applicant', 'Message à la personne candidate') }}
        <textarea ref="messageInput" v-model="message" required rows="3" :maxlength="riderReviewMessageLimit" :readonly="disabled || Boolean(retryIntent)" />
      </label>
      <p class="subtle">{{ t('The applicant can read and answer this request in Sequo Rider.', 'La personne candidate peut consulter cette demande et y répondre dans Sequo Rider.') }}</p>
      <label class="rider-review-attachment-check">
        <input v-model="attachmentRequired" type="checkbox" :disabled="disabled || Boolean(retryIntent)" />
        {{ t('Require a supporting document', 'Exiger un justificatif') }}
      </label>
      <p v-if="requestError" role="alert" class="error-text">{{ requestError() }}</p>
      <p v-if="retryIntent" class="subtle">
        {{ t('Retry the same request to confirm whether it was recorded.', 'Relancez la même demande pour vérifier si elle a été enregistrée.') }}
      </p>
      <div class="rider-review-actions">
        <button type="submit" :disabled="disabled || !message.trim() || (!retryIntent && !application.canRequestInformation)">
          {{ retryIntent ? t('Retry the same request', 'Relancer la même demande') : t('Send information request', 'Envoyer la demande de complément') }}
        </button>
        <button v-if="!retryIntent" type="button" class="secondary" :disabled="disabled" @click="closeForm">
          {{ t('Cancel', 'Annuler') }}
        </button>
      </div>
    </form>

    <ul v-if="requests.length" class="rider-review-list">
      <li v-for="item in requests" :key="item.id" class="rider-review-item">
        <div class="rider-review-header">
          <strong>{{ item.respondedAt ? t('Response received', 'Réponse reçue') : application.state === 'PENDING'
            ? t('Waiting for response', 'En attente de réponse') : t('No response recorded', 'Aucune réponse enregistrée') }}</strong>
          <time :datetime="item.requestedAt" class="subtle">{{ formatAdminDateTime(item.requestedAt) }}</time>
        </div>
        <p>{{ item.message }}</p>
        <p v-if="item.attachmentRequired" class="subtle">{{ t('Supporting document required', 'Justificatif exigé') }}</p>
        <template v-if="item.respondedAt">
          <p class="subtle">
            {{ t('Responded', 'Réponse du') }} <time :datetime="item.respondedAt">{{ formatAdminDateTime(item.respondedAt) }}</time>
          </p>
          <p v-if="item.responseNote">{{ item.responseNote }}</p>
        </template>
        <ul v-if="item.attachments.length" class="rider-review-attachments" :aria-label="t('Private attachments', 'Documents confidentiels')">
          <li v-for="attachment in item.attachments" :key="attachment.id">
            <button type="button" class="secondary" :disabled="disabled || Boolean(downloading)"
              @click="downloadAttachment(attachment)">
              <AdminIcon name="download" :size="16" />
              {{ downloading === attachment.id ? t('Downloading…', 'Téléchargement…') : t('Download', 'Télécharger') }} · {{ attachment.fileName }}
            </button>
            <p v-if="downloadError?.id === attachment.id" role="alert" class="error-text">{{ downloadError.display() }}</p>
          </li>
        </ul>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.rider-review-requests, .rider-review-item, .rider-review-form { display: grid; gap: .6rem; }
.rider-review-requests { padding-block: .9rem; border-block-start: 1px solid var(--line); }
.rider-review-header, .rider-review-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .85rem; }
.rider-review-header { justify-content: space-between; }
.rider-review-header h4, .rider-review-requests p { margin: 0; }
.rider-review-list, .rider-review-attachments { list-style: none; padding: 0; margin: 0; display: grid; gap: .55rem; }
.rider-review-item, .rider-review-form { border: 1px solid var(--line); border-radius: .7rem; background: var(--surface); padding: .8rem; }
.rider-review-item p { white-space: pre-wrap; overflow-wrap: anywhere; }
.rider-review-form label:not(.rider-review-attachment-check) { display: grid; gap: .35rem; }
.rider-review-attachment-check { display: flex; align-items: flex-start; gap: .55rem; }
.rider-review-attachment-check input { width: auto; margin: .25rem 0 0; }
.rider-review-attachments button { max-width: 100%; text-align: left; overflow-wrap: anywhere; }
</style>
