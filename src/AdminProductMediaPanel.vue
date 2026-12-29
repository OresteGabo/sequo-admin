<script setup lang="ts">
import AdminRecordHistory from './AdminRecordHistory.vue'
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { referenceText } from "./adminReferences";
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { AdminControlRequest } from './adminControls.ts'
import { decodeProductMedia, genericUploadIntent, mediaIntent, mediaPath, type ProductMediaState } from './adminProductMedia.ts'

const props = defineProps<{ request: AdminControlRequest; actorId: string; productId: string }>()
const emit = defineEmits<{ changed: [] }>()
const state = shallowRef<ProductMediaState | null>(null)
const linkedPack = computed(() => Boolean(state.value?.product.productLibraryItemId))
const busy = ref(false); const error = ref<(() => string) | null>(null); const message = ref<(() => string) | null>(null); const reason = ref('')
const video = ref<HTMLVideoElement | null>(null)
const streaming = ref(false); const cameraStarting = ref(false); let stream: MediaStream | null = null
const capture = shallowRef<{ file: File; capturedAt: string; deviceId: string; url: string } | null>(null)
const genericFile = shallowRef<{ file: File; url: string } | null>(null); const genericApproved = ref(false)
const pending = shallowRef<{ path: string; body: unknown } | null>(null)
let generation = 0
const preview = computed(() => capture.value?.url ?? genericFile.value?.url ?? state.value?.previewDataUrl ?? (state.value?.product.imageUrl === state.value?.approvedGenericImageUrl ? state.value?.approvedGenericImageUrl : null))
const mediaLabels: Record<string, readonly [string, string]> = {
  ACTIVE: ['Published', 'Publié'],
  INACTIVE: ['Inactive', 'Inactif'],
  ARCHIVED: ['Archived', 'Archivé'],
  GENERIC_IMAGE: ['Approved image selected', 'Image approuvée sélectionnée'],
  GENERIC_UPLOAD: ['Approved image uploaded', 'Image approuvée importée'],
  CAMERA_IMAGE: ['Camera photo uploaded', 'Photo prise et importée'],
  PUBLICATION: ['Publication status changed', 'État de publication modifié'],
}
const mediaLabel = (value: string) => Object.hasOwn(mediaLabels, value)
  ? t(...mediaLabels[value]!)
  : t('Details unavailable', 'Détails indisponibles')

