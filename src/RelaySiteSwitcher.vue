<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { adminLanguage, t } from './adminLocale'
import { relayLockerCountKeys, type RelaySite, type RelayLockerCounts } from './relayAdministration'

const props = defineProps<{
  sites: readonly RelaySite[]
  current: RelaySite
  disabled: boolean
  refreshing: boolean
  refreshFailed: boolean
  siteStatus: (status: string) => string
}>()
const emit = defineEmits<{ select: [siteId: string]; visibility: [open: boolean] }>()
const popupId = useId()
const container = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const search = ref<HTMLInputElement>()
const optionList = ref<HTMLUListElement>()
const open = ref(false)
const query = ref('')
const numberFormat = computed(() => new Intl.NumberFormat(adminLanguage.value))
const countNames = {
  available: ['available', 'libre', 'libres'],
  occupied: ['occupied', 'occupé', 'occupés'],
  broken: ['broken', 'en panne', 'en panne'],
  paused: ['paused', 'en pause', 'en pause'],
} as const satisfies Record<keyof RelayLockerCounts, readonly [string, string, string]>

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase(adminLanguage.value)
}

const orderedSites = computed(() => {
  const sortNames = new Intl.Collator(adminLanguage.value, { sensitivity: 'base', numeric: true })
  return [...props.sites].sort((a, b) => sortNames.compare(a.name, b.name))
})
const filteredSites = computed(() => {
  const words = normalizeSearch(query.value).trim().split(/\s+/).filter(Boolean)
  return orderedSites.value.filter(site => {
    const location = normalizeSearch([site.name, site.city, site.neighborhood, site.landmark].filter(Boolean).join(' '))
    return words.every(word => location.includes(word))
  })
})

function chipText(key: keyof RelayLockerCounts, count: number) {
  const [english, frenchSingle, frenchPlural] = countNames[key]
  return `${numberFormat.value.format(count)} ${t(english, count === 1 ? frenchSingle : frenchPlural)}`
}

function focus() {
  trigger.value?.focus()
}
defineExpose({ focus })

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  emit('visibility', false)
  if (restoreFocus) focus()
}

async function toggle() {
  if (open.value) {
    close()
    return
  }
  if (props.disabled) return
  query.value = ''
  open.value = true
  emit('visibility', true)
  await nextTick()
  search.value?.focus()
}

function select(id: string) {
  if (props.disabled) return
  close(true)
  if (id !== props.current.id) emit('select', id)
}

function closeOnOutsideClick(event: PointerEvent) {
  if (event.target instanceof Node && !container.value?.contains(event.target)) close()
}

function closeOnFocusLeave(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !container.value?.contains(event.relatedTarget)) close()
}

