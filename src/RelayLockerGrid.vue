<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatAdminDateTime, t } from './adminLocale'
import { isValidReference, normalizeReference } from './humanReference'
import { revealStackedRecord } from './recordPreview'
import CopyableReference from './CopyableReference.vue'
import {
  canChangeLockerAvailability, lockerAcceptsDeposit, lockerDoorPositions, lockerGridLabels, lockerHasParcel,
  lockerState, maintenanceOptions, maintenanceReasons,
  type RelayGrid, type RelaySlot,
} from './relayAdministration'

const props = defineProps<{
  grids?: RelayGrid[]
  slots: RelaySlot[]
  editable: boolean
  busy: boolean
}>()
const emit = defineEmits<{
  manageGrid: [grid: RelayGrid]
  manageSlot: [slot: RelaySlot, mode: 'report' | 'restore']
  showParcels: []
}>()
const selectedId = ref<string | null>(null)
let lastTile: HTMLButtonElement | null = null
const selected = computed(() => props.slots.find(slot => slot.id === selectedId.value))
const gridsById = computed(() => new Map(props.grids?.map(grid => [grid.id, grid])))
const selectedGrid = computed(() => gridsById.value.get(selected.value?.relayLockerGridId ?? ''))
const statusNames: Record<ReturnType<typeof lockerState>, readonly [string, string]> = {
  AVAILABLE: ['Available', 'Disponible'],
  OCCUPIED: ['Occupied', 'Occupé'],
  BROKEN: ['Broken', 'En panne'],
  MAINTENANCE: ['Out of service', 'Hors service'],
  GRID_INACTIVE: ['Grid paused', 'Ensemble en pause'],
  UNAVAILABLE: ['Unavailable', 'Indisponible'],
}
const lockerGroups = computed(() => {
  const groupedSlots = new Map<string, RelaySlot[]>()
  for (const slot of props.slots) {
    const key = slot.relayLockerGridId ?? ''
    const group = groupedSlots.get(key) ?? []
    group.push(slot)
    groupedSlots.set(key, group)
  }
  const sortByCode = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  for (const slots of groupedSlots.values()) {
    slots.sort((left, right) => sortByCode.compare(left.lockerCode, right.lockerCode))
  }
  const groups = [
    ...(props.grids ?? []).map(grid => ({ key: grid.id, grid, slots: groupedSlots.get(grid.id) ?? [] })),
    ...[...groupedSlots.entries()].filter(([id]) => !gridsById.value.has(id))
      .map(([id, slots]) => ({ key: id, grid: undefined, slots })),
  ]
  return groups.map(group => ({ ...group, positions: lockerDoorPositions(group.slots) }))
})
const selectedState = computed(() => selected.value ? lockerState(selected.value, selectedGrid.value) : null)
const parcelReference = computed(() => {
  const reference = selected.value?.parcelReference
  return reference && isValidReference(reference, 'PARCEL') ? normalizeReference(reference) : null
})
const selectedReason = computed(() => {
  if (!selected.value?.availabilityReason || selected.value.status !== 'MAINTENANCE') return ''
  const reason = maintenanceReasons.find(key => key === selected.value?.availabilityReason)
  return reason ? t(...maintenanceOptions[reason]) : ''
})

function slotStatus(slot: RelaySlot, grid?: RelayGrid) {
  return t(...statusNames[lockerState(slot, grid)])
}
function selectLocker(id: string, event: MouseEvent) {
  selectedId.value = selectedId.value === id ? null : id
  lastTile = event.currentTarget as HTMLButtonElement
  if (selectedId.value) revealStackedRecord(event)
}
function closeDetails() {
  selectedId.value = null
  lastTile?.focus()
}
</script>

