<script setup lang="ts">
import { computed, inject, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import type { PackFormDraft } from './adminPackagedItems'
import type { ProductLibrarySuggestion, SuggestionSelection } from './adminProductSuggestions'
import { packFieldHelp, packFieldHelpOpener, type PackHelpField, type PackHelpTopic } from './productLibraryFieldHelp'

type Step = 'identity' | 'pack' | 'photos' | 'publishing'
type EvidenceField = {
  key: keyof ProductLibrarySuggestion
  field: PackHelpField
  draft: readonly (keyof PackFormDraft)[]
  evidence: readonly string[]
  reviewIfBlank?: boolean
  review?: readonly [string, string]
}

const props = defineProps<{
  selected: SuggestionSelection
  step: Step
  filled: readonly string[]
  edited: readonly string[]
}>()
const openGuide = inject(packFieldHelpOpener)
const headingId = useId()
const source = computed(() => props.selected.item.suggestion)
const mainHelp: Record<Step, PackHelpTopic> = {
  identity: 'identity', pack: 'pack', photos: 'photos', publishing: 'audit',
}

const identityFields: EvidenceField[] = [
  { key: 'name', field: 'title', draft: ['name'], evidence: ['name', 'nameEn'] },
  { key: 'nameFr', field: 'frenchTitle', draft: ['nameFr'], evidence: ['nameFr'] },
  {
    key: 'brand', field: 'brand', draft: ['brandId', 'unbranded'], evidence: ['brand', 'brandId', 'brandStatus', 'unbranded'], reviewIfBlank: true,
    review: ['Read the brand on the label, then match it or confirm that the pack has no brand.',
      'Lisez la marque sur l’étiquette, puis sélectionnez-la ou confirmez que l’article est sans marque.'],
  },
  { key: 'variant', field: 'variant', draft: ['variant'], evidence: ['variant', 'packagingMaterial'] },
  { key: 'barcode', field: 'barcode', draft: ['barcode'], evidence: ['barcode', 'barcode.level'] },
  { key: 'aliases', field: 'aliases', draft: ['aliases'], evidence: ['aliases'] },
]
const packagingFields: EvidenceField[] = [
  { key: 'category', field: 'category', draft: ['category'], evidence: ['category'], reviewIfBlank: true },
  { key: 'subcategory', field: 'subcategory', draft: ['subcategory'], evidence: ['subcategory'], reviewIfBlank: true },
  {
    key: 'familyId', field: 'family', draft: ['familyId'], evidence: ['familyId'], reviewIfBlank: true,
    review: ['Choose a family in this category. If none fits, use the family creation action if available.',
      'Choisissez une famille de cette catégorie. Si aucune ne convient, utilisez l’action de création de famille si elle est disponible.'],
  },
  { key: 'packType', field: 'packaging', draft: ['packType'], evidence: ['packType'], reviewIfBlank: true },
  { key: 'netQuantity', field: 'netAmount', draft: ['netQuantity'], evidence: ['netQuantity'], reviewIfBlank: true },
  { key: 'netUnit', field: 'netUnit', draft: ['netUnit'], evidence: ['netUnit'], reviewIfBlank: true },
  { key: 'packCount', field: 'packCount', draft: ['packCount'], evidence: ['packCount'], reviewIfBlank: true },
  { key: 'grossWeightGrams', field: 'grossWeight', draft: ['grossWeightGrams'], evidence: ['grossWeightGrams'] },
]
const fields = computed(() => {
  if (props.step === 'identity') return identityFields
  if (props.step === 'pack') return packagingFields
  return props.step === 'publishing' ? [...identityFields, ...packagingFields] : []
})
const marked = computed(() => fields.value.flatMap(entry => {
  if (!entry.draft.some(field => props.filled.includes(field))) return []
  const edited = entry.draft.some(field => props.edited.includes(field))
  const confirmed = entry.evidence.some(field => source.value.evidence.confirmedFields.includes(field))
  return [{ key: entry.key, label: packFieldHelp(entry.field).label, edited, confirmed }]
}))
const reviews = computed(() => fields.value.flatMap(entry => {
  const fieldNames = entry.key === 'variant' ? ['variant'] : entry.evidence
  const edited = entry.draft.some(field => props.edited.includes(field))
  const conflict = fieldNames.some(field => source.value.conflictingFields.includes(field))
  const missing = !edited && fieldNames.some(field => source.value.missingFields.includes(field))
  const sourceValue = source.value[entry.key]
  const hasSourceValue = Array.isArray(sourceValue) ? sourceValue.length > 0 : sourceValue != null && sourceValue !== ''
  const withheld = (entry.reviewIfBlank || hasSourceValue) &&
    !edited && !entry.draft.some(field => props.filled.includes(field))
  if (!conflict && !missing && !withheld) return []
  const help = packFieldHelp(entry.field)
  return [{ key: entry.key, ...help, action: entry.review ? t(...entry.review) : help.tip, conflict }]
}))
const identityConflict = computed(() => source.value.conflictingFields.includes('identity'))
const marketEvidence = computed(() => source.value.evidence.marketStatus === 'EVIDENCED'
  && source.value.evidence.marketSourceCount > 0
  ? t('Availability in Togo documented.', 'Disponibilité au Togo documentée.')
  : t('Availability in Togo to verify.', 'Disponibilité au Togo à vérifier.'))
const sourceCount = computed(() => {
  const count = source.value.evidence.sourceCount
  if (!count) return t('Sources to verify', 'Sources à vérifier')
  return count === 1 ? t('1 documented source', '1 source documentée')
    : t(`${count} documented sources`, `${count} sources documentées`)
})
const materialConflict = computed(() => source.value.conflictingFields.includes('packagingMaterial'))
const checkMaterial = computed(() => materialConflict.value || source.value.missingFields.includes('packagingMaterial'))
const showMaterial = computed(() => (props.step === 'pack' || props.step === 'publishing')
  && (source.value.packagingMaterial || checkMaterial.value))

function help(event: MouseEvent, topic: PackHelpTopic) {
  openGuide?.(topic, event.currentTarget as HTMLButtonElement)
}
</script>

<template>
  <aside class="suggestion-evidence" :aria-labelledby="headingId">
    <div class="suggestion-evidence-heading">
      <AdminIcon name="info" :size="19" />
      <div>
        <h4 :id="headingId">{{ t('Suggestion evidence', 'Justificatifs de la suggestion') }}</h4>
        <p>{{ sourceCount }} · {{ marketEvidence }}</p>
      </div>
      <button v-if="openGuide" class="text-button suggestion-help" type="button" aria-haspopup="dialog"
        @click="help($event, mainHelp[step])">
        {{ t('Field help', 'Aide à la saisie') }}
      </button>
    </div>
    <p v-if="identityConflict && step !== 'photos'" class="suggestion-conflict">
      {{ t('Pack identity is disputed. Compare the name, brand, formulation and selling format with the actual label.',
        'L’identité de l’article est en conflit. Comparez le nom, la marque, la formulation et le format de vente avec l’étiquette réelle.') }}
    </p>
    <ul v-if="marked.length" class="suggestion-field-list" :aria-label="t('Fields from the suggestion', 'Champs issus de la suggestion')">
      <li v-for="entry in marked" :key="entry.key">
        <strong>{{ entry.label }}</strong>
        <span>{{ entry.edited ? t('Edited', 'Modifié') : entry.confirmed ? t('Prefilled', 'Prérempli') : t('Prefilled · verify', 'Prérempli · à vérifier') }}</span>
      </li>
    </ul>
    <div v-if="reviews.length || showMaterial" class="suggestion-review">
      <h5>{{ t('Check before publication', 'À vérifier avant publication') }}</h5>
      <ul class="suggestion-checks">
        <li v-for="entry in reviews" :key="entry.key">
          <button v-if="openGuide" type="button" class="text-button suggestion-field-help" aria-haspopup="dialog"
            @click="help($event, entry.topic)">{{ entry.label }}</button>
          <strong v-else>{{ entry.label }}</strong>
          <span v-if="entry.conflict" class="suggestion-conflict">{{ t('Conflicting evidence', 'Sources contradictoires') }} · </span>
          <span>{{ entry.action }}</span>
        </li>
        <li v-if="showMaterial">
          <strong>{{ t('Packaging material', 'Matière de l’emballage') }}</strong>
          <span v-if="materialConflict" class="suggestion-conflict">{{ t('Conflicting evidence', 'Sources contradictoires') }} · </span>
          <span v-else-if="source.packagingMaterial">{{ source.packagingMaterial }} · </span>
          <span>{{ t('Check the container and specify the material in the variant if it distinguishes this pack.',
            'Vérifiez le contenant et précisez la matière dans la variante si elle distingue cet article.') }}</span>
        </li>
      </ul>
    </div>
    <p v-if="step === 'photos'" class="suggestion-step-note">
      {{ t('After saving the draft, upload a cover showing the exact pack. Check the variant, size and selling unit before approving it.',
        'Après l’enregistrement du brouillon, importez une couverture de l’emballage exact. Vérifiez la variante, le format et l’unité de vente avant de l’approuver.') }}
    </p>
  </aside>
</template>

<style scoped>
.suggestion-evidence {
  display: grid;
  gap: .6rem;
  min-width: 0;
  padding: .8rem 1rem;
  border: 1px solid var(--line);
  border-radius: .45rem;
  background: var(--surface-soft);
  color: var(--ink);
  overflow-wrap: anywhere;
}
.suggestion-evidence-heading {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: .5rem;
}
.suggestion-evidence-heading > svg { margin-top: .1rem; color: var(--green-ink); }
.suggestion-evidence h4, .suggestion-evidence h5, .suggestion-evidence p { margin: 0; }
.suggestion-evidence h4, .suggestion-evidence h5 { font-size: .9rem; }
.suggestion-evidence p, .suggestion-review { font-size: .86rem; line-height: 1.45; }
.suggestion-evidence-heading p { color: var(--muted); }
.suggestion-help { min-height: 2rem; color: var(--green-ink); text-decoration: underline; text-underline-offset: .15em; }
.suggestion-field-list, .suggestion-checks { margin: 0; padding: 0; list-style: none; }
.suggestion-field-list { display: flex; flex-wrap: wrap; gap: .32rem; }
.suggestion-field-list li {
  display: inline-flex;
  flex-wrap: wrap;
  gap: .25rem .4rem;
  align-items: baseline;
  padding: .25rem .5rem;
  border: 1px solid var(--line);
  border-radius: .3rem;
  background: var(--surface);
  font-size: .8rem;
}
.suggestion-field-list span { color: var(--green-ink); }
.suggestion-review { border-top: 1px solid var(--line); padding-top: .55rem; }
.suggestion-checks {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  gap: .4rem .8rem;
  margin-top: .25rem;
}
.suggestion-checks li > strong { display: block; }
.suggestion-field-help {
  display: block;
  padding: 0;
  color: var(--green-ink);
  font-weight: 650;
  text-align: start;
  text-decoration: underline;
  text-underline-offset: .15em;
  white-space: normal;
}
.suggestion-conflict { color: var(--red); font-weight: 650; }
.suggestion-step-note { color: var(--muted); }
@media (max-width: 540px) {
  .suggestion-evidence-heading { grid-template-columns: auto minmax(0, 1fr); }
  .suggestion-help { justify-self: start; grid-column: 2; padding-inline: 0; }
}
@media (pointer: coarse) {
  .suggestion-help, .suggestion-field-help { min-height: 2.75rem; }
}
</style>
