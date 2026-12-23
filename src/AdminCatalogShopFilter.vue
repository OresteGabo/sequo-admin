<script setup lang="ts">
import { ref, useId } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { catalogShopPath, parseCatalogShopPage, type CatalogShop, type CatalogShopPage } from './adminCatalog'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { t } from './adminLocale'
import { referenceText } from './adminReferences'

const props = defineProps<{
  request: AdminControlRequest
  selected?: CatalogShop
}>()
const emit = defineEmits<{ select: [shop?: CatalogShop] }>()
const titleId = useId()
const dialog = ref<HTMLDialogElement>()
const draft = ref('')
const query = ref('')
const result = ref<CatalogShopPage>()
const loading = ref(false)
const failure = ref<() => string>()
let generation = 0

async function load(page: number) {
  const requestId = ++generation
  const current = () => dialog.value?.open && generation === requestId
  loading.value = true
  failure.value = undefined
  result.value = undefined
  try {
    const response = await props.request<unknown>(catalogShopPath({ query: query.value, status: '', category: '', page }))
    if (current()) result.value = parseCatalogShopPage(response, page)
  } catch (error) {
    if (current()) failure.value = () => displayAdminError(error,
      t('Could not load shops. Try again.', 'Impossible de charger les boutiques. Réessayez.'))
  } finally {
    if (current()) loading.value = false
  }
}

function search() {
  query.value = draft.value.trim()
  void load(0)
}

function open() {
  if (!dialog.value || dialog.value.open) return
  draft.value = ''
  dialog.value.showModal()
  search()
}

function select(shop?: CatalogShop) {
  emit('select', shop)
  dialog.value?.close()
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="catalog-shop-dialog" :aria-labelledby="titleId">
    <div class="catalog-shop-picker">
      <header>
        <h3 :id="titleId">{{ t('Filter by shop', 'Filtrer par boutique') }}</h3>
        <button type="button" class="text-button" :aria-label="t('Close', 'Fermer')" @click="dialog?.close()">
          <AdminIcon name="close" :size="18" />
        </button>
      </header>
      <form class="catalog-shop-search" @submit.prevent="search">
        <label class="search-field">
          <AdminIcon name="search" :size="17" />
          <input v-model="draft" type="search" maxlength="160" autofocus
            :aria-label="t('Shop name or reference', 'Nom ou référence de la boutique')"
            :placeholder="t('Shop name or reference…', 'Nom ou référence de la boutique…')" />
        </label>
        <button type="submit" class="secondary">{{ t('Search', 'Rechercher') }}</button>
      </form>
      <button type="button" class="text-button catalog-shop-choice" :aria-pressed="!selected" @click="select()">
        {{ t('All shops', 'Toutes les boutiques') }}
        <AdminIcon v-if="!selected" name="check" :size="16" />
      </button>
      <p v-if="loading" class="subtle" role="status">{{ t('Loading shops…', 'Chargement des boutiques…') }}</p>
      <p v-else-if="failure" class="error-text" role="alert">{{ failure() }}</p>
      <template v-else-if="result">
        <ul v-if="result.items.length" class="catalog-shop-choices">
          <li v-for="shop in result.items" :key="shop.id">
            <button type="button" class="text-button catalog-shop-choice" :aria-pressed="selected?.id === shop.id" @click="select(shop)">
              <span>
                <strong>{{ shop.name }}</strong>
                <small class="subtle">{{ shop.supportReference || referenceText(shop, 'id', '') }}</small>
              </span>
              <AdminIcon v-if="selected?.id === shop.id" name="check" :size="16" />
            </button>
          </li>
        </ul>
        <p v-else class="subtle" role="status">{{ t('No shops found.', 'Aucune boutique trouvée.') }}</p>
        <nav v-if="result.page > 0 || result.hasNext" class="catalog-shop-pages"
          :aria-label="t('Shop result pages', 'Pages de résultats des boutiques')">
          <button type="button" class="secondary" :disabled="!result.page"
            @click="load(result.page - 1)">{{ t('Previous', 'Précédent') }}</button>
          <span>{{ t('Page', 'Page') }} {{ result.page + 1 }}</span>
          <button type="button" class="secondary" :disabled="!result.hasNext"
            @click="load(result.page + 1)">{{ t('Next', 'Suivant') }}</button>
        </nav>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.catalog-shop-dialog {
  width: min(32rem, calc(100vw - 2rem));
  max-height: calc(100dvh - 2rem);
  margin: auto;
  padding: 1rem;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: .45rem;
}
.catalog-shop-dialog::backdrop { background: rgb(18 31 25 / 52%); }
.catalog-shop-picker { display: grid; gap: .65rem; }
.catalog-shop-picker header, .catalog-shop-search, .catalog-shop-pages {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .45rem;
}
.catalog-shop-picker h3, .catalog-shop-picker p { margin: 0; }
.catalog-shop-search .search-field { flex: 1 1 12rem; }
.catalog-shop-choices {
  max-height: 15rem;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
  border: 1px solid var(--line);
  border-radius: .3rem;
}
.catalog-shop-choices li + li { border-top: 1px solid var(--line); }
.catalog-shop-choice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: .5rem;
  padding: .5rem .65rem;
  text-align: start;
  overflow-wrap: anywhere;
}
.catalog-shop-choice[aria-pressed="true"] { color: var(--green-ink); background: var(--dispatch-attention); }
.catalog-shop-choice svg { flex: none; }
.catalog-shop-choice small { display: block; font-weight: 400; }
.catalog-shop-choice small:empty { display: none; }
.catalog-shop-pages { justify-content: flex-end; }
</style>