function onKeydown(event: KeyboardEvent) {
  if (!open.value) {
    if (event.key === 'ArrowDown' && event.target === trigger.value) {
      event.preventDefault()
      void toggle()
    }
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close(true)
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const options = [...(optionList.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
  const current = options.findIndex(option => option === document.activeElement)
  if (!options.length || (current < 0 && document.activeElement !== search.value)) return
  event.preventDefault()
  if (event.key === 'ArrowDown') options[Math.min(current + 1, options.length - 1)]?.focus()
  else if (current > 0) options[current - 1]?.focus()
  else if (current === 0) search.value?.focus()
  else options.at(-1)?.focus()
}

watch(open, (visible, _previous, onCleanup) => {
  if (!visible) return
  document.addEventListener('pointerdown', closeOnOutsideClick)
  onCleanup(() => document.removeEventListener('pointerdown', closeOnOutsideClick))
})
watch(() => props.disabled, disabled => { if (disabled) close() })
</script>

<template>
  <div ref="container" class="relay-site-switcher" @focusout="closeOnFocusLeave" @keydown="onKeydown">
    <h2>
      <button ref="trigger" class="relay-site-switcher-trigger" type="button"
        :aria-label="`${t('Switch relay point', 'Changer de point relais')} · ${current.name}`"
        :aria-expanded="open" :aria-controls="open ? popupId : undefined" :disabled="disabled" @click="toggle">
        <span>{{ current.name }}</span><AdminIcon name="expand_more" :size="17" />
      </button>
    </h2>
    <section v-if="open" :id="popupId" class="relay-site-switcher-popup"
      :aria-label="t('Relay points', 'Points relais')">
      <div class="relay-site-switcher-filter">
        <label class="sr-only" for="relay-site-switcher-search">{{ t('Search relay points', 'Rechercher des points relais') }}</label>
        <AdminIcon name="search" :size="16" />
        <input id="relay-site-switcher-search" ref="search" v-model="query" type="search" autocomplete="off"
          :placeholder="t('Search by name or area', 'Rechercher par nom ou quartier')" />
      </div>
      <p v-if="refreshing" class="sr-only" role="status">{{ t('Updating locker counts…', 'Actualisation du nombre de casiers…') }}</p>
      <p v-if="refreshFailed" class="relay-site-switcher-message" role="status">
        {{ t('Locker counts could not be refreshed.', 'Impossible d’actualiser le nombre de casiers.') }}
      </p>
      <ul v-if="filteredSites.length" ref="optionList" class="relay-site-switcher-list">
        <li v-for="site in filteredSites" :key="site.id">
          <button type="button" class="relay-site-switcher-option" :data-site-id="site.id"
            :aria-current="site.id === current.id ? 'true' : undefined" :disabled="disabled" @click="select(site.id)">
            <span class="relay-site-switcher-name">
              <strong>{{ site.name }}</strong>
              <AdminIcon v-if="site.id === current.id" name="check" :size="15" />
            </span>
            <span v-if="site.city || site.neighborhood || site.status !== 'ACTIVE'" class="relay-site-switcher-locality">
              {{ [site.neighborhood, site.city, site.status === 'ACTIVE' ? '' : siteStatus(site.status)].filter(Boolean).join(' · ') }}
            </span>
            <span v-if="site.lockerCounts" class="relay-site-switcher-counts">
              <template v-for="key in relayLockerCountKeys" :key="key">
                <span v-if="key !== 'paused' || site.lockerCounts[key]" class="relay-site-switcher-chip"
                  :data-count="key" :data-empty="site.lockerCounts[key] === 0">{{ chipText(key, site.lockerCounts[key]) }}</span>
              </template>
            </span>
          </button>
        </li>
      </ul>
      <p v-else-if="!refreshing" class="relay-site-switcher-message" role="status">
        {{ t('No relay points found.', 'Aucun point relais trouvé.') }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.relay-site-switcher { position: relative; min-width: 0; }
.relay-site-switcher h2 { margin: 0; font-size: 17px; }
.relay-site-switcher .relay-site-switcher-trigger {
  display: inline-flex;
  justify-content: flex-start;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  min-height: 34px;
  padding: 3px 4px 3px 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-weight: 700;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.relay-site-switcher-trigger svg { flex: 0 0 auto; color: var(--muted); }
.relay-site-switcher-trigger[aria-expanded='true'] svg { transform: rotate(180deg); }
.relay-site-switcher .relay-site-switcher-trigger:is(:hover, [aria-expanded='true']):not(:disabled) { color: var(--dispatch-focus, var(--ink)); }
.relay-site-switcher-popup {
  position: absolute;
  z-index: 25;
  inset-inline-start: 0;
  inset-block-start: calc(100% + 6px);
  width: min(28rem, calc(100vw - 3rem));
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  background: var(--surface);
  box-shadow: 0 10px 24px rgb(25 24 20 / 14%);
}
.relay-site-switcher-filter { position: relative; padding: 10px; border-bottom: 1px solid var(--line); }
.relay-site-switcher-filter svg { position: absolute; inset-inline-start: 21px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.relay-site-switcher-filter input { width: 100%; padding-inline-start: 34px; }
.relay-site-switcher-list {
  max-height: min(25rem, 52vh);
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
}
.relay-site-switcher-list li + li { border-top: 1px solid var(--line); }
.relay-site-switcher .relay-site-switcher-option {
  display: flex;
  width: 100%;
  min-height: 50px;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 8px 10px;
  border: 0;
  border-radius: 4px;
  background: var(--surface);
  color: var(--ink);
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.relay-site-switcher .relay-site-switcher-option:is(:hover, [aria-current='true']) { background: var(--surface-soft); }
.relay-site-switcher :is(.relay-site-switcher-trigger, .relay-site-switcher-option):focus-visible {
  outline: 2px solid var(--dispatch-focus, var(--green-dark));
  outline-offset: -2px;
}
.relay-site-switcher-name { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.relay-site-switcher-name svg { flex: 0 0 auto; color: var(--dispatch-positive, var(--green-dark)); }
.relay-site-switcher-locality, .relay-site-switcher .relay-site-switcher-message { color: var(--muted); font-size: 12px; font-weight: 400; }
.relay-site-switcher .relay-site-switcher-message { padding: 9px 13px; }
.relay-site-switcher-counts { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 2px; }
.relay-site-switcher-chip {
  --chip-tone: var(--muted);
  padding: 2px 6px;
  border: 1px solid color-mix(in srgb, var(--chip-tone) 30%, var(--line));
  border-radius: 4px;
  background: color-mix(in srgb, var(--chip-tone) 9%, var(--surface));
  color: color-mix(in srgb, var(--chip-tone) 75%, var(--ink));
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
}
.relay-site-switcher-chip[data-count='available']:not([data-empty='true']) { --chip-tone: var(--dispatch-positive, #426548); }
.relay-site-switcher-chip[data-count='occupied']:not([data-empty='true']) { --chip-tone: #78602f; }
.relay-site-switcher-chip[data-count='broken']:not([data-empty='true']) { --chip-tone: var(--danger, #a13d33); }
</style>