<template>
  <div class="locker-workspace record-split-view" :class="{ 'has-selection': selected }">
    <div class="locker-groups">
      <section v-for="group in lockerGroups" :key="group.key" class="locker-group">
        <header class="locker-group-heading">
          <div>
            <h3>{{ group.grid ? t(...lockerGridLabels(group.grid)) : t('Storage lockers', 'Casiers de stockage') }}</h3>
            <p>
              <span><strong>{{ group.slots.filter(slot => lockerAcceptsDeposit(slot, group.grid)).length }}</strong> {{ t('available', 'disponibles') }}</span>
              <span><strong>{{ group.slots.filter(lockerHasParcel).length }}</strong> {{ t('with parcels', 'avec colis') }}</span>
              <span><strong>{{ group.slots.filter(slot => slot.status === 'MAINTENANCE').length }}</strong> {{ t('out of service', 'hors service') }}</span>
            </p>
          </div>
          <button v-if="group.grid && editable" class="secondary" type="button" :disabled="busy"
            @click="emit('manageGrid', group.grid)">
            {{ group.grid.active ? t('Pause grid', 'Mettre en pause') : t('Resume grid', 'Réactiver l’ensemble') }}
          </button>
        </header>
        <p v-if="group.grid && !group.grid.active" class="locker-grid-note">
          {{ t('New deposits are paused. Parcels already stored can still be collected through the usual checks.', 'Les nouveaux dépôts sont suspendus. Les colis déjà stockés peuvent être retirés après les vérifications habituelles.') }}
        </p>
        <p v-if="!group.slots.length">{{ t('This grid has no lockers yet.', 'Cet ensemble ne contient encore aucun casier.') }}</p>
        <ul v-else class="locker-doors" :class="{ 'has-positions': group.positions }">
          <li v-for="slot in group.slots" :key="slot.id" :style="group.positions?.get(slot.id)">
            <button type="button" class="locker-door" :data-state="lockerState(slot, group.grid)"
              :aria-pressed="selectedId === slot.id" aria-controls="relay-locker-details"
              @click="selectLocker(slot.id, $event)">
              <strong>{{ slot.lockerCode }}</strong>
              <span>{{ slotStatus(slot, group.grid) }}</span>
              <small v-if="slot.status === 'MAINTENANCE' && lockerHasParcel(slot)">{{ t('Parcel stored', 'Colis présent') }}</small>
            </button>
          </li>
        </ul>
      </section>
    </div>
    <aside v-show="selected" id="relay-locker-details" class="locker-inspector record-preview" tabindex="-1" aria-labelledby="relay-locker-heading">
      <template v-if="selected && selectedState">
        <header class="locker-group-heading">
          <h3 id="relay-locker-heading">
            {{ t('Locker', 'Casier') }}
            <CopyableReference :reference="selected.lockerCode" :label="t('Copy locker code', 'Copier le code du casier')" plain />
          </h3>
          <button type="button" class="text-button locker-dismiss" :aria-label="t('Close locker details', 'Fermer les détails du casier')" @click="closeDetails">×</button>
        </header>
        <dl>
          <div><dt>{{ t('Status', 'Statut') }}</dt><dd>{{ t(...statusNames[selectedState]) }}</dd></div>
          <div v-if="selected.status === 'MAINTENANCE' && lockerHasParcel(selected)"><dt>{{ t('Contents', 'Contenu') }}</dt><dd>{{ t('Parcel stored', 'Colis présent') }}</dd></div>
          <div v-if="parcelReference">
            <dt>{{ t('Parcel reference', 'Référence du colis') }}</dt>
            <dd><CopyableReference :reference="parcelReference" :label="t('Copy parcel reference', 'Copier la référence du colis')" /></dd>
          </div>
          <div v-if="selectedReason"><dt>{{ t('Issue', 'Problème') }}</dt><dd>{{ selectedReason }}</dd></div>
          <div v-if="selected.expectedAvailableAt && selected.status === 'MAINTENANCE'"><dt>{{ t('Expected to reopen', 'Réouverture prévue') }}</dt><dd>{{ formatAdminDateTime(selected.expectedAvailableAt) }}</dd></div>
          <div><dt>{{ t('Last updated', 'Dernière mise à jour') }}</dt><dd>{{ formatAdminDateTime(selected.updatedAt) }}</dd></div>
        </dl>
        <p v-if="selected.status === 'OCCUPIED' && !selected.hasRecordedCustody && grids">
          {{ t('The locker is recorded as occupied. Check the parcel records before changing its availability.', 'Le casier est enregistré comme occupé. Vérifiez le registre des colis avant de modifier sa disponibilité.') }}
        </p>
        <p v-else-if="selected.status === 'MAINTENANCE' && lockerHasParcel(selected)">
          {{ t('Complete the recorded pickup before putting this locker back into service.', 'Terminez le retrait enregistré avant de remettre ce casier en service.') }}
        </p>
        <p v-else-if="selectedGrid && !selectedGrid.active">
          {{ t('This grid is paused for new deposits.', 'Les nouveaux dépôts sont suspendus dans cet ensemble.') }}
        </p>
        <div class="locker-actions">
          <button v-if="editable && selected.status === 'MAINTENANCE' && !lockerHasParcel(selected)" type="button"
            :disabled="busy" @click="emit('manageSlot', selected, 'restore')">{{ t('Restore locker', 'Remettre le casier en service') }}</button>
          <button v-if="editable && canChangeLockerAvailability(selected)" type="button" class="secondary"
            :disabled="busy" @click="emit('manageSlot', selected, 'report')">
            {{ selected.status === 'MAINTENANCE' ? t('Update issue', 'Modifier le problème signalé') : t('Report an issue', 'Signaler un problème') }}
          </button>
          <button v-if="lockerHasParcel(selected)" type="button" class="text-button"
            :disabled="busy" @click="emit('showParcels')">{{ t('View parcels at this site', 'Voir les colis de ce point relais') }}</button>
        </div>
      </template>
    </aside>
  </div>
