<script setup lang="ts">
import { displayAdminError } from './adminErrors'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t } from './adminLocale'
import { businessPolicyGroup, type BusinessParameters } from './adminReads'
import type { AdminControlRequest } from './adminControls'
import BusinessPolicyRows from './BusinessPolicyRows.vue'

const props = defineProps<{ request: AdminControlRequest; planId?: string; refreshKey?: number }>()
const data = ref<BusinessParameters>()
const loading = ref(false)
const failed = ref('')
let generation = 0
const subscription = computed(() => data.value?.parameters?.find(parameter => parameter.key === 'subscriber-discounts'))
const rules = computed(() => subscription.value?.effectiveValues['Customer eligibility'])
const planRule = computed(() => props.planId ? subscription.value?.effectiveValues[`Plan ${props.planId}`] : undefined)
const groups = computed(() => (data.value?.parameters ?? [])
  .filter(parameter => parameter.key === 'subscriber-discounts' || parameter.key === 'referral-credits')
  .map(businessPolicyGroup))

async function load() {
  const current = ++generation
  failed.value = ''
  loading.value = true
  try {
    const response = await props.request<BusinessParameters>('/api/admin/web/business-parameters')
    if (current === generation) data.value = response
  } catch (failure) {
    if (current === generation) {
      data.value = undefined
      failed.value = displayAdminError(failure, t('The server policy is unavailable. Refresh to try again.', 'La politique du serveur est indisponible. Actualisez pour réessayer.'))
    }
  } finally {
    if (current === generation) loading.value = false
  }
}
watch(() => props.refreshKey, () => { void load() }, { immediate: true })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <article class="panel">
    <h3>{{ planId ? t('Recorded plan eligibility', 'Conditions d’éligibilité du plan') : t('Current benefits policy', 'Politique actuelle des avantages') }}</h3>
    <p v-if="loading && !data" role="status">{{ t('Loading the server policy…', 'Chargement de la politique du serveur…') }}</p>
    <p v-else-if="failed" class="error-text" role="alert">{{ failed }}</p>
    <template v-else-if="planId">
      <p v-if="planRule">{{ planRule }}</p>
      <p v-if="rules">{{ rules }}</p>
      <p v-if="!planRule && !rules" role="status">{{ t('The server has no recorded eligibility details for this plan.', 'Le serveur ne fournit aucune condition d’éligibilité enregistrée pour ce plan.') }}</p>
    </template>
    <BusinessPolicyRows v-else-if="groups.length" :groups="groups" />
    <p v-else role="status">{{ t('No benefits policy was returned by the server.', 'Le serveur n’a renvoyé aucune politique des avantages.') }}</p>
  </article>
</template>