function captureLabel(value: string) {
  if (/^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))) return formatAdminDateTime(value)
  if (['SEQUO-approved generic image', 'Approved generic catalog image'].includes(value)) {
    return t('Approved standard image', 'Image standard approuvée')
  }
  return ''
}
const recordedCapture = computed(() => {
  const value = state.value?.product.capturedAtLabel
  return value ? captureLabel(value) : ''
})
function stopCamera() { stream?.getTracks().forEach(track => track.stop()); stream = null; streaming.value = false }
function clearCapture() { if (capture.value) URL.revokeObjectURL(capture.value.url); if (genericFile.value) URL.revokeObjectURL(genericFile.value.url); capture.value = null; genericFile.value = null; genericApproved.value = false }
function reset() { generation++; stopCamera(); clearCapture(); state.value = null; pending.value = null; reason.value = ''; error.value = null; message.value = null; busy.value = false }
onBeforeUnmount(reset)
function fail(value: unknown, checkSave = false) {
  error.value = () => {
    const details = displayAdminError(value, t('Product media could not be read. Try again.', 'Impossible de consulter les images du produit. Réessayez.'))
    return checkSave ? `${details} ${t('Refresh to check whether the change was saved, or retry the same action.', 'Actualisez pour vérifier si la modification a été enregistrée, ou relancez la même action.')}` : details
  }
}
async function readback(id: string, version: number) {
  const result = await props.request<unknown>(mediaPath(id))
  if (version !== generation) return false
  state.value = decodeProductMedia(result, id)
  return true
}
async function load() {
  if (busy.value) return
  const id = props.productId; const version = ++generation
  stopCamera(); clearCapture(); state.value = null; error.value = null; message.value = null; busy.value = true
  try { await readback(id, version) } catch (e) { if (version === generation) fail(e) }
  finally { if (version === generation) busy.value = false }
}
async function startCamera() {
  if (!state.value || pending.value || busy.value || cameraStarting.value) return
  const version = generation; error.value = null; stopCamera(); clearCapture()
  if (!navigator.mediaDevices?.getUserMedia) { error.value = () => t('Open Sequo Admin in a supported browser and allow camera access.', 'Ouvrez Sequo Admin dans un navigateur compatible et autorisez l’accès à l’appareil photo.'); return }
  cameraStarting.value = true
  try {
    const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    if (version !== generation) { camera.getTracks().forEach(track => track.stop()); return }
    stream = camera; streaming.value = true; await nextTick()
    if (video.value) { video.value.srcObject = camera; await video.value.play() }
  } catch { if (version === generation) { stopCamera(); error.value = () => t('The camera could not start. Allow camera access or use another camera-enabled browser.', 'Impossible de démarrer l’appareil photo. Autorisez son accès ou utilisez un autre navigateur compatible.') } }
  finally { cameraStarting.value = false }
}
async function takePhoto() {
  const source = video.value
  if (!source?.videoWidth || !source.videoHeight) { error.value = () => t('Wait for a live camera image, then capture again.', 'Attendez que l’image s’affiche, puis reprenez la photo.'); return }
  const version = generation
  const factor = Math.min(1, 1920 / Math.max(source.videoWidth, source.videoHeight))
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.floor(source.videoWidth * factor)); canvas.height = Math.max(1, Math.floor(source.videoHeight * factor))
  const context = canvas.getContext('2d'); if (!context) return
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  if (version !== generation) return
  stopCamera()
  if (!blob || blob.size > 8 * 1024 * 1024) { error.value = () => t('The camera image could not be prepared within the 8 MiB limit. Capture again.', 'Impossible de préparer la photo dans la limite de 8 Mio. Reprenez la photo.'); return }
  clearCapture()
  capture.value = { file: new File([blob], 'camera.jpg', { type: 'image/jpeg' }), capturedAt: new Date().toISOString(), deviceId: `admin-camera-${crypto.randomUUID()}`, url: URL.createObjectURL(blob) }
}
function chooseGeneric(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  clearCapture(); error.value = null
  if (!file) return
  if (file.type !== 'image/jpeg' || !/\.jpe?g$/i.test(file.name) || file.size <= 0 || file.size > 8 * 1024 * 1024) { error.value = () => t('Choose a JPEG image of at most 8 MiB.', 'Choisissez une image JPEG de 8 Mio maximum.'); return }
  genericFile.value = { file, url: URL.createObjectURL(file) }
}
async function submit(intent: { path: string; body: unknown }) {
  const id = state.value?.product.id; if (!id || busy.value) return
  const version = generation; pending.value = intent; error.value = null; message.value = null; busy.value = true
  try {
    await props.request(intent.path, true, 'POST', intent.body)
    if (version !== generation) return
    state.value = null
    if (await readback(id, version)) { pending.value = null; clearCapture(); message.value = () => t('Change saved. See the current photo and publication status below.', 'Modification enregistrée. Consultez la photo et l’état de publication ci-dessous.'); emit('changed') }
  } catch (e) {
    if (version === generation) { state.value = null; fail(e, true) }
  } finally { if (version === generation) busy.value = false }
}
async function act(action: 'generic' | 'generic-file' | 'camera' | 'ACTIVE' | 'INACTIVE') {
  const current = state.value; if (!current || pending.value || busy.value) return
  if (linkedPack.value && action !== 'ACTIVE' && action !== 'INACTIVE') return
  try {
    const key = crypto.randomUUID()
    let intent: { path: string; body: unknown }
    if (action === 'camera') {
      if (!capture.value) throw new AdminDisplayError('Capture an actual camera photograph first.', 'Prenez d’abord une photo avec l’appareil photo.')
      // Shared validation keeps reason, revision and retry identity identical to other media writes.
      const base = mediaIntent(current, reason.value, key, 'INACTIVE').body
      const body = new FormData()
      for (const [name, value] of Object.entries(base)) if (name !== 'status') body.set(name, value)
      body.set('file', capture.value.file); body.set('capturedAt', capture.value.capturedAt); body.set('deviceId', capture.value.deviceId)
      intent = { path: mediaPath(current.product.id) + '/photos/camera', body }
    } else if (action === 'generic-file') {
      if (!genericFile.value) throw new AdminDisplayError('Choose the standard product image to approve first.', 'Choisissez d’abord l’image du produit standard à approuver.')
      intent = genericUploadIntent(current, reason.value, key, genericFile.value.file, genericApproved.value)
    } else intent = mediaIntent(current, reason.value, key, action)
    const operation = action === 'camera'
      ? t('Upload this actual camera photograph', 'Importer cette photo prise avec l’appareil photo')
      : action === 'generic' || action === 'generic-file'
        ? t('Approve and attach this generic image', 'Approuver et joindre cette image générique')
        : action === 'ACTIVE' ? t('Publish this product', 'Publier ce produit') : t('Deactivate this product', 'Désactiver ce produit')
    if (!window.confirm(t(`${operation} for “${current.product.name}”? The server will record your identity and reason.`, `${operation} · « ${current.product.name} » ? Le serveur enregistrera votre identité et votre motif.`))) return
    await submit(intent)
  } catch (e) { fail(e) }
}
async function retry() {
  if (!pending.value || busy.value) return
  // A failed read clears displayed claims, while frozen intent retains its target and bytes.
  const intent = pending.value; const id = props.productId; const version = generation
  error.value = null; busy.value = true
  try {
    await props.request(intent.path, true, 'POST', intent.body)
    if (version !== generation) return
    if (await readback(id, version)) { pending.value = null; clearCapture(); message.value = () => t('Change saved.', 'Modification enregistrée.'); emit('changed') }
  } catch (e) { if (version === generation) { state.value = null; fail(e) } }
  finally { if (version === generation) busy.value = false }
}
async function reviewUncertain() { pending.value = null; await load() }
const working = computed(() => busy.value || cameraStarting.value || pending.value !== null)
const blockLiveRead = computed(() => Boolean(working.value || streaming.value || capture.value || genericFile.value || reason.value.trim()))
let deferredLiveRead = false
let quietlyReading = false
async function refreshQuietly() {
  if (blockLiveRead.value) {
    deferredLiveRead = true
    return
  }
  if (quietlyReading) return
  const version = generation
  quietlyReading = true
  try {
    if (await readback(props.productId, version)) error.value = null
  } catch (failure) {
    if (version === generation) fail(failure)
  } finally {
    quietlyReading = false
  }
}
watch(blockLiveRead, blocked => {
  if (blocked || !deferredLiveRead) return
  deferredLiveRead = false
  void refreshQuietly()
})

