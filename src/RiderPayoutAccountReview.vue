<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import { AdminDisplayError, AdminRequestError, displayAdminError, isTemporaryAdminFailure } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { type PartnerApplication, type RiderReviewAttachment, checkedPartnerApplication } from './partnerOnboarding'
import {
  type RiderPayoutDecision, type RiderPayoutRequest, type RiderPayoutReviewIntent, type RiderPayoutReviewOverview,
  checkedPayoutReviewOverview, checkedPendingPayoutRequest, payoutRejectionLimit, preparePayoutReview,
} from './riderPayoutAccountReview'

const props = defineProps<{
  courierId: string
  actorId: string
  request: AdminControlRequest
  downloadIdentityPhoto: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
}>()
const headingId = useId()
const formId = useId()
const overview = ref<RiderPayoutReviewOverview>()
const review = ref<RiderPayoutRequest>()
const decision = ref<RiderPayoutDecision>()
const identityMatched = ref(false)
const walletOwnershipChecked = ref(false)
const reason = ref('')
const reading = ref(false)
const opening = ref(false)
const working = ref(false)
const intent = ref<RiderPayoutReviewIntent>()
const error = ref<(() => string)>()
const success = ref<(() => string)>()
const photoUrl = ref<string>()
const photoReading = ref(false)
const photoMessage = ref<(() => string)>()
const pending = computed(() => overview.value?.requests.find(item => item.status === 'PENDING'))
const history = computed(() => overview.value?.requests.filter(item => item.status !== 'PENDING') ?? [])
const basePath = computed(() => `/api/admin/web/couriers/${encodeURIComponent(props.courierId)}/payout-account`)
const requestPath = (id: string) => `${basePath.value}/requests/${encodeURIComponent(id)}`
const canSubmit = computed(() => decision.value === 'APPROVE'
  ? identityMatched.value && walletOwnershipChecked.value
  : decision.value === 'REJECT' && reason.value.trim().length > 0)
let generation = 0
let photoGeneration = 0

function label(status: RiderPayoutRequest['status']) {
  const labels = {
    PENDING: ['Needs review', 'À examiner'],
    VERIFIED: ['Verified', 'Vérifié'],
    REJECTED: ['Declined', 'Refusé'],
    SUPERSEDED: ['Replaced', 'Remplacé'],
  } as const
  const [english, french] = labels[status]
  return t(english, french)
}

function accountSummary(item: RiderPayoutRequest) {
  const provider = item.provider === 'YAS_TOGO' ? 'Mixx by Yas' : 'Moov Africa'
  return [item.accountHolderName, provider, item.phoneNumber].join(' · ')
}

function clearPhoto() {
  photoGeneration++
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value)
  photoUrl.value = undefined
  photoReading.value = false
  photoMessage.value = undefined
}

function clearReview() {
  clearPhoto()
  review.value = undefined
  decision.value = undefined
  identityMatched.value = false
  walletOwnershipChecked.value = false
  reason.value = ''
  intent.value = undefined
}

function accessLost(failure: unknown) {
  return failure instanceof AdminRequestError && (failure.status === 401 || failure.status === 403)
}

async function load(quiet = false) {
  if (reading.value || opening.value || working.value || (quiet && review.value)) return
  const riderId = props.courierId
  const version = generation
  reading.value = true
  if (!quiet) {
    clearReview()
    success.value = undefined
  }
  error.value = undefined
  try {
    const data = await props.request<unknown>(basePath.value)
    if (version === generation) overview.value = checkedPayoutReviewOverview(data, riderId)
  } catch (failure) {
    if (version !== generation) return
    if (accessLost(failure)) overview.value = undefined
    error.value = () => displayAdminError(failure,
      t('Could not load receiving accounts.', 'Impossible de charger les comptes de versement.'))
  } finally {
    if (version === generation) reading.value = false
  }
}

async function openReview() {
  const expected = pending.value
  if (!expected || opening.value || reading.value) return
  const riderId = props.courierId
  const version = generation
  opening.value = true
  error.value = undefined
  success.value = undefined
  try {
    const data = await props.request<unknown>(requestPath(expected.id))
    if (version === generation) review.value = checkedPendingPayoutRequest(data, riderId, expected)
  } catch (failure) {
    if (version !== generation) return
    if (accessLost(failure)) overview.value = undefined
    if (failure instanceof AdminRequestError && failure.status === 404) {
      opening.value = false
      await load()
      if (version !== generation) return
    }
    error.value ??= () => displayAdminError(failure,
      t('Could not open this request. Refresh and try again.', 'Impossible d’ouvrir cette demande. Actualisez puis réessayez.'))
  } finally {
    if (version === generation) opening.value = false
  }
}

