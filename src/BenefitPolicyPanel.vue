<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { adminLanguage, t } from './adminLocale'
import { businessPolicyGroup, planEligibility, subscriptionPlanSummary, type BusinessParameters } from './adminReads'
import type { AdminControlRequest } from './adminControls'
import BusinessPolicyRows from './BusinessPolicyRows.vue'

const props = defineProps<{ request: AdminControlRequest; planId?: string; refreshKey?: number }>()
const data = ref<BusinessParameters>()
const loading = ref(false)
const failed = ref<(() => string) | null>(null)
let generation = 0
const subscription = computed(() => data.value?.parameters?.find(parameter => parameter.key === 'subscriber-discounts'))
const rules = computed(() => subscription.value?.effectiveValues['Customer eligibility'] ? t(...planEligibility) : '')
const planRule = computed(() => props.planId ? subscriptionPlanSummary(adminLanguage.value, subscription.value?.effectiveValues[`Plan ${props.planId}`]) : '')
const groups = computed(() => (data.value?.parameters ?? [])
  .filter(parameter => parameter.key === 'subscriber-discounts' || parameter.key === 'referral-credits')
  .map(businessPolicyGroup))

async function load() {
  const current = ++generation
  loading.value = true
  try {
    const response = await props.request<BusinessParameters>('/api/admin/web/business-parameters')
    if (current === generation) {
      data.value = response
      failed.value = null
    }
  } catch (failure) {
    if (current === generation) {
      failed.value = () => displayAdminError(failure, t('Benefit rules are unavailable. Refresh to try again.', 'Les conditions des avantages sont indisponibles. Actualisez pour réessayer.'))
    }
  } finally {
    if (current === generation) loading.value = false
  }
}
watch(() => props.refreshKey, () => { void load() }, { immediate: true })
defineExpose({ refresh: load })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <article class="panel">
    <h3>{{ planId ? t('Who gets this discount', 'Qui a droit à cette réduction') : t('Subscription and referral rules', 'Conditions d’abonnement et de parrainage') }}</h3>
    <p v-if="loading && !data" role="status">{{ t('Loading benefit rules…', 'Chargement des conditions des avantages…') }}</p>
    <p v-else-if="failed && !data" class="error-text" role="alert">{{ failed() }}</p>
    <template v-else-if="planId">
      <p v-if="planRule">{{ planRule }}</p>
      <p v-if="rules">{{ rules }}</p>
      <p v-if="!planRule && !rules" role="status">{{ t('Eligibility details are unavailable for this plan.', 'Les conditions d’éligibilité de cette offre sont indisponibles.') }}</p>
    </template>
    <BusinessPolicyRows v-else-if="groups.length" :groups="groups" />
    <p v-else role="status">{{ t('No benefit rules available.', 'Aucune condition disponible pour les avantages.') }}</p>
    <p v-if="failed && data" class="subtle" role="status">
      {{ t('Benefit rules could not be refreshed. Showing the last loaded rules.', 'Impossible d’actualiser les conditions des avantages. Les dernières conditions chargées restent affichées.') }}
    </p>
  </article>
</template>
