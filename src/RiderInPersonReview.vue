<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import type { AdminControlRequest } from './adminControls'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { partnerMapPinUrl, type PartnerApplication, type RiderVerificationPhotoKind } from './partnerOnboarding'
import { activeRiderInPersonVisit, recordRiderInPersonReview, riderInPersonIntent, riderOriginalLabel,
  type RiderInPersonIntent } from './riderInPersonReview'

const props = defineProps<{ application: PartnerApplication; request: AdminControlRequest; disabled: boolean; visitCode?: string }>()
const emit = defineEmits<{
  verified: [application: PartnerApplication]
  working: [busy: boolean]
  unconfirmed: [value: boolean]
  refresh: []
}>()

const visit = computed(() => props.application.verification?.visit)
const activeVisit = computed(() => activeRiderInPersonVisit(props.application))
const site = computed(() => visit.value?.site)
const mapUrl = computed(() => partnerMapPinUrl(site.value?.latitude ?? null, site.value?.longitude ?? null))
const requiredOriginals = computed(() => Array.isArray(visit.value?.requiredOriginalKinds) ? visit.value.requiredOriginalKinds : [])
const reference = ref('')
const checked = ref<RiderVerificationPhotoKind[]>([])
const showForm = ref(false)
const reviewedRevision = ref<string>()
const reviewChanged = ref(false)
const writing = ref(false)
const retry = ref<RiderInPersonIntent>()
const error = ref<(() => string) | null>(null)
const canSend = computed(() => Boolean(reference.value.trim()) && requiredOriginals.value.length > 0 &&
  requiredOriginals.value.every(kind => checked.value.includes(kind)))
let mounted = true
onBeforeUnmount(() => { mounted = false })

function resetForm() {
  showForm.value = false
  reviewedRevision.value = undefined
  reference.value = ''
  checked.value = []
  retry.value = undefined
  error.value = null
}

function openForm() {
  reviewedRevision.value = props.application.updatedAt
  reference.value = props.visitCode ?? ''
  reviewChanged.value = false
  showForm.value = true
}

watch(() => props.application.updatedAt, nextRevision => {
  if (!showForm.value || writing.value || retry.value || nextRevision === reviewedRevision.value) return
  resetForm()
  reviewChanged.value = true
})

watch(() => [site.value?.id, site.value?.address, visit.value?.selectedAt], (current, previous) => {
  if (current.every((value, index) => value === previous[index])) return
  resetForm()
  reviewChanged.value = true
  emit('unconfirmed', false)
})
watch(() => visit.value?.verifiedAt, verifiedAt => {
  if (!verifiedAt) return
  resetForm()
  emit('unconfirmed', false)
})

