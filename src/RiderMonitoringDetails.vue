<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import type { AdminControlRequest } from './adminControls'
import { displayAdminError } from './adminErrors'
import { formatAdminDateTime, t } from './adminLocale'
import { readRiderMonitor, type RiderDeviceRegistration, type RiderMonitor } from './riderRoster'

const props = defineProps<{
  courierId: string
  request: AdminControlRequest
  view: 'zones' | 'device'
  vehicle: string
  active: boolean
}>()
const monitor = ref<RiderMonitor>()
const loading = ref(false)
const failure = ref<(() => string)>()
let requestVersion = 0

const platforms: Record<RiderDeviceRegistration['platform'], string> = {
  ANDROID: 'Android',
  IOS: 'iOS',
  WEB: 'Web',
}

async function refresh() {
  if (!props.active || loading.value) return
  const version = ++requestVersion
  loading.value = true
  try {
    const data = await readRiderMonitor(props.request, props.courierId)
    if (version === requestVersion) {
      monitor.value = data
      failure.value = undefined
    }
  } catch (error) {
    if (version === requestVersion) {
      failure.value = () => displayAdminError(error, t('Could not load rider monitoring data.', 'Impossible de charger les données de suivi du livreur.'))
    }
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

watch([() => props.request, () => props.courierId, () => props.active], () => {
  requestVersion++
  monitor.value = undefined
  failure.value = undefined
  loading.value = false
  void refresh()
}, { immediate: true })

onBeforeUnmount(() => { requestVersion++ })
defineExpose({ refresh })
</script>

<template>
  <div class="rider-monitor" :aria-busy="loading">
    <div v-if="failure" class="monitor-feedback">
      <p class="error-text" role="status">
        {{ monitor ? t('Refresh failed. Showing the last loaded data.', 'Échec de l’actualisation. Les dernières données chargées restent affichées.') : failure() }}
      </p>
      <button type="button" class="secondary" :disabled="loading" @click="refresh">
        <AdminIcon name="refresh" :size="15" />{{ t('Retry', 'Réessayer') }}
      </button>
    </div>
    <p v-else-if="loading && !monitor" class="monitor-feedback" role="status">
      {{ t('Loading rider monitoring data…', 'Chargement des données de suivi…') }}
    </p>

    <template v-if="view === 'zones'">
      <section v-if="monitor">
        <h3>{{ t('Lomé pickup zones', 'Zones de collecte à Lomé') }}</h3>
        <ul v-if="monitor.pickupZones.length" class="zone-list">
          <li v-for="zone in monitor.pickupZones" :key="zone.id">
            <span class="status-pill" :class="{ positive: zone.enabled }">
              <AdminIcon :name="zone.enabled ? 'check' : 'close'" :size="13" />
              {{ zone.name }}
              <span class="sr-only">{{ zone.enabled ? t('Enabled', 'Activée') : t('Disabled', 'Désactivée') }}</span>
            </span>
          </li>
        </ul>
        <p v-else>{{ t('No pickup zones configured.', 'Aucune zone de collecte configurée.') }}</p>
      </section>
      <section>
        <h3>{{ t('Vehicle', 'Véhicule') }}</h3>
        <p class="monitor-vehicle"><AdminIcon name="riders" :size="17" />{{ vehicle }}</p>
      </section>
    </template>

    <template v-else>
      <section v-if="monitor">
        <h3>{{ t('Device registration', 'Enregistrement de l’appareil') }}</h3>
        <dl v-if="monitor.deviceRegistration" class="device-facts">
          <div>
            <dt><AdminIcon name="phone" :size="15" />{{ t('Platform', 'Plateforme') }}</dt>
            <dd>{{ platforms[monitor.deviceRegistration.platform] }}</dd>
          </div>
          <div>
            <dt><AdminIcon name="activity" :size="15" />{{ t('App version', 'Version de l’application') }}</dt>
            <dd>{{ monitor.deviceRegistration.appVersion?.trim() || t('Unavailable', 'Indisponible') }}</dd>
          </div>
          <div>
            <dt><AdminIcon name="clock" :size="15" />{{ t('Last registration', 'Dernier enregistrement') }}</dt>
            <dd>
              <time v-if="monitor.deviceRegistration.lastRegisteredAt" :datetime="monitor.deviceRegistration.lastRegisteredAt">
                {{ formatAdminDateTime(monitor.deviceRegistration.lastRegisteredAt) }}
              </time>
              <template v-else>{{ t('Unavailable', 'Indisponible') }}</template>
            </dd>
          </div>
        </dl>
        <p v-else>{{ t('No active Rider app registration.', 'Aucun enregistrement actif de l’application Livreur.') }}</p>
      </section>
      <section>
        <h3>{{ t('Offline queue & sync', 'File hors ligne et synchronisation') }}</h3>
        <p class="queue-state"><AdminIcon name="info" :size="15" />{{ t('Queue and sync status unavailable.', 'État de la file et de la synchronisation indisponible.') }}</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.rider-monitor { display: grid; gap: 12px; }
.rider-monitor section + section { border-block-start: 1px solid var(--line); padding-block-start: 10px; }
.rider-monitor h3 { margin: 0 0 7px; color: var(--ink); font-size: 13px; }
.rider-monitor p { margin: 0; color: var(--muted); }
.rider-monitor .error-text { color: var(--red); }
.monitor-feedback { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.monitor-feedback button { min-height: 30px; padding: 3px 8px; }
.zone-list { display: flex; flex-wrap: wrap; gap: 5px; list-style: none; margin: 0; padding: 0; }
.monitor-vehicle { display: flex; align-items: center; gap: 6px; }
.device-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; }
.device-facts > div { display: block; min-width: 0; padding: 0; border: 0; }
.device-facts > div:last-child { grid-column: 1 / -1; }
.device-facts dt { display: flex; align-items: center; gap: 5px; color: var(--muted); }
.device-facts dd { margin: 3px 0 0 20px; color: var(--ink); overflow-wrap: anywhere; }
.queue-state {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-soft);
}
</style>