async function showIdentityPhoto() {
  const applicationId = overview.value?.identity.approvedApplicationId
  const riderId = props.courierId
  if (!applicationId || photoReading.value || !review.value) return
  clearPhoto()
  const version = photoGeneration
  photoReading.value = true
  try {
    const data = await props.request<PartnerApplication>(`/api/admin/web/partner-applications/${encodeURIComponent(applicationId)}`)
    if (version !== photoGeneration) return
    const application = checkedPartnerApplication(data, applicationId, 'RIDER')
    if (application.state !== 'APPROVED' || application.operation?.entityId !== riderId ||
        application.operation.action !== 'APPROVE') {
      throw new AdminDisplayError('The approved enrollment could not be verified.', 'Impossible de vérifier le dossier approuvé.')
    }
    const attachment = application.reviewRequests?.flatMap(item => item.attachments).find(item =>
      item.photoKind === 'IDENTITY_PHOTO' && (item.contentType === 'image/jpeg' || item.contentType === 'image/png'))
    if (!attachment) {
      photoMessage.value = () => t('No identity photo in the enrollment. Use the original document or a recorded in-person check.',
        'Le dossier ne contient aucune photo d’identité. Consultez le document original ou une vérification en agence enregistrée.')
      return
    }
    const picture = await props.downloadIdentityPhoto(applicationId, attachment)
    if (version === photoGeneration) photoUrl.value = URL.createObjectURL(picture)
  } catch (failure) {
    if (version !== photoGeneration) return
    if (accessLost(failure)) {
      clearReview()
      overview.value = undefined
      error.value = () => displayAdminError(failure, t('Access denied.', 'Accès refusé.'))
      return
    }
    photoMessage.value = () => displayAdminError(failure,
      t('Could not open the private identity photo.', 'Impossible d’ouvrir la photo d’identité confidentielle.'))
  } finally {
    if (version === photoGeneration) photoReading.value = false
  }
}

function cancelReview() {
  clearReview()
  error.value = undefined
}

async function submit() {
  const item = review.value
  if (!item || !decision.value || working.value) return
  const riderId = props.courierId
  const version = generation
  working.value = true
  error.value = undefined
  clearPhoto()
  try {
    const body = intent.value ??= preparePayoutReview(item, decision.value, crypto.randomUUID(), reason.value,
      identityMatched.value, walletOwnershipChecked.value)
    const data = await props.request<unknown>(`${requestPath(item.id)}/decision`, true, 'POST', body)
    if (version !== generation) return
    const result = checkedPayoutReviewOverview(data, riderId)
    overview.value = result
    clearReview()
    const saved = result.requests.find(entry => entry.id === item.id)
    const matches = saved?.reviewedAt && (body.decision === 'APPROVE'
      ? saved.status === 'VERIFIED' || saved.status === 'SUPERSEDED'
      : saved.status === 'REJECTED')
    if (!matches) {
      error.value = () => t('The decision could not be confirmed here. Review the current request history.',
        'Impossible de confirmer la décision ici. Consultez l’historique des demandes.')
    } else {
      success.value = () => body.decision === 'APPROVE'
        ? t('Receiving account approved.', 'Compte de versement validé.')
        : t('Request declined.', 'Demande refusée.')
    }
  } catch (failure) {
    if (version !== generation) return
    if (accessLost(failure)) {
      clearReview()
      overview.value = undefined
    } else if (failure instanceof AdminRequestError && (failure.status === 409 || failure.status === 404)) {
      working.value = false
      await load()
      if (version !== generation) return
      error.value ??= () => t('This request changed. Review the updated history before deciding.',
        'Cette demande a changé. Consultez l’historique actualisé avant de prendre une décision.')
      return
    } else if (!isTemporaryAdminFailure(failure) && !(failure instanceof AdminDisplayError)) {
      clearReview()
    }
    error.value = () => displayAdminError(failure,
      t('Could not confirm the decision. Refresh the history to check its status.',
        'Impossible de confirmer la décision. Actualisez l’historique pour vérifier son état.'))
  } finally {
    if (version === generation) working.value = false
  }
}

watch(() => [props.courierId, props.actorId], () => {
  generation++
  clearReview()
  overview.value = undefined
  reading.value = opening.value = working.value = false
  void load()
}, { immediate: true })
onBeforeUnmount(() => {
  generation++
  clearReview()
})
defineExpose({ working, refreshQuietly: () => load(true) })
</script>

