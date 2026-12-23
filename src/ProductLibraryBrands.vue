<script setup lang="ts">
import { ref, watch } from 'vue'
import type { AdminControlRequest } from './adminControls'
import type { AdminDirectoryPage } from './adminDirectory'
import { isTemporaryAdminFailure } from './adminErrors'
import { t } from './adminLocale'
import { libraryBrandWrite, libraryError, libraryPage, packagedBrandsPath, type LibraryBrand } from './adminPackagedItems'

const props = defineProps<{ request: AdminControlRequest; canEdit: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const query = ref('')
const filters = ref({ query: '', page: 0 })
const directory = ref<AdminDirectoryPage<LibraryBrand> | null>(null)
const refreshing = ref(false)
const failure = ref('')
const retry = ref(0)
const editing = ref<LibraryBrand | 'new' | null>(null)
const name = ref('')
const aliases = ref('')
const reason = ref('')
const busy = ref(false)
const pending = ref<{ path: string; method: 'POST' | 'PATCH'; body: unknown } | null>(null)

watch([filters, retry], async (_, __, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  const { query, page } = filters.value
  const params = new URLSearchParams({ page: String(page), limit: '25' })
  if (query) params.set('q', query)
  refreshing.value = true
  failure.value = ''
  try {
    const response = await props.request<unknown>(`${packagedBrandsPath}?${params}`)
    if (current) directory.value = libraryPage<LibraryBrand>(response, page)
  } catch (error) {
    if (current) failure.value = libraryError(error, t('Brands could not be loaded.', 'Impossible de charger les marques.'))
  } finally {
    if (current) refreshing.value = false
  }
}, { immediate: true })

function openBrand(brand: LibraryBrand | 'new') {
  editing.value = brand
  name.value = brand === 'new' ? '' : brand.name
  aliases.value = brand === 'new' ? '' : brand.aliases.join('\n')
  reason.value = ''
  failure.value = ''
}

async function write(operation: NonNullable<typeof pending.value>) {
  pending.value = operation
  busy.value = true
  failure.value = ''
  try {
    await props.request<unknown>(operation.path, true, operation.method, operation.body)
    pending.value = null
    editing.value = null
    retry.value++
    emit('changed')
  } catch (error) {
    failure.value = libraryError(error, t('The brand change could not be confirmed.', 'La modification de la marque n’a pas pu être confirmée.'))
    if (!isTemporaryAdminFailure(error)) pending.value = null
  } finally {
    busy.value = false
  }
}

function saveBrand() {
  const current = editing.value
  if (!props.canEdit || !current || !name.value.trim() || busy.value || pending.value) return
  const created = current === 'new'
  if (!created && !reason.value.trim()) return
  try {
    void write({
      path: created ? packagedBrandsPath : `${packagedBrandsPath}/${encodeURIComponent(current.id)}`,
      method: created ? 'POST' : 'PATCH',
      body: libraryBrandWrite(name.value, aliases.value, crypto.randomUUID(),
        created ? undefined : { reason: reason.value, revision: current.revision }),
    })
  } catch (error) {
    failure.value = libraryError(error, t('Check the brand details.', 'Vérifiez les données de la marque.'))
  }
}
</script>

<template>
  <div class="library-brands">
    <div class="section-caption">
      <h3>{{ t('Curated brands', 'Marques du catalogue') }}</h3>
      <button v-if="canEdit && !editing" type="button" class="primary" @click="openBrand('new')">+ {{ t('Add brand', 'Ajouter une marque') }}</button>
    </div>
    <p v-if="failure" class="error-text" role="alert">{{ failure }} <button v-if="!editing" type="button" class="text-button" @click="retry++">{{ t('Retry', 'Réessayer') }}</button></p>
    <form v-if="editing" class="brand-edit" @submit.prevent="saveBrand">
      <h4>{{ editing === 'new' ? t('New brand', 'Nouvelle marque') : editing.name }}</h4>
      <label>{{ t('Brand name', 'Nom de la marque') }}<input v-model="name" maxlength="120" required :disabled="Boolean(pending)" /></label>
      <label>{{ t('Aliases, one per line', 'Alias, un par ligne') }}<textarea v-model="aliases" maxlength="2000" rows="3" :disabled="Boolean(pending)" /></label>
      <label v-if="editing !== 'new'">{{ t('Reason for change', 'Motif de la modification') }}
        <input v-model="reason" maxlength="500" required :disabled="Boolean(pending)" />
      </label>
      <div class="brand-actions">
        <button type="submit" class="primary" :disabled="busy || Boolean(pending) || !name.trim() || (editing !== 'new' && !reason.trim())">{{ t('Save brand', 'Enregistrer la marque') }}</button>
        <button v-if="pending && !busy" type="button" class="secondary" @click="write(pending)">{{ t('Retry same request', 'Relancer la même demande') }}</button>
        <button type="button" class="text-button" :disabled="busy || Boolean(pending)" @click="editing = null">{{ t('Cancel', 'Annuler') }}</button>
      </div>
    </form>
    <template v-else>
      <form class="brand-actions" @submit.prevent="filters = { query: query.trim(), page: 0 }">
        <input v-model="query" type="search" maxlength="160" :aria-label="t('Brand name or alias', 'Nom de marque ou alias')" :placeholder="t('Brand name or alias', 'Nom de marque ou alias')" />
        <button type="submit" class="secondary">{{ t('Search', 'Rechercher') }}</button>
      </form>
      <p v-if="refreshing" class="subtle" role="status">{{ t('Loading brands…', 'Chargement des marques…') }}</p>
      <p v-else-if="directory && !directory.items.length" class="subtle" role="status">{{ t('No matching brands.', 'Aucune marque correspondante.') }}</p>
      <div v-if="directory?.items.length" class="resource-table-wrap">
        <table class="resource-table">
          <thead><tr><th scope="col">{{ t('Brand', 'Marque') }}</th><th scope="col">{{ t('Aliases', 'Alias') }}</th><th v-if="canEdit" scope="col"><span class="sr-only">{{ t('Edit', 'Modifier') }}</span></th></tr></thead>
          <tbody><tr v-for="brand in directory.items" :key="brand.id"><td><strong>{{ brand.name }}</strong></td><td>{{ brand.aliases.join(', ') }}</td>
            <td v-if="canEdit"><button type="button" class="text-button" @click="openBrand(brand)">{{ t('Edit', 'Modifier') }}</button></td></tr></tbody>
        </table>
      </div>
      <nav v-if="directory && (directory.page || directory.hasNext)" class="brand-actions" :aria-label="t('Brand pages', 'Pages de marques')">
        <button type="button" class="secondary" :disabled="!directory.page || refreshing" @click="filters = { ...filters, page: filters.page - 1 }">{{ t('Previous', 'Précédent') }}</button>
        <span>{{ t('Page', 'Page') }} {{ directory.page + 1 }}</span>
        <button type="button" class="secondary" :disabled="!directory.hasNext || refreshing" @click="filters = { ...filters, page: filters.page + 1 }">{{ t('Next', 'Suivant') }}</button>
      </nav>
    </template>
  </div>
</template>

<style scoped>
.library-brands, .brand-edit { display: grid; gap: .75rem; }
.brand-edit { max-width: 38rem; }
.brand-edit label { display: grid; gap: .3rem; }
.brand-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
.brand-actions input { max-width: min(100%, 22rem); }
</style>