</template>

<style scoped>
.locker-workspace { display: grid; align-items: start; gap: 18px; padding: 0 18px 18px; }
.locker-groups { display: grid; gap: 14px; min-width: 0; }
.locker-group, .locker-inspector {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-soft);
}
.locker-group-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; }
.locker-group-heading h3 { margin: 0; font-size: 15px; }
.locker-group-heading p { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.locker-group p, .locker-inspector p { margin: 7px 0 0; font-size: 13px; color: var(--muted); line-height: 1.45; }
.locker-group .locker-grid-note {
  border-inline-start: 3px solid var(--line-strong, var(--line));
  padding: 7px 10px;
  margin-top: 12px;
  background: var(--surface);
}
.locker-doors {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 9px;
  margin: 14px 0 0;
  padding: 0;
  max-width: 44rem;
  list-style: none;
}
.locker-doors li { min-width: 0; }
.locker-doors.has-positions { grid-auto-rows: minmax(74px, auto); }
.locker-doors .locker-door {
  --door-tone: var(--muted);
  position: relative;
  display: flex;
  align-items: flex-start;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  width: 100%;
  min-height: 74px;
  padding: 9px 16px 9px 8px;
  border: 1px solid color-mix(in srgb, var(--door-tone) 48%, var(--line));
  border-radius: 5px;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--surface) 92%, transparent), 2px -2px 0 var(--line);
  background: color-mix(in srgb, var(--door-tone) 10%, var(--surface));
  color: var(--ink);
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.locker-door::after {
  position: absolute;
  inset-inline-end: 6px;
  top: calc(50% - 8px);
  width: 3px;
  height: 16px;
  border-radius: 3px;
  background: var(--door-tone);
  content: '';
}
.locker-doors .locker-door[data-state='AVAILABLE'] { --door-tone: var(--dispatch-positive, #426548); }
.locker-doors .locker-door[data-state='OCCUPIED'] { --door-tone: #78602f; }
.locker-doors .locker-door[data-state='BROKEN'] { --door-tone: #a13d33; }
.locker-doors .locker-door[data-state='MAINTENANCE'] { --door-tone: #806344; }
.locker-doors .locker-door[aria-pressed='true'] {
  border-color: var(--green-dark);
  outline: 2px solid var(--green-dark);
  outline-offset: 1px;
  background: color-mix(in srgb, var(--door-tone) 20%, var(--surface));
}
.locker-door strong { font-size: 15px; }
.locker-door span, .locker-door small { font-size: 11px; color: var(--ink); }
.locker-door small { font-weight: 400; }
.locker-inspector { background: var(--surface); }
.locker-inspector dl { display: grid; gap: 8px; margin: 12px 0; }
.locker-inspector dt { color: var(--muted); font-size: 12px; }
.locker-inspector dd { margin: 2px 0 0; overflow-wrap: anywhere; font-weight: 600; }
.locker-inspector .locker-dismiss { min-width: 32px; font-size: 20px; }
.locker-actions { display: grid; justify-items: start; gap: 8px; margin-top: 12px; }
@media (min-width: 1120px) {
  .locker-workspace.has-selection { grid-template-columns: minmax(0, 1fr) minmax(210px, 250px); }
}
@media (min-width: 1120px) and (min-height: 480px) {
  .locker-inspector {
    position: sticky;
    max-height: var(--workspace-preview-height);
    overflow-y: auto;
  }
}
@media (max-width: 640px) {
  .locker-doors:not(.has-positions) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .locker-doors.has-positions { grid-template-columns: repeat(5, minmax(48px, 1fr)); overflow-x: auto; padding: 3px; margin-inline: -3px; }
}
</style>