watch(() => [props.actorId, props.productId], () => {
  reset()
  deferredLiveRead = false
  void load()
}, { immediate: true })
defineExpose({ working, refreshQuietly })
</script>

<template>
  <section class="media-panel" aria-labelledby="media-panel-heading">
    <header><div><h3 id="media-panel-heading">{{ t('Product photos and publication', 'Photos et publication du produit') }}</h3><p>{{ t('Use a live photograph when the product policy requires it, or the SEQUO-approved image for a standard product.', 'Prenez une photo lorsque la règle du produit l’exige, ou utilisez l’image approuvée par SEQUO pour un produit standard.') }}</p></div></header>
    <button class="media-reload" :disabled="working" type="button" @click="load">{{ busy ? t('Reading…', 'Chargement…') : t('Refresh photo and publication', 'Actualiser la photo et la publication') }}</button>
    <p v-if="error" role="alert" class="media-error">{{ error() }}</p><p v-if="message" role="status">{{ message() }}</p>
    <div v-if="pending" class="media-warning"><p>{{ t('The result is unconfirmed. Retry keeps your original photo and details. Check the recorded history before leaving this page; reloading clears the pending upload.', 'Le résultat reste à confirmer. La relance conserve la photo et les données d’origine. Vérifiez l’historique avant de quitter la page. Recharger la page efface l’envoi en attente.') }}</p><button :disabled="busy" @click="retry">{{ t('Retry identical action', 'Relancer la même action') }}</button><button :disabled="busy" @click="reviewUncertain">{{ t('Refresh and check the result', 'Actualiser et vérifier le résultat') }}</button></div>
    <div v-if="state" class="media-state">
      <h4>{{ state.product.name }}</h4>
      <dl class="operational-facts">
        <div><dt>{{ t('Publication', 'Publication') }}</dt><dd>{{ mediaLabel(state.product.status) }}</dd></div>
        <div v-if="linkedPack"><dt>{{ t('Photo source', 'Source de la photo') }}</dt><dd>{{ t('Product Library', 'Bibliothèque de produits') }}</dd></div>
        <div v-else><dt>{{ t('Photo requirement', 'Photo requise') }}</dt><dd>{{ state.product.photoRequired ? t('Live camera photo', 'Photo prise sur place') : t('Approved standard image allowed', 'Image standard approuvée autorisée') }}</dd></div>
        <div v-if="!linkedPack"><dt>{{ t('Validated camera photo', 'Photo prise et validée') }}</dt><dd>{{ state.product.cameraVerified ? t('Verified', 'Vérifiée') : t('None recorded', 'Aucune enregistrée') }}</dd></div>
        <div v-if="recordedCapture && !linkedPack"><dt>{{ t('Recorded image', 'Image enregistrée') }}</dt><dd>{{ recordedCapture }}</dd></div>
      </dl>
      <img v-if="preview" :src="preview" :alt="t('Current or newly captured product photograph', 'Photo actuelle ou nouvellement prise du produit')" class="media-preview" /><p v-else>{{ t('No preview is available for this product.', 'Aucun aperçu disponible pour ce produit.') }}</p>
      <p v-if="linkedPack">{{ t('This offer uses the shared cover. Manage it on the packaged item in the Product Library.', 'Cette offre utilise la couverture partagée. Gérez-la sur la fiche de l’article emballé dans la bibliothèque de produits.') }}</p>
      <div v-else-if="state.product.kind === 'SellerSpecific'" class="media-camera"><video v-if="streaming" ref="video" autoplay playsinline muted :aria-label="t('Live product camera', 'Aperçu de l’appareil photo')" /><button :disabled="busy || !!pending || streaming || cameraStarting" @click="startCamera">{{ t('Start live camera', 'Ouvrir l’appareil photo') }}</button><button v-if="streaming" :disabled="busy" @click="takePhoto">{{ t('Capture photograph', 'Prendre une photo') }}</button><button v-if="streaming" @click="stopCamera">{{ t('Cancel camera', 'Fermer l’appareil photo') }}</button><p>{{ t('JPEG photos up to 8 MB.', 'Photos JPEG de 8 Mo maximum.') }}</p></div>
      <div v-else><label>{{ t('Standard product image (JPEG, up to 8 MiB)', 'Image du produit standard (JPEG, 8 Mio maximum)') }}<input type="file" accept="image/jpeg,.jpg,.jpeg" :disabled="busy || !!pending" @change="chooseGeneric" /></label><label class="generic-approval"><input v-model="genericApproved" type="checkbox" :disabled="busy || !!pending || !genericFile" />{{ t('I approve this generic image for this standard product on behalf of SEQUO.', 'J’approuve cette image générique pour ce produit standard au nom de SEQUO.') }}</label><p v-if="!state.approvedGenericImageUrl">{{ t('No preset generic image is configured. You can explicitly approve and upload a standard product image here.', 'Aucune image générique prédéfinie. Vous pouvez approuver et importer une image pour ce produit standard ici.') }}</p></div>
      <label>{{ t('Reason for change', 'Motif de la modification') }}<textarea v-model="reason" maxlength="1000" :disabled="busy || !!pending" /></label>
      <div class="media-actions"><button v-if="!linkedPack && state.product.kind === 'SellerSpecific'" :disabled="busy || !!pending || !capture || !reason.trim()" @click="act('camera')">{{ t('Upload captured photo', 'Importer la photo prise') }}</button><template v-else-if="!linkedPack"><button :disabled="busy || !!pending || !genericFile || !genericApproved || !reason.trim()" @click="act('generic-file')">{{ t('Approve and upload generic image', 'Approuver et importer l’image générique') }}</button><button v-if="state.approvedGenericImageUrl" :disabled="busy || !!pending || !reason.trim()" @click="act('generic')">{{ t('Use preset approved image', 'Utiliser l’image prédéfinie approuvée') }}</button></template><button :disabled="busy || !!pending || !reason.trim() || state.product.status === 'ACTIVE'" @click="act('ACTIVE')">{{ t('Publish product', 'Publier le produit') }}</button><button :disabled="busy || !!pending || !reason.trim() || state.product.status !== 'ACTIVE'" @click="act('INACTIVE')">{{ t('Deactivate product', 'Désactiver le produit') }}</button></div>
      <details v-if="state.history.length">
        <summary>{{ t('Photo and publication history', 'Historique des photos et de la publication') }} ({{ state.history.length }})</summary>
        <AdminRecordHistory :entries="state.history.map(event => ({
          id: event.id, title: mediaLabel(event.action), at: event.createdAt,
          actor: referenceText(event, 'actorUserId', ''), note: event.reason,
        }))" />
      </details>
    </div>
  </section>