async function send() {
  const selection = activeVisit.value
  if (props.disabled || writing.value || !selection || (!retry.value && reviewedRevision.value !== props.application.updatedAt)) return
  const applicationId = props.application.id
  let intent = retry.value
  let refreshRequired = false
  error.value = null
  try {
    intent ??= riderInPersonIntent(props.application, reference.value, checked.value, crypto.randomUUID())
    reference.value = intent.visitReference
    writing.value = true
    emit('working', true)
    const confirmed = await recordRiderInPersonReview(props.request, applicationId, intent)
    if (!mounted || props.application.id !== applicationId) return
    resetForm()
    emit('unconfirmed', false)
    emit('verified', confirmed)
  } catch (failure) {
    if (!mounted || props.application.id !== applicationId) return
    if (failure instanceof AdminRequestError && failure.status === 409) {
      retry.value = undefined
      emit('unconfirmed', false)
      refreshRequired = true
    } else if (writing.value && (!(failure instanceof AdminRequestError) || failure.status == null ||
        failure.status >= 500 || failure.status === 408 || failure.status === 429)) {
      retry.value = intent
      emit('unconfirmed', true)
    }
    error.value = () => displayAdminError(failure,
      t('Could not confirm the in-person check.', 'Impossible de confirmer la vérification en personne.'))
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
  <section class="rider-visit-review" :aria-label="t('In-person verification', 'Vérification en personne')">
    <header class="rider-visit-header">
      <h4><AdminIcon name="shield" :size="18" />{{ t('In-person verification', 'Vérification en personne') }}</h4>
      <span class="rider-visit-status">{{ visit?.verifiedAt ? t('Originals checked', 'Originaux vérifiés')
        : visit?.siteAvailable && site && application.state === 'PENDING' ? t('Awaiting visit', 'En attente de la visite')
        : application.state === 'PENDING' ? t('Location unavailable', 'Lieu indisponible')
        : t('Visit not confirmed', 'Visite non confirmée') }}</span>
    </header>
    <dl v-if="site" class="rider-visit-location">
      <div>
        <dt>{{ t('Verification location', 'Lieu de vérification') }}</dt>
        <dd><strong>{{ site.name }}</strong><br />{{ site.address }}</dd>
      </div>
      <div v-if="site.hours"><dt>{{ t('Opening hours', 'Horaires d’ouverture') }}</dt><dd>{{ site.hours }}</dd></div>
      <div v-if="mapUrl">
        <dt>{{ t('Map', 'Carte') }}</dt>
        <dd><a :href="mapUrl" target="_blank" rel="noopener noreferrer">{{ t('View verification location', 'Voir le lieu de vérification') }}</a></dd>
      </div>
      <div v-if="visit?.verifiedAt">
        <dt>{{ t('Originals checked on', 'Originaux vérifiés le') }}</dt>
        <dd><time :datetime="visit.verifiedAt">{{ formatAdminDateTime(visit.verifiedAt) }}</time></dd>
      </div>
    </dl>
    <p v-if="application.state === 'PENDING' && !visit?.verifiedAt && !visit?.siteAvailable" class="subtle">
      {{ t('The applicant must choose an available verification location in Sequo Rider before this visit can be recorded.',
        'La personne candidate doit choisir un lieu de vérification disponible dans Sequo Rider avant l’enregistrement de cette visite.') }}
    </p>
    <p v-else-if="application.state === 'PENDING' && !visit?.verifiedAt && !activeVisit" class="subtle">
      {{ t('The verification details are incomplete. Refresh the application before recording a check.',
        'Les informations de vérification sont incomplètes. Actualisez la candidature avant d’enregistrer la vérification.') }}
    </p>
    <ul v-if="visit?.verifiedAt && requiredOriginals.length" class="rider-visit-originals">
      <li v-for="kind in requiredOriginals" :key="kind"><AdminIcon name="check" :size="16" />{{ riderOriginalLabel(kind) }}</li>
    </ul>
    <p v-if="reviewChanged && activeVisit && !showForm" role="status" class="subtle">
      {{ t('The application changed. Reopen the check to review the current details.',
        'La candidature a changé. Rouvrez la vérification pour examiner les informations actuelles.') }}
    </p>
    <div v-if="activeVisit && !showForm">
      <button type="button" class="secondary" :disabled="disabled" @click="openForm">
        {{ t('Record originals check', 'Enregistrer la vérification des originaux') }}
      </button>
    </div>
    <form v-if="activeVisit && showForm" class="rider-visit-form" @submit.prevent="send">
      <label>
        {{ t('Visit reference', 'Référence de visite') }}
        <input v-model="reference" required maxlength="17" autocomplete="off" autocapitalize="off" :spellcheck="false"
          :readonly="disabled || Boolean(retry)" aria-describedby="rider-visit-reference-help" />
      </label>
      <p id="rider-visit-reference-help" class="subtle">
        {{ t('Enter the reference the applicant shows in Sequo Rider. Check only the originals you saw at this location.',
          'Saisissez la référence affichée par la personne candidate dans Sequo Rider. Cochez uniquement les originaux examinés sur place.') }}
      </p>
      <fieldset :disabled="disabled || Boolean(retry)">
        <legend>{{ t('Originals checked in person', 'Originaux contrôlés en personne') }}</legend>
        <label v-for="kind in requiredOriginals" :key="kind" class="rider-visit-checkbox">
          <input v-model="checked" type="checkbox" :value="kind" />{{ riderOriginalLabel(kind) }}
        </label>
      </fieldset>
      <p v-if="error" role="alert" class="error-text">{{ error() }}</p>
      <p v-if="retry" class="subtle">
        {{ t('Retry the same check to confirm whether it was recorded.', 'Relancez la même vérification pour confirmer son enregistrement.') }}
      </p>
      <div class="rider-visit-actions">
        <button type="submit" :disabled="disabled || !canSend">
          {{ retry ? t('Retry the same check', 'Relancer la même vérification') : t('Save in-person check', 'Enregistrer le contrôle en personne') }}
        </button>
        <button v-if="!retry" type="button" class="secondary" :disabled="disabled" @click="resetForm">{{ t('Cancel', 'Annuler') }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.rider-visit-review { display: grid; gap: .75rem; background: var(--surface); padding: .85rem; border: 1px solid var(--line); border-radius: .7rem; }
.rider-visit-header, .rider-visit-header h4, .rider-visit-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.rider-visit-header { justify-content: space-between; }
.rider-visit-status { border: 1px solid var(--line); border-radius: 999px; padding: .24rem .55rem; font-size: .82rem; font-weight: 600; }
.rider-visit-header h4, .rider-visit-review p, .rider-visit-location, .rider-visit-location dd, .rider-visit-form fieldset { margin: 0; }
.rider-visit-location { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .65rem 1rem; }
.rider-visit-location dt { color: var(--muted); font-size: .83rem; }
.rider-visit-location dd { white-space: pre-line; overflow-wrap: anywhere; }
.rider-visit-originals { list-style: none; display: grid; gap: .3rem; padding: 0; margin: 0; }
.rider-visit-originals li { display: flex; align-items: center; gap: .4rem; }
.rider-visit-form, .rider-visit-form > label { display: grid; gap: .45rem; }
.rider-visit-form fieldset { border: 1px solid var(--line); border-radius: .5rem; padding: .45rem .65rem; min-inline-size: 0; }
.rider-visit-checkbox { display: flex; align-items: baseline; gap: .55rem; padding-block: .25rem; }
.rider-visit-checkbox input { width: auto; margin: 0; }
</style>
