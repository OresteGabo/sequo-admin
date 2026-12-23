<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import type { LibraryCategory } from './adminPackagedItems'
import { categoryGuideMatches, productLibraryCategoryGuide } from './productLibraryCategoryGuide'

const props = defineProps<{ categories: readonly LibraryCategory[] }>()
const titleId = useId()
const dialog = ref<HTMLDialogElement>()
const search = ref<HTMLInputElement>()
const body = ref<HTMLElement>()
const query = ref('')
let opener: HTMLButtonElement | undefined

const categories = computed(() => productLibraryCategoryGuide(props.categories))
const filtered = computed(() => categories.value.filter(category =>
  categoryGuideMatches(query.value, category.key, category.title, category.examples, category.scope, category.overlap)))
const comparison = computed(() => ({
  title: t('Sealed groceries or prepared food?', 'Épicerie emballée ou plat préparé ?'),
  example: t('A sealed bottle of water or bag of dry rice belongs in Grocery. A meal the shop cooks and boxes for takeout belongs in Food.',
    'Une bouteille d’eau scellée ou un sachet de riz sec relève d’Épicerie. Un plat cuisiné par la boutique et emballé à emporter relève d’Alimentation.'),
  rule: t('Choose the category that matches the existing product family. Record a repeatable pack with a fixed size and count in the Product Library.',
    'Choisissez la catégorie de la famille existante. Enregistrez dans la bibliothèque les articles vendus dans un conditionnement précis, avec une contenance et un nombre d’unités fixes.'),
}))
const showComparison = computed(() => categoryGuideMatches(query.value, comparison.value.title, comparison.value.example, comparison.value.rule))

function open(trigger: HTMLButtonElement) {
  if (!dialog.value || dialog.value.open) return
  opener = trigger
  query.value = ''
  dialog.value.showModal()
  body.value?.scrollTo({ top: 0 })
}

function restoreFocus() {
  opener?.focus({ preventScroll: true })
  opener = undefined
}

function clearSearch() {
  query.value = ''
  search.value?.focus({ preventScroll: true })
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="category-guide" :aria-labelledby="titleId" @close="restoreFocus" @keydown.stop>
    <header class="category-guide-header">
      <div class="category-guide-title">
        <h2 :id="titleId">{{ t('Category guide', 'Guide des catégories') }}</h2>
        <button type="button" class="secondary category-guide-close"
          :aria-label="t('Close category guide', 'Fermer le guide des catégories')" @click="dialog?.close()">
          <AdminIcon name="close" :size="18" />
        </button>
      </div>
      <label class="search-field">
        <AdminIcon name="search" :size="17" />
        <input ref="search" v-model="query" type="search" maxlength="160" autofocus
          :aria-label="t('Search categories', 'Rechercher une catégorie')"
          :placeholder="t('Search by category or example…', 'Rechercher une catégorie ou un exemple…')"
          @input="body?.scrollTo({ top: 0 })" />
      </label>
    </header>
    <div ref="body" class="category-guide-body">
      <section v-if="showComparison" class="category-guide-comparison">
        <h3>{{ comparison.title }}</h3>
        <p>{{ comparison.example }}</p>
        <p>{{ comparison.rule }}</p>
      </section>
      <article v-for="category in filtered" :key="category.key" class="category-guide-entry">
        <h3>{{ category.title }}</h3>
        <p>{{ category.scope }}</p>
        <p v-if="category.examples" class="category-guide-examples">
          <strong>{{ t('Examples', 'Exemples') }}</strong> · {{ category.examples }}
        </p>
        <p v-if="category.overlap" class="category-guide-overlap">{{ category.overlap }}</p>
      </article>
      <div v-if="!filtered.length && !showComparison" class="category-guide-empty">
        <p role="status">{{ t('No matching categories.', 'Aucune catégorie correspondante.') }}</p>
        <button type="button" class="secondary" @click="clearSearch">
          {{ t('Clear search', 'Effacer la recherche') }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.category-guide {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(33rem, 100%);
  height: 100dvh;
  max-width: none;
  max-height: none;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  border-inline-start: 1px solid var(--line);
  color: var(--ink);
  background: var(--paper);
}
.category-guide[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); overflow: hidden; }
.category-guide::backdrop { background: rgb(25 24 20 / 50%); }
.category-guide-header {
  display: grid;
  gap: .75rem;
  padding: 1rem 1.15rem;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.category-guide-title { display: flex; align-items: center; justify-content: space-between; gap: .65rem; }
.category-guide-title h2 { margin: 0; font-size: 1.25rem; }
.category-guide-close { flex: none; padding-inline: .5rem; }
.category-guide-header .search-field { max-width: none; }
.category-guide-body {
  display: grid;
  align-content: start;
  gap: .7rem;
  min-height: 0;
  padding: .85rem 1.15rem 1.15rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.category-guide-comparison, .category-guide-entry {
  display: grid;
  gap: .4rem;
  padding: .8rem;
  border: 1px solid var(--line);
  border-radius: .4rem;
  background: var(--surface);
  overflow-wrap: anywhere;
}
.category-guide-comparison { background: var(--dispatch-attention); }
.category-guide-body h3 { margin: 0; font-size: .98rem; }
.category-guide-body p { margin: 0; }
.category-guide-overlap { color: var(--muted); }
.category-guide-empty { display: grid; justify-items: start; gap: .55rem; }
@media (max-width: 550px) {
  .category-guide { border-inline-start: 0; }
  .category-guide-header, .category-guide-body { padding-inline: .75rem; }
}
</style>
