<script setup lang="ts">
import AdminIcon from './AdminIcon.vue'
import PartnerDocumentReview from './PartnerDocumentReview.vue'
import { t } from './adminLocale'
import type { AdminControlRequest } from './adminControls'
import type { PartnerApplication, RiderReviewAttachment } from './partnerOnboarding'

defineProps<{
  application: PartnerApplication
  download: (applicationId: string, attachment: RiderReviewAttachment) => Promise<Blob>
  request?: AdminControlRequest
  disabled?: boolean
  refreshing?: boolean
  mapPinUrl?: string | null
  approvedPinUrl?: string | null
}>()
const emit = defineEmits<{
  saved: [application: PartnerApplication]
  working: [busy: boolean]
  unconfirmed: [value: boolean]
  refresh: []
}>()
</script>

<template>
  <section class="partner-application-checks" :aria-label="t('Documents and verification', 'Documents et vérification')">
    <h4>{{ t('Documents and verification', 'Documents et vérification') }}</h4>
    <PartnerDocumentReview v-if="application.documentReview" :key="application.id" :application="application" :download="download"
      :request="request" :disabled="disabled" :refreshing="refreshing" @saved="emit('saved', $event)" @working="emit('working', $event)"
      @unconfirmed="emit('unconfirmed', $event)" @refresh="emit('refresh')" />
    <ul class="partner-check-list">
      <li>
        <span class="partner-check-icon" aria-hidden="true"><AdminIcon name="badge" :size="19" /></span>
        <div>
          <strong>{{ t('Applicant and contact', 'Identité et coordonnées') }}</strong>
          <p>{{ t('Check the submitted name and contact details.', 'Vérifiez le nom et les coordonnées déclarées.') }}</p>
        </div>
      </li>
      <li v-if="application.kind === 'VENDOR'">
        <span class="partner-check-icon" aria-hidden="true"><AdminIcon name="storefront" :size="19" /></span>
        <div>
          <strong>{{ t('Shop and pickup area', 'Commerce et zone de retrait') }}</strong>
          <p>{{ t('Confirm the shop name and where orders can be picked up.',
            'Confirmez le nom du commerce et le lieu de retrait des commandes.') }}</p>
        </div>
      </li>
      <li v-else>
        <span class="partner-check-icon" aria-hidden="true"><AdminIcon name="location_on" :size="19" /></span>
        <div>
          <strong>{{ t('Relay point and location', 'Point relais et localisation') }}</strong>
          <p>{{ t('Confirm the site name, area and map pin.',
            'Confirmez le nom, la zone et le repère du point relais.') }}</p>
          <a v-if="approvedPinUrl || mapPinUrl" :href="approvedPinUrl || mapPinUrl || undefined" target="_blank" rel="noopener noreferrer">
            {{ approvedPinUrl ? t('View approved map pin', 'Voir le repère approuvé') : t('View submitted map pin', 'Voir le repère fourni') }}
            <AdminIcon name="external" :size="14" aria-hidden="true" />
          </a>
          <p v-else class="partner-pin-note">
            {{ application.state === 'PENDING'
              ? t('No map pin was submitted. Add one during approval.', 'Aucun repère n’a été fourni. Ajoutez-en un lors de l’approbation.')
              : t('No map pin was submitted.', 'Aucun repère n’a été fourni.') }}
          </p>
        </div>
      </li>
    </ul>
    <p v-if="!application.documentReview" class="partner-check-note">
      <AdminIcon name="info" :size="16" aria-hidden="true" />
      {{ t('No verification documents were uploaded with this application.',
        'Aucun justificatif n’a été téléversé avec cette candidature.') }}
    </p>
  </section>
</template>

<style scoped>
.partner-application-checks {
  display: grid;
  gap: 8px;
}

.partner-application-checks h4 {
  margin: 0;
  color: var(--muted);
  font-size: .75rem;
  letter-spacing: .045em;
  text-transform: uppercase;
}

.partner-check-list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--line);
}

.partner-check-list li {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding-block: 10px;
  border-block-end: 1px solid var(--line);
}

.partner-check-icon {
  display: grid;
  flex: 0 0 32px;
  height: 32px;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-soft);
}

.partner-check-list strong {
  font-size: .86rem;
}

.partner-check-list p,
.partner-check-note {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: .79rem;
}

.partner-check-list a {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-block-start: 5px;
  color: var(--green-ink);
  text-underline-offset: 3px;
}

.partner-check-list .partner-pin-note {
  margin-block-start: 5px;
}

.partner-check-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
</style>
