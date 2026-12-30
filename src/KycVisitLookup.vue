<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { displayAdminError } from './adminErrors'
import { t } from './adminLocale'
import { normalizeRiderVisitCode } from './riderInPersonReview'
import type { PartnerApplication } from './partnerOnboarding'

type Detector = { detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
const BarcodeDetector = (globalThis as typeof globalThis & {
  BarcodeDetector?: new (options: { formats: string[] }) => Detector
}).BarcodeDetector

const props = defineProps<{ online: boolean; lookup: (reference: string) => Promise<PartnerApplication> }>()
const emit = defineEmits<{ found: [application: PartnerApplication, reference: string] }>()

const dialog = ref<HTMLDialogElement>()
const entry = ref<HTMLInputElement>()
const video = ref<HTMLVideoElement>()
const heading = useId()
const input = ref('')
const lookingUp = ref(false)
const cameraStarting = ref(false)
const cameraActive = ref(false)
const error = ref<() => string>()
const cameraAvailable = Boolean(BarcodeDetector && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia)
let stream: MediaStream | undefined
let scanTimer: number | undefined
let cameraVersion = 0
let lookupVersion = 0

function stopCamera() {
  cameraVersion++
  if (scanTimer !== undefined) window.clearTimeout(scanTimer)
  scanTimer = undefined
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  if (video.value) video.value.srcObject = null
  cameraActive.value = false
  cameraStarting.value = false
}

function reset() {
  stopCamera()
  lookupVersion++
  lookingUp.value = false
  input.value = ''
  error.value = undefined
}

function open() {
  const modal = dialog.value
  if (!modal || modal.open) return
  reset()
  modal.showModal()
  entry.value?.focus()
}

function close() {
  reset()
  dialog.value?.close()
}

async function find() {
  if (lookingUp.value || !props.online) return
  const reference = normalizeRiderVisitCode(input.value)
  if (!reference) {
    error.value = () => t('Enter the visit code shown in Sequo Rider.', 'Saisissez le code de visite affiché dans Sequo Rider.')
    return
  }
  stopCamera()
  error.value = undefined
  lookingUp.value = true
  const version = ++lookupVersion
  try {
    const application = await props.lookup(reference)
    if (version !== lookupVersion) return
    close()
    emit('found', application, reference)
  } catch (failure) {
    if (version === lookupVersion) {
      error.value = () => displayAdminError(failure,
        t('That visit could not be found. Check the current code in Sequo Rider.', 'Visite introuvable. Vérifiez le code actuel dans Sequo Rider.'))
    }
  } finally {
    if (version === lookupVersion) lookingUp.value = false
  }
}

async function scanFrame(detector: Detector, version: number) {
  const preview = video.value
  if (!preview || version !== cameraVersion) return
  if (preview.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    try {
      const codes = await detector.detect(preview)
      if (version !== cameraVersion) return
      const reference = codes.map(code => normalizeRiderVisitCode(code.rawValue)).find(Boolean)
      if (reference) {
        input.value = reference
        stopCamera()
        await find()
        return
      }
    } catch {
      if (version !== cameraVersion) return
      stopCamera()
      error.value = () => t('The QR scanner stopped. Enter the visit code below.', 'Le lecteur QR s’est arrêté. Saisissez le code de visite ci-dessous.')
      return
    }
  }
  scanTimer = window.setTimeout(() => { void scanFrame(detector, version) }, 180)
}

async function startCamera() {
  if (!cameraAvailable || !BarcodeDetector || cameraStarting.value || cameraActive.value) return
  const version = ++cameraVersion
  cameraStarting.value = true
  error.value = undefined
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] })
    const media = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
    if (version !== cameraVersion || !dialog.value?.open) {
      media.getTracks().forEach(track => track.stop())
      return
    }
    stream = media
    cameraActive.value = true
    await nextTick()
    const preview = video.value
    if (!preview || version !== cameraVersion) return
    preview.srcObject = media
    await preview.play()
    void scanFrame(detector, version)
  } catch {
    if (version === cameraVersion) {
      stopCamera()
      error.value = () => t('Could not start the camera. Enter the visit code instead.', 'Impossible d’activer l’appareil photo. Saisissez le code de visite.')
    }
  } finally {
    if (version === cameraVersion) cameraStarting.value = false
  }
}

function onVisibilityChange() {
  if (document.visibilityState !== 'visible') stopCamera()
}
watch(() => props.online, online => { if (!online) stopCamera() })
onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  reset()
})
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="kyc-visit-dialog" :aria-labelledby="heading" @cancel.prevent="close">
    <header>
      <h2 :id="heading">{{ t('Find Rider visit', 'Retrouver une visite livreur') }}</h2>
      <button class="icon-button" type="button" :aria-label="t('Close', 'Fermer')" @click="close"><AdminIcon name="close" :size="19" /></button>
    </header>
    <p>{{ t('Scan the applicant’s QR code or enter the visit code shown in Sequo Rider.', 'Scannez le code QR ou saisissez le code de visite affiché dans Sequo Rider.') }}</p>
    <video v-if="cameraActive" ref="video" playsinline muted :aria-label="t('QR camera preview', 'Aperçu de la caméra QR')" />
    <button v-if="cameraAvailable && !cameraActive" type="button" class="secondary" :disabled="cameraStarting || lookingUp || !online" @click="startCamera">
      <AdminIcon name="image" :size="16" />{{ cameraStarting ? t('Starting camera…', 'Activation de la caméra…') : t('Start QR scanner', 'Activer le lecteur QR') }}
    </button>
    <button v-else-if="cameraActive" type="button" class="secondary" @click="stopCamera">{{ t('Stop camera', 'Arrêter la caméra') }}</button>
    <p v-else class="subtle">{{ t('Camera scanning is unavailable in this browser. You can still enter the code.', 'La lecture par caméra est indisponible dans ce navigateur. Vous pouvez saisir le code.') }}</p>
    <form @submit.prevent="find">
      <label>{{ t('Visit code', 'Code de visite') }}
        <input ref="entry" v-model="input" type="text" required maxlength="24" autocomplete="off" autocapitalize="characters" :spellcheck="false"
          placeholder="RV-XXXX-XXXX-XXXX" :readonly="lookingUp" />
      </label>
      <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
      <button type="submit" :disabled="lookingUp || !online">{{ lookingUp ? t('Finding visit…', 'Recherche de la visite…') : t('Find visit', 'Rechercher la visite') }}</button>
    </form>
  </dialog>
</template>

<style scoped>
.kyc-visit-dialog {
  width: min(440px, calc(100vw - 28px));
  max-height: calc(100dvh - 28px);
  padding: 16px;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
}
.kyc-visit-dialog::backdrop { background: #211d1773; }
.kyc-visit-dialog header { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.kyc-visit-dialog h2 { margin: 0; font-size: 17px; }
.kyc-visit-dialog p { margin-block: 8px; }
.kyc-visit-dialog form { display: grid; justify-items: start; gap: 10px; margin-block-start: 12px; }
.kyc-visit-dialog label { width: 100%; }
.kyc-visit-dialog video { display: block; width: 100%; max-height: 220px; margin-block-end: 8px; background: var(--surface-soft); }
</style>
