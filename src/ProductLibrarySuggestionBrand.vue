<script setup lang="ts">
import { computed, inject, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { adminLanguage, t } from './adminLocale'
import type { SuggestionBrand, SuggestionBrandCandidate } from './adminProductSuggestions'
import { packFieldHelpOpener } from './productLibraryFieldHelp'

const props = defineProps<{
  brand?: SuggestionBrand | null
  unbranded: boolean
  sourceCount: number
  marketSourceCount: number
  candidates: readonly SuggestionBrandCandidate[]
  confirmed?: boolean
  creating?: boolean
  hasMore?: boolean
  queryName?: string
  sourceUnbranded?: boolean
  busy: boolean
  failed: boolean
  duplicate: boolean
  disabled: boolean
}>()
const emit = defineEmits<{
  select: [candidate: SuggestionBrandCandidate]
  create: []
  retry: []
}>()
const headingId = useId()
const guide = inject(packFieldHelpOpener)
const numbers = computed(() => new Intl.NumberFormat(adminLanguage.value))
const exactCount = computed(() => props.candidates.filter(candidate => candidate.reason !== 'SIMILAR').length)
const canOfferCreation = computed(() => !props.busy && !props.failed && !props.duplicate && !props.creating && !exactCount.value)
const showQuery = computed(() => props.queryName && props.queryName !== props.brand?.name)
const sourceSummary = computed(() => {
  const { sourceCount, marketSourceCount } = props
  const sources = numbers.value.format(sourceCount)
  const local = numbers.value.format(marketSourceCount)
  const general = sourceCount === 0 ? t('Sources to verify', 'Sources à vérifier')
    : sourceCount === 1 ? t('1 research source', '1 source de recherche')
      : t(`${sources} research sources`, `${sources} sources de recherche`)
  const market = marketSourceCount === 0 ? t('Availability in Togo to verify', 'Disponibilité au Togo à vérifier')
    : t(`${local} for availability in Togo`, `${local} sur la disponibilité au Togo`)
  return `${general} · ${market}`
})

function reasonText(reason: SuggestionBrandCandidate['reason']) {
  if (reason === 'CANONICAL') return t('Name match', 'Correspondance de nom')
  if (reason === 'ALIAS') return t('Alias match', 'Correspondance par alias')
  return t('Similar spelling', 'Orthographe proche')
}
</script>

<template>
  <section class="suggestion-brand" :aria-labelledby="headingId">
    <header class="suggestion-brand-header">
      <AdminIcon name="info" :size="17" />
      <h5 :id="headingId">{{ t('Review the suggested brand', 'Vérifier la marque suggérée') }}</h5>
      <button v-if="guide" type="button" class="text-button suggestion-brand-help" aria-haspopup="dialog"
        @click="guide('identity', $event.currentTarget as HTMLButtonElement)">
        {{ t('Brand help', 'Aide sur les marques') }}
      </button>
    </header>
    <template v-if="unbranded">
      <p><strong>{{ t('Unbranded item', 'Article sans marque') }}</strong></p>
      <p>{{ sourceUnbranded ? t('The suggestion identifies this item as unbranded. Check the package before publishing.',
        'La suggestion indique que cet article est sans marque. Vérifiez l’emballage avant publication.')
        : t('You marked this item as unbranded. Check the package before publishing.',
          'Vous avez indiqué que cet article est sans marque. Vérifiez l’emballage avant publication.') }}</p>
    </template>
    <template v-else>
      <div v-if="brand" class="suggestion-brand-source">
        <p>{{ confirmed ? t('Documented brand spelling', 'Orthographe documentée de la marque')
          : t('Spelling to verify', 'Orthographe à vérifier') }} · <strong>{{ brand.name }}</strong></p>
        <p v-if="brand.aliases.length">{{ t('Observed spellings', 'Orthographes relevées') }} · {{ brand.aliases.join(' · ') }}</p>
        <p>{{ sourceSummary }}</p>
      </div>
      <template v-else>
        <p><strong>{{ t('Brand to verify', 'Marque à vérifier') }}</strong></p>
        <p>{{ t('Check the package before choosing a brand or marking the item unbranded.',
          'Vérifiez l’emballage avant de choisir une marque ou d’indiquer que l’article est sans marque.') }}</p>
      </template>
      <p v-if="showQuery">{{ t('Brand directory search', 'Recherche dans le registre des marques') }} · <strong>{{ queryName }}</strong></p>
      <p v-if="duplicate" class="suggestion-brand-note" role="status">
        {{ t('A brand already uses this name or an alias. Compare the matches with the package before selecting one.',
          'Une marque utilise déjà ce nom ou l’un de ces alias. Comparez les résultats à l’emballage avant de sélectionner une marque.') }}
      </p>
      <p v-if="busy" role="status">{{ t('Checking existing brands…', 'Vérification des marques existantes…') }}</p>
      <div v-else-if="failed" class="suggestion-brand-retry">
        <p role="alert" class="error-text">{{ t('Could not check the brand directory.', 'Impossible de vérifier le registre des marques.') }}</p>
        <button type="button" class="secondary" :disabled="disabled" @click="emit('retry')">
          {{ t('Check again', 'Vérifier à nouveau') }}
        </button>
      </div>
      <template v-else>
        <ul v-if="candidates.length" class="suggestion-brand-list"
          :aria-label="t('Existing brand matches', 'Marques existantes à comparer')">
          <li v-for="candidate in candidates" :key="candidate.id" class="suggestion-brand-candidate">
            <div>
              <p><strong>{{ candidate.name }}</strong> · {{ reasonText(candidate.reason) }}</p>
              <p v-if="candidate.aliases.length">{{ t('Registered aliases', 'Alias enregistrés') }} · {{ candidate.aliases.join(' · ') }}</p>
            </div>
            <button type="button" class="secondary" :disabled="disabled"
              :aria-label="t(`Use existing brand ${candidate.name}`, `Utiliser cette marque · ${candidate.name}`)"
              @click="emit('select', candidate)">
              {{ t('Use existing brand', 'Utiliser cette marque') }}
            </button>
          </li>
        </ul>
        <div v-else-if="duplicate" class="suggestion-brand-retry">
          <p>{{ t('Refresh the directory to look for the recently registered brand.',
            'Actualisez le registre pour retrouver la marque récemment enregistrée.') }}</p>
          <button type="button" class="secondary" :disabled="disabled" @click="emit('retry')">
            {{ t('Check again', 'Vérifier à nouveau') }}
          </button>
        </div>
        <p v-else-if="brand || queryName">{{ t('No matching brand found.', 'Aucune marque correspondante trouvée.') }}</p>
        <p v-if="hasMore">{{ t('More results exist. Use the Brand field to browse the directory.',
          'D’autres résultats existent. Utilisez le champ Marque pour consulter le registre.') }}</p>
        <p v-if="exactCount > 1">{{ t('Several records match the name or aliases. Compare the label and registered aliases before selecting one.',
          'Plusieurs marques correspondent au nom ou aux alias. Comparez l’étiquette et les alias enregistrés avant de choisir.') }}</p>
        <p v-else-if="exactCount === 1">{{ t('Compare the existing brand with the package before selecting it.',
          'Comparez la marque existante à celle de l’emballage avant de la sélectionner.') }}</p>
        <p v-else-if="candidates.length">{{ t('Compare these spellings with the package. Create a brand if the name identifies a different brand.',
          'Comparez ces orthographes à l’emballage. Créez une marque si le nom désigne une autre marque.') }}</p>
        <div v-if="canOfferCreation" class="suggestion-brand-action">
          <button type="button" class="secondary" :disabled="disabled" @click="emit('create')">
            {{ t('Create a brand', 'Créer une marque') }}
          </button>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.suggestion-brand {
  display: grid;
  justify-items: start;
  gap: .55rem;
  width: 100%;
  min-width: 0;
  padding: .7rem .8rem;
  border: 1px solid var(--line);
  border-radius: .45rem;
  background: var(--surface-soft);
  overflow-wrap: anywhere;
}
.suggestion-brand-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: .35rem .5rem;
  width: 100%;
}
.suggestion-brand-header svg { color: var(--green-ink); }
.suggestion-brand-header h5 { margin: 0; font-size: .88rem; }
.suggestion-brand-help { margin-inline-start: auto; padding: 0; }
.suggestion-brand p { margin: 0; color: var(--muted); font-size: .82rem; line-height: 1.45; }
.suggestion-brand p strong { color: var(--ink); }
.suggestion-brand .error-text { color: var(--red); }
.suggestion-brand-source { display: grid; gap: .22rem; }
.suggestion-brand .suggestion-brand-note { color: var(--ink); }
.suggestion-brand-list { display: grid; gap: .4rem; width: 100%; margin: 0; padding: 0; list-style: none; }
.suggestion-brand-candidate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .45rem;
  padding: .5rem .65rem;
  border: 1px solid var(--line);
  border-radius: .35rem;
  background: var(--surface);
}
.suggestion-brand-candidate > div { flex: 1 1 12rem; min-width: 0; }
.suggestion-brand-candidate button, .suggestion-brand-retry button, .suggestion-brand-action button { max-width: 100%; }
.suggestion-brand-retry { display: grid; justify-items: start; gap: .45rem; }
@media (pointer: coarse) {
  .suggestion-brand button { min-height: 44px; }
}
</style>