<template>
  <article class="panel payout-review" :aria-labelledby="headingId">
    <div class="panel-heading">
      <div>
        <h3 :id="headingId">{{ t('Mobile Money receiving account', 'Compte de versement Mobile Money') }}</h3>
        <p class="subtle">{{ t('Review the destination for future payouts.', 'Vérifiez le compte destiné aux futurs versements.') }}</p>
      </div>
      <button class="secondary" type="button" :disabled="reading || opening || working" @click="load()">
        {{ t('Refresh', 'Actualiser') }}
      </button>
    </div>

    <p v-if="reading && !overview" role="status">{{ t('Loading…', 'Chargement…') }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <p v-if="success" role="status">{{ success() }}</p>
    <div v-if="overview" class="payout-review-body">
      <div class="payout-review-row">
        <div>
          <strong>{{ t('Current verified account', 'Compte vérifié actuel') }}</strong>
          <p v-if="overview.verifiedAccount">{{ accountSummary(overview.verifiedAccount) }}</p>
          <p v-else class="subtle">{{ t('No receiving account verified yet.', 'Aucun compte de versement vérifié.') }}</p>
        </div>
        <span v-if="overview.verifiedAccount" class="payout-review-pill verified">{{ label('VERIFIED') }}</span>
      </div>

      <div v-if="pending" class="payout-review-row">
        <div>
          <strong>{{ t('Pending request', 'Demande en attente') }}</strong>
          <p>{{ accountSummary(pending) }}</p>
          <p class="subtle">{{ formatAdminDateTime(pending.submittedAt) }}</p>
        </div>
        <button v-if="!review" class="secondary" type="button" :disabled="reading || opening || working" @click="openReview">
          {{ opening ? t('Opening…', 'Ouverture…') : t('Review request', 'Examiner la demande') }}
        </button>
      </div>

      <form v-if="review" class="payout-review-form" :aria-labelledby="formId" @submit.prevent="submit">
        <h4 :id="formId">{{ t('Verify receiving account', 'Vérifier le compte de versement') }}</h4>
        <dl class="payout-review-compare">
          <div>
            <dt>{{ t('Submitted account holder', 'Titulaire déclaré') }}</dt>
            <dd>{{ review.accountHolderName }}</dd>
          </div>
          <div>
            <dt>{{ t('Mobile Money number', 'Numéro Mobile Money') }}</dt>
            <dd>{{ intent ? pending?.phoneNumber : review.phoneNumber }}</dd>
          </div>
          <div v-if="overview.identity.reviewedName">
            <dt>{{ t('Name on approved enrollment', 'Nom dans le dossier approuvé') }}</dt>
            <dd>{{ overview.identity.reviewedName }}</dd>
            <dd v-if="overview.identity.reviewedAt" class="subtle">{{ formatAdminDateTime(overview.identity.reviewedAt) }}</dd>
          </div>
          <div v-else>
            <dt>{{ t('Linked profile name', 'Nom du profil associé') }}</dt>
            <dd>{{ overview.identity.profileName || '—' }}</dd>
            <dd class="subtle">{{ t('Check the rider’s original identity document.', 'Vérifiez le document d’identité original du livreur.') }}</dd>
          </div>
        </dl>

        <div v-if="overview.identity.approvedApplicationId" class="payout-review-photo">
          <button v-if="photoUrl" class="text-button" type="button" :disabled="working" @click="clearPhoto">
            {{ t('Hide identity photo', 'Masquer la photo d’identité') }}
          </button>
          <button v-else class="text-button" type="button" :disabled="working || photoReading || Boolean(intent)" @click="showIdentityPhoto">
            {{ photoReading ? t('Loading photo…', 'Chargement de la photo…') : t('View enrollment identity photo', 'Voir la photo d’identité du dossier') }}
          </button>
          <img v-if="photoUrl" :src="photoUrl" :alt="t('Identity document from the approved rider enrollment', 'Document d’identité du dossier approuvé')">
          <p v-if="photoMessage" class="subtle" role="status">{{ photoMessage() }}</p>
        </div>

        <fieldset :disabled="working || Boolean(intent)">
          <legend>{{ t('Decision', 'Décision') }}</legend>
          <div class="payout-review-choices">
            <label><input v-model="decision" type="radio" value="APPROVE"> {{ t('Approve', 'Valider') }}</label>
            <label><input v-model="decision" type="radio" value="REJECT"> {{ t('Decline', 'Refuser') }}</label>
          </div>

          <template v-if="decision === 'APPROVE'">
            <p class="subtle">{{ t('Confirm control of this wallet through your operations process. Keep PINs and one-time codes private.',
              'Confirmez que le livreur contrôle ce compte selon votre procédure opérationnelle. Préservez la confidentialité des codes PIN et des codes à usage unique.') }}</p>
            <label><input v-model="identityMatched" type="checkbox">
              {{ t('I matched the account holder to the rider’s verified identity.',
                'J’ai comparé le titulaire à l’identité vérifiée du livreur.') }}</label>
            <label><input v-model="walletOwnershipChecked" type="checkbox">
              {{ t('I confirmed the rider controls this Mobile Money account.',
                'J’ai confirmé que le livreur contrôle ce compte Mobile Money.') }}</label>
          </template>
          <label v-else-if="decision === 'REJECT'" class="payout-review-reason">
            <strong>{{ t('Reason shown to the rider', 'Motif communiqué au livreur') }}</strong>
            <textarea v-model="reason" :maxlength="payoutRejectionLimit" rows="3" required />
          </label>
        </fieldset>

        <div class="payout-review-actions">
          <button class="secondary" type="button" :disabled="working" @click="cancelReview">
            {{ t('Close review', 'Fermer l’examen') }}
          </button>
          <button class="primary" type="submit" :disabled="working || !(intent || canSubmit)">
            {{ working ? t('Saving…', 'Enregistrement…') : intent ? t('Retry same decision', 'Réessayer la même décision')
              : t('Save decision', 'Enregistrer la décision') }}
          </button>
        </div>
      </form>

      <details v-if="history.length" class="payout-review-history">
        <summary>{{ t('Recent request history', 'Historique récent des demandes') }} ({{ history.length }})</summary>
        <ul>
          <li v-for="item in history" :key="item.id" class="payout-review-row">
            <div>
              <strong>{{ accountSummary(item) }}</strong>
              <p class="subtle">{{ formatAdminDateTime(item.reviewedAt ?? item.submittedAt) }}</p>
              <p v-if="item.reason">{{ item.reason }}</p>
            </div>
            <span class="payout-review-pill" :class="{ verified: item.status === 'VERIFIED' }">{{ label(item.status) }}</span>
          </li>
        </ul>
      </details>
    </div>
  </article>
</template>

<style scoped>
.payout-review { margin-top: 1rem; }
.payout-review h3, .payout-review h4, .payout-review p { margin: 0; }
.payout-review .panel-heading { align-items: flex-start; }
.payout-review .panel-heading .subtle { margin-top: .35rem; }
.payout-review-body { display: grid; gap: .75rem; }
.payout-review-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding: .75rem;
  border: 1px solid var(--line);
  border-radius: .45rem;
}
.payout-review-row p { margin-top: .25rem; overflow-wrap: anywhere; }
.payout-review-pill {
  border-radius: 999px;
  padding: .2rem .55rem;
  color: var(--muted);
  border: 1px solid var(--line);
  white-space: nowrap;
  font-size: .82em;
}
.payout-review-pill.verified { color: var(--success-text, var(--ink)); }
.payout-review-form { display: grid; gap: .85rem; padding: 1rem; border: 1px solid var(--line); border-radius: .45rem; }
.payout-review-compare { display: grid; gap: .75rem 1rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); margin: 0; }
.payout-review-compare > div {
  display: grid;
  align-content: start;
  grid-template-columns: minmax(0, 1fr);
  gap: .22rem;
  padding: .6rem .7rem;
  border: 0;
  border-radius: .35rem;
  background: var(--surface-soft);
}
.payout-review-compare dt { color: var(--muted); font-size: .9em; }
.payout-review-compare dd { color: var(--ink); font-weight: 600; margin: 0; overflow-wrap: anywhere; }
.payout-review-compare dd.subtle { font-weight: 400; color: var(--muted); }
.payout-review-photo { display: grid; justify-items: start; gap: .5rem; }
.payout-review-photo img { display: block; max-width: 100%; max-height: 23rem; border-radius: .45rem; }
.payout-review fieldset { display: grid; gap: .65rem; margin: 0; padding: .8rem; border: 1px solid var(--line); border-radius: .45rem; }
.payout-review fieldset label:not(.payout-review-reason) { display: flex; align-items: flex-start; gap: .55rem; }
.payout-review fieldset input:is([type="checkbox"], [type="radio"]) {
  width: 1rem;
  height: 1rem;
  min-height: 0;
  flex: none;
  margin: .12rem 0 0;
  padding: 0;
  accent-color: var(--green);
}
.payout-review fieldset input:is([type="checkbox"], [type="radio"]):focus-visible {
  outline: 2px solid var(--dispatch-focus, var(--green));
  outline-offset: 3px;
}
.payout-review-choices, .payout-review-actions { display: flex; flex-wrap: wrap; gap: .65rem; }
.payout-review-choices { column-gap: 1.2rem; }
.payout-review-actions { justify-content: flex-end; }
.payout-review-reason { display: grid; gap: .45rem; }
.payout-review-history summary { cursor: pointer; padding: .45rem 0; }
.payout-review-history ul { display: grid; gap: .4rem; margin: .4rem 0 0; padding: 0; list-style: none; }
</style>
