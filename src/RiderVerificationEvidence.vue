<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import type { PartnerApplication, RiderReviewAttachment, RiderReviewRequest, RiderVerificationPhotoKind } from './partnerOnboarding'

const props = defineProps<{
  applicationId: string
  state: PartnerApplication['state']
  verification: RiderReviewRequest
  download: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
  disabled: boolean
  compact?: boolean
  refreshing?: boolean
  canRequestReplacement?: boolean
}>()
const emit = defineEmits<{ requestReplacement: [documentLabel: string] }>()

const photoLabels: Record<RiderVerificationPhotoKind, [string, string]> = {
  IDENTITY_PHOTO: ['Identity document', 'Pièce d’identité'],
  DRIVING_LICENCE: ['Driving licence', 'Permis de conduire'],
  VEHICLE_DOCUMENT: ['Vehicle document', 'Document du véhicule'],
  PROFILE_PHOTO: ['Profile photo', 'Photo de profil'],
}
const photoIcons: Record<RiderVerificationPhotoKind, string> = {
  IDENTITY_PHOTO: 'badge',
  DRIVING_LICENCE: 'riders',
  VEHICLE_DOCUMENT: 'receipt_long',
  PROFILE_PHOTO: 'person',
}
const slots = computed(() => (props.verification.requiredPhotoKinds ?? []).map(kind => ({
  kind,
  file: props.verification.attachments.find(item => item.photoKind === kind && item.contentType === 'image/jpeg'),
})))
const status = computed(() => {
  if (props.verification.respondedAt && slots.value.every(slot => slot.file)) return t('Photos received', 'Photos reçues')
  if (props.verification.respondedAt) return t('Photos incomplete', 'Photos incomplètes')
  return props.state === 'PENDING' ? t('Awaiting photos', 'En attente des photos') : t('Photos not received', 'Photos non reçues')
})
const preview = ref<{ fileId: string; url: string }>()
const loading = ref<string>()
const error = ref<{ fileId: string; message: () => string }>()
let previewVersion = 0

function label(kind: RiderVerificationPhotoKind) {
  return Object.hasOwn(photoLabels, kind) ? t(...photoLabels[kind]) : t('Verification photo', 'Photo de vérification')
}

function clearPreview() {
  previewVersion++
  if (preview.value) URL.revokeObjectURL(preview.value.url)
  preview.value = undefined
  loading.value = undefined
  error.value = undefined
}

watch([
  () => props.applicationId,
  () => props.verification.id,
  () => props.disabled && !props.refreshing,
], clearPreview)
watch(slots, current => {
  const activeFileId = preview.value?.fileId ?? loading.value ?? error.value?.fileId
  if (activeFileId && !current.some(slot => slot.file?.id === activeFileId)) clearPreview()
})
onBeforeUnmount(clearPreview)

async function previewPhoto(file: RiderReviewAttachment | undefined) {
  if (!file || props.disabled || loading.value) return
  clearPreview()
  const version = previewVersion
  loading.value = file.id
  try {
    const photo = await props.download(props.applicationId, file)
    if (version === previewVersion) preview.value = { fileId: file.id, url: URL.createObjectURL(photo) }
  } catch (failure) {
    if (version === previewVersion) error.value = { fileId: file.id, message: () => displayAdminError(failure,
      t('Could not open this private photo.', 'Impossible d’ouvrir cette photo confidentielle.')) }
  } finally {
    if (version === previewVersion) loading.value = undefined
  }
}

function photoUnavailable(fileId: string | undefined) {
  if (!fileId || preview.value?.fileId !== fileId) return
  clearPreview()
  error.value = { fileId, message: () => t('Could not display this photo.', 'Impossible d’afficher cette photo.') }
}
</script>

