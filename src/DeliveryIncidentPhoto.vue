<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { displayAdminError } from './adminErrors'
import { t } from './adminLocale'
import type { DeliveryIncidentPhotoEvidence } from './deliveryIncidentEvidence'

const props = defineProps<{
  missionId: string
  photo: DeliveryIncidentPhotoEvidence
  requestPhoto: (missionId: string, photo: DeliveryIncidentPhotoEvidence) => Promise<Blob>
}>()

const previewUrl = ref<string>()
const loading = ref(false)
const error = ref<() => string>()
let generation = 0

function clearPreview() {
  generation++
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = undefined
  loading.value = false
  error.value = undefined
}

watch(() => [props.missionId, props.photo.id, props.photo.byteSize], clearPreview, { flush: 'sync' })
onBeforeUnmount(clearPreview)

async function openPreview() {
  if (loading.value || previewUrl.value) return
  const attempt = ++generation
  error.value = undefined
  loading.value = true
  try {
    const photo = await props.requestPhoto(props.missionId, props.photo)
    if (attempt === generation) previewUrl.value = URL.createObjectURL(photo)
  } catch (failure) {
    if (attempt === generation) error.value = () => displayAdminError(failure,
      t('Could not open the incident photo.', 'Impossible d’ouvrir la photo de l’incident.'))
  } finally {
    if (attempt === generation) loading.value = false
  }
}

function handleImageError() {
  clearPreview()
  error.value = () => t('Could not display the incident photo.', 'Impossible d’afficher la photo de l’incident.')
}
</script>

<template>
  <div class="incident-photo">
    <button v-if="previewUrl" class="secondary" type="button" aria-expanded="true" @click="clearPreview">
      <AdminIcon name="close" :size="16" />{{ t('Close preview', 'Fermer l’aperçu') }}
    </button>
    <button v-else class="secondary" type="button" aria-expanded="false" :disabled="loading" @click="openPreview">
      <AdminIcon name="image" :size="16" />{{ t('View incident photo', 'Voir la photo de l’incident') }}
    </button>
    <p v-if="loading" class="subtle" role="status">{{ t('Loading photo…', 'Chargement de la photo…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <figure v-if="previewUrl">
      <img :src="previewUrl" :alt="t('Photo attached to the delivery incident', 'Photo jointe à l’incident de livraison')" @error="handleImageError" />
    </figure>
  </div>
</template>

<style scoped>
.incident-photo { display: grid; justify-items: start; gap: .55rem; margin-block-start: .65rem; }
.incident-photo p, .incident-photo figure { margin: 0; }
.incident-photo img { display: block; max-inline-size: 100%; max-block-size: min(60vh, 32rem); object-fit: contain; border-radius: .5rem; }
</style>