</template>

<style scoped>
.media-panel { border:1px solid var(--border,#dce5df); border-radius:14px; background:var(--surface,#fff); padding:22px; margin-top:22px; }
h3,h4 { margin:0 0 8px; } p { font-size:13px; line-height:1.5; color:var(--muted,#53665c); }
.media-actions { display:flex; flex-wrap:wrap; align-items:end; gap:10px; margin:14px 0; }
.media-reload { margin-bottom: 12px; }
label { display:flex; flex-direction:column; gap:6px; font-size:13px; flex:1; } input,textarea { font:inherit; padding:10px; border:1px solid #baccc1; border-radius:7px; } textarea { min-height:65px; }
button { border:1px solid #b6cbbd; border-radius:8px; padding:10px 14px; color:#164d35; background:#f4f8f5; cursor:pointer; } button:disabled { opacity:.5; cursor:default; }
.media-preview,.media-camera video { display:block; max-width:256px; max-height:256px; object-fit:contain; border-radius:8px; margin:12px 0; }
.media-camera button { margin:0 8px 8px 0; } .media-warning { border:1px solid #d6ac49; padding:12px; background:#fffaf0; border-radius:8px; } .media-warning button { margin-right:8px; }
.media-error { color:#9a302e; } details { margin-top:20px; font-size:13px; }
.generic-approval { flex-direction:row; align-items:center; margin:12px 0; } .generic-approval input { width:16px; height:16px; min-height:16px; flex:0 0 auto; }
</style>