<template>
  <section class="rider-verification" :class="{ 'is-compact': compact }"
    :aria-label="compact ? t('Documents and verification', 'Documents et vérification') : t('Initial verification', 'Vérification initiale')">
    <header class="rider-verification-header">
      <h4>
        <AdminIcon v-if="!compact" name="shield" :size="18" />
        {{ compact ? t('Documents and verification', 'Documents et vérification') : t('Initial verification', 'Vérification initiale') }}
      </h4>
      <span class="rider-verification-status">{{ status }}</span>
    </header>
    <p v-if="!compact" class="subtle">
      {{ t('Sequo Rider requests these photos when the application is submitted. Review the photos before recording a decision.',
        'Sequo Rider demande ces photos lors du dépôt de la candidature. Examinez les photos avant d’enregistrer une décision.') }}
    </p>
    <ul class="rider-verification-list">
      <li v-for="(slot, index) in slots" :key="slot.kind" class="rider-verification-slot">
        <div class="rider-verification-row">
          <span v-if="compact" class="rider-verification-icon" aria-hidden="true">
            <AdminIcon :name="photoIcons[slot.kind] ?? 'shield'" :size="19" />
          </span>
          <span v-else class="rider-verification-number" aria-hidden="true">{{ index + 1 }}</span>
          <div class="rider-verification-name">
            <strong>{{ label(slot.kind) }}</strong>
            <span class="subtle">{{ slot.file ? t('Photo received', 'Photo reçue') : t('No photo received', 'Aucune photo reçue') }}</span>
          </div>
          <div v-if="slot.file" class="rider-verification-actions">
            <button v-if="preview?.fileId === slot.file.id" type="button" class="secondary"
              :aria-label="`${t('Close preview', 'Fermer l’aperçu')} · ${label(slot.kind)}`" @click="clearPreview">
              <AdminIcon name="close" :size="16" />{{ t('Close preview', 'Fermer l’aperçu') }}
            </button>
            <button v-else type="button" class="secondary" :disabled="disabled || Boolean(loading)"
              :aria-label="`${t('View photo', 'Voir la photo')} · ${label(slot.kind)}`" @click="previewPhoto(slot.file)">
              <AdminIcon name="image" :size="16" />
              {{ loading === slot.file.id ? t('Loading…', 'Chargement…') : t('View photo', 'Voir la photo') }}
            </button>
            <button v-if="canRequestReplacement" type="button" class="secondary replacement-action"
              :disabled="disabled || Boolean(loading)"
              :aria-label="`${t('Request new photo', 'Demander une nouvelle photo')} · ${label(slot.kind)}`"
              @click="clearPreview(); emit('requestReplacement', label(slot.kind))">
              <AdminIcon name="negotiations" :size="15" />
              {{ t('Request new photo', 'Demander une photo') }}
            </button>
          </div>
        </div>
        <p v-if="slot.file && loading === slot.file.id" role="status" class="subtle">
          {{ t('Loading private photo…', 'Chargement de la photo confidentielle…') }}
        </p>
        <p v-if="slot.file && error?.fileId === slot.file.id" role="alert" class="error-text">{{ error.message() }}</p>
        <figure v-if="slot.file && preview?.fileId === slot.file.id" class="rider-verification-preview">
          <img :src="preview.url" :alt="label(slot.kind)" @error="photoUnavailable(slot.file?.id)" />
        </figure>
      </li>
    </ul>
    <p v-if="verification.respondedAt" class="subtle">
      {{ t('Submitted', 'Envoi le') }} <time :datetime="verification.respondedAt">{{ formatAdminDateTime(verification.respondedAt) }}</time>
    </p>
    <p v-if="verification.responseNote" class="rider-verification-note">{{ verification.responseNote }}</p>
  </section>
</template>

<style scoped>
.rider-verification { display: grid; gap: .7rem; padding: .85rem; border: 1px solid var(--line); border-radius: .7rem; background: var(--surface); }
.rider-verification-header, .rider-verification-header h4 { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.rider-verification-header { justify-content: space-between; }
.rider-verification-header h4, .rider-verification p, .rider-verification-preview { margin: 0; }
.rider-verification-status { padding: .24rem .55rem; border: 1px solid var(--line); border-radius: 999px; font-size: .82rem; font-weight: 600; }
.rider-verification-list { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--line); }
.rider-verification-slot { padding-block: .65rem; border-bottom: 1px solid var(--line); }
.rider-verification-row { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
.rider-verification-number { display: grid; place-items: center; inline-size: 1.65rem; block-size: 1.65rem; border: 1px solid var(--line); border-radius: 50%; font-size: .82rem; }
.rider-verification-name { display: grid; gap: .15rem; flex: 1 1 12rem; }
.rider-verification-slot > p, .rider-verification-preview { margin-block-start: .5rem; }
.rider-verification-preview { display: grid; place-items: center; border: 1px solid var(--line); border-radius: .5rem; padding: .5rem; }
.rider-verification-preview img { display: block; max-inline-size: 100%; max-block-size: min(60vh, 34rem); object-fit: contain; }
.rider-verification-note { white-space: pre-wrap; overflow-wrap: anywhere; }
.rider-verification-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
.rider-verification.is-compact { padding: 0; border: 0; background: transparent; gap: .55rem; }
.is-compact .rider-verification-header h4 { color: var(--muted); font-size: .75rem; text-transform: uppercase; letter-spacing: .045em; }
.is-compact .rider-verification-status { font-size: .72rem; color: var(--muted); }
.is-compact .rider-verification-slot { padding-block: .6rem; }
.is-compact .rider-verification-name { flex-basis: 7rem; font-size: .86rem; }
.is-compact .rider-verification-icon {
  display: grid;
  place-items: center;
  inline-size: 2rem;
  block-size: 2rem;
  flex: none;
  border: 1px solid var(--line);
  border-radius: .45rem;
  background: var(--surface-soft);
}
.is-compact .rider-verification-actions button {
  display: inline-flex;
  align-items: center;
  gap: .3rem;
  min-height: 2rem;
  padding: .3rem .45rem;
  font-size: .75rem;
}
.is-compact .rider-verification-actions button.replacement-action { color: var(--muted); }
@media (max-width: 430px) {
  .is-compact .rider-verification-actions { flex-basis: 100%; padding-inline-start: 2.55rem; }
}
</style>
