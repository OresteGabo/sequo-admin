<script setup lang="ts">
import { referenceText, referenceDisplayTree } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import type { AdminControlField } from './adminControls'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { canManagePersonnel, isOwner } from './adminPermissions'
import { relayAcknowledged, relayConfirmed, relayIntent, validRelayIntent, parseRelaySites, parseRelaySetup, parseRelayMission, type RelayAction, type RelayIntent, type RelayMutation, type RelaySetup, type RelaySite, type RelaySlot } from './relayAdministration'
type Request = <T>(path: string, retryAfterRefresh?: boolean, method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown) => Promise<T>
type Mission = { id: string; orderId: string; relayPointId: string | null; status: string; destinationType: string; pickupAt: string | null; updatedAt: string; courierId: string | null }
const missionField: AdminControlField = { name: 'missionId', label: 'Delivery mission', type: 'string', location: 'path', required: true, maxLength: 128 }
const props = defineProps<{ request: Request; actorId: string; roles: readonly string[]; managedOnboarding?: boolean }>()
const canManageSite = computed(() => canManagePersonnel(props.roles))
const emit = defineEmits<{ changed: []; openControl: [id: string, values: Record<string, unknown>] }>()
const storageKey = `sequo_relay_admin_pending:${props.actorId}`
const rows = ref<RelaySite[]>([]), selected = ref<RelaySetup | null>(null), siteId = ref(''), error = ref(''), notice = ref(''), busy = ref(false), stale = ref(true)
const name = ref(''), latitude = ref(''), longitude = ref(''), city = ref(''), neighborhood = ref(''), landmark = ref('')
const reason = ref(''), slotReason = ref(''), receiptReason = ref(''), slotCode = ref('')
const missionId = ref(''), mission = ref<Mission | null>(null), depositSlotId = ref(''), physicalReceipt = ref(false)
const pending = ref<RelayIntent | null>(restore())
const tabs = [
  { id: 'parcels', label: 'Parcels' },
  { id: 'site', label: 'Site & operator' },
  { id: 'slots', label: 'Slots' },
  { id: 'receive', label: 'Receive parcel' },
  { id: 'activity', label: 'Activity' },
] as const
type RelayTab = (typeof tabs)[number]['id']
const tab = ref<RelayTab>('slots')
const operationsTab = ref<RelayTab | null>(null)
const siteEditorOpen = ref(false)
const slotDialog = ref<HTMLDialogElement | null>(null)
const managingSlotId = ref<string | null>(null)
const managingSlot = computed(() => selected.value?.slots.find(slot => slot.id === managingSlotId.value))
const availableSlots = computed(() => selected.value?.slots.filter(slot => slot.status === 'AVAILABLE') ?? [])
const depositSlot = computed(() => availableSlots.value.find(slot => slot.id === depositSlotId.value))
const missionEligible = computed(() => mission.value?.status === 'PICKED_UP_FROM_SELLER' &&
  mission.value.destinationType === 'RELAY_POINT' && mission.value.relayPointId === siteId.value)
const canWriteSelected = computed(() => Boolean(selected.value && !busy.value && !stale.value && !pending.value))
const canReviewDeposit = computed(() => canWriteSelected.value && missionEligible.value && depositSlot.value &&
  physicalReceipt.value && Boolean(receiptReason.value.trim()))
const operator = computed(() => {
  const site = selected.value?.site as (RelaySite & { operatorDisplayName?: string | null }) | undefined
  return site?.operatorUserId ? site.operatorDisplayName || referenceText(site, 'operatorUserId') : 'Unassigned'
})
const location = computed(() => [selected.value?.site.neighborhood, selected.value?.site.city].filter(Boolean).join(', ') || '—')
const slotStatus = { AVAILABLE: 'Available', OCCUPIED: 'Occupied', MAINTENANCE: 'Maintenance' } as const
const activityLabels: Record<RelayAction, string> = {
  CREATE_SITE: 'Relay point created', UPDATE_SITE: 'Site details updated', CREATE_SLOT: 'Storage slot added',
  SET_SLOT_AVAILABILITY: 'Slot availability changed', SEQUO_DEPOSIT: 'Parcel received',
}
const operationTabs: Record<string, RelayTab> = {
  'relay-sites': 'site', 'relay-site-management': 'site', 'relay-site-detail': 'site', 'owner-hubs': 'site',
  'relay-logical-slots': 'slots', 'relay-parcels': 'parcels', 'relay-parcel-detail': 'parcels',
  'relay-overdue': 'parcels', 'relay-fees': 'activity', 'relay-pickup-proof': 'parcels',
}
function selectTab(next: RelayTab) { tab.value = next }
function keyTab(event: KeyboardEvent, index: number) {
  const keys = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
    Home: 0, End: tabs.length - 1 } as const
  if (!(event.key in keys)) return
  event.preventDefault()
  const next = tabs[keys[event.key as keyof typeof keys]]!
  selectTab(next.id)
  document.getElementById(`relay-tab-${next.id}`)?.focus()
}
function showOperations(controlId = 'relay-site-management') {
  const next = operationTabs[controlId] ?? 'site'
  tab.value = next
  operationsTab.value = next
}
function openControl(id: string) {
  showOperations(id)
  emit('openControl', id, selected.value ? { relayPointId: selected.value.site.id } : {})
}
function toggleOperations() { operationsTab.value = operationsTab.value === tab.value ? null : tab.value }
function clearReceipt() {
  mission.value = null
  physicalReceipt.value = false
  depositSlotId.value = ''
}
watch(missionId, clearReceipt)
let disposed = false
onUnmounted(() => { disposed = true })
const stamp = (value: string) => new Date(value).toLocaleString()
function restore(): RelayIntent | null {
  try { const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'); return validRelayIntent(value, props.actorId) ? value : null } catch { return null }
}
function save(intent: RelayIntent | null) { pending.value = intent; if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent)); else sessionStorage.removeItem(storageKey) }
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await action() } catch (failure) { if (!disposed) { stale.value = true; error.value = `${failure instanceof Error ? failure.message : 'Action was not confirmed.'} ${pending.value ? 'The frozen action is retained; retry it unchanged or refresh its server history.' : 'Refresh before another action.'}` } }
  finally { if (!disposed) busy.value = false }
}
async function load(id = siteId.value, selectInitial = false) {
  stale.value = true; selected.value = null; rows.value = []
  const [sites, detail] = await Promise.all([props.request<RelaySite[]>('/api/admin/web/relay-sites'), id ? props.request<RelaySetup>(`/api/admin/web/relay-sites/${encodeURIComponent(id)}/setup`) : Promise.resolve(null)])
  if (disposed) return
  const checkedSites = parseRelaySites(sites)
  const initialSite = !id && selectInitial ? checkedSites.find(site => site.status === 'ACTIVE') ?? checkedSites[0] : null
  const checkedDetail = id ? parseRelaySetup(detail, id) : initialSite
    ? parseRelaySetup(await props.request<RelaySetup>(`/api/admin/web/relay-sites/${encodeURIComponent(initialSite.id)}/setup`), initialSite.id)
    : null
  if (disposed) return
  rows.value = checkedSites; selected.value = checkedDetail; stale.value = false; siteId.value = checkedDetail?.site.id ?? ''
  const current = checkedDetail
  if (current) {
    name.value = current.site.name; latitude.value = String(current.site.latitude ?? ''); longitude.value = String(current.site.longitude ?? '')
    city.value = current.site.city ?? ''; neighborhood.value = current.site.neighborhood ?? ''; landmark.value = current.site.landmark ?? ''
  }
  if (pending.value?.operationId && current && relayConfirmed(current, pending.value)) { save(null); notice.value = 'Action confirmed by server history.'; emit('changed') }
}
function newSite() {
  if (pending.value || busy.value) return
  selected.value = null; siteId.value = ''; name.value = ''; latitude.value = ''; longitude.value = ''; city.value = ''; neighborhood.value = ''; landmark.value = ''; reason.value = ''
  clearReceipt(); selectTab('site'); siteEditorOpen.value = true
}
function clearDrafts() {
  reason.value = ''; slotReason.value = ''; receiptReason.value = ''; slotCode.value = ''
  missionId.value = ''; clearReceipt(); siteEditorOpen.value = false
}
function chooseSite() { clearDrafts(); void run(() => load()) }
async function write(action: RelayAction, body?: Record<string, unknown>, slotId?: string) {
  if (['CREATE_SITE', 'UPDATE_SITE'].includes(action) && !canManageSite.value) throw Error('Staff manager or owner access is required to manage relay sites.')
  if (!pending.value) {
    if (stale.value || !body) return
    const preview = action === 'SEQUO_DEPOSIT' ? `Confirm actual SEQUO physical receipt for mission ${referenceText(mission.value)}, order ${referenceText(mission.value, "orderId")}, slot ${selected.value?.slots.find(item => item.id === depositSlotId.value)?.lockerCode ?? "Selected slot"}?\nRecorded rider pickup must already exist; this does not create a pickup or change assignment.` :
      action === 'CREATE_SITE' ? `Create relay ${name.value} at ${latitude.value}, ${longitude.value}?\nIt remains unavailable for checkout until an operator and free logical slot are configured.` :
        `${action.replaceAll('_', ' ')} · ${selected.value?.site.name} (${referenceText(selected.value?.site)})${slotId ? ` · slot ${selected.value?.slots.find(item => item.id === slotId)?.lockerCode ?? "Selected slot"}` : ''}\nThis records logical storage only; it sends no physical hardware command.`
    const draft = relayIntent(action, props.actorId, action === 'CREATE_SITE' ? null : siteId.value, body, slotId)
    if (!window.confirm(`${preview}\nReason: ${body.reason}`)) return
    save(draft)
  }
  const intent = pending.value!
  const response = await props.request<RelayMutation>(intent.path, true, intent.method, intent.body)
  if (disposed) return
  if (!relayAcknowledged(response, intent)) throw Error('The server response did not confirm the saved actor, target and action.')
  save({ ...intent, siteId: response.operation.relayPointId, operationId: response.operation.id })
  await load(response.operation.relayPointId)
  if (pending.value) throw Error('The write was acknowledged but matching server history is unavailable.')
  if (intent.action === 'CREATE_SITE' || intent.action === 'UPDATE_SITE') { reason.value = ''; siteEditorOpen.value = false }
  if (intent.action === 'CREATE_SLOT' || intent.action === 'SET_SLOT_AVAILABILITY') { slotReason.value = ''; slotCode.value = '' }
  if (intent.action === 'SEQUO_DEPOSIT') { receiptReason.value = ''; missionId.value = ''; clearReceipt() }
}
function siteBody() {
  if (!latitude.value.trim() || !longitude.value.trim()) throw Error('Latitude and longitude are required.')
  const lat = Number(latitude.value), lon = Number(longitude.value)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) throw Error('Enter valid latitude and longitude.')
  return { name: name.value, latitude: lat, longitude: lon, city: city.value || null, neighborhood: neighborhood.value || null, landmark: landmark.value || null, reason: reason.value,
    ...(selected.value ? { expectedUpdatedAt: selected.value.site.updatedAt } : {}) }
}
function submitSite() { void run(() => write(selected.value ? 'UPDATE_SITE' : 'CREATE_SITE', siteBody())) }
function openSlotDialog(slot?: RelaySlot) {
  if (!canWriteSelected.value || slot?.status === 'OCCUPIED') return
  managingSlotId.value = slot?.id ?? null
  slotCode.value = ''; slotReason.value = ''
  slotDialog.value?.showModal()
}
async function submitSlot() {
  if (!canWriteSelected.value || !slotReason.value.trim()) return
  const slot = managingSlot.value
  if (managingSlotId.value !== null) {
    if (!slot || slot.status === 'OCCUPIED') return
    await run(() => write('SET_SLOT_AVAILABILITY', {
      status: slot.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE',
      expectedUpdatedAt: slot.updatedAt, reason: slotReason.value,
    }, slot.id))
  } else {
    await run(() => write('CREATE_SLOT', {
      lockerCode: slotCode.value, expectedUpdatedAt: selected.value?.site.updatedAt, reason: slotReason.value,
    }))
  }
  if (pending.value || notice.value) slotDialog.value?.close()
}
function readMission() {
  const requested = missionId.value.trim()
  if (!requested) return
  void run(async () => {
    clearReceipt()
    const value = await props.request<Mission>(`/api/delivery/missions/${encodeURIComponent(requested)}`)
    if (!disposed && missionId.value === requested) mission.value = parseRelayMission(value, requested)
  })
}
function deposit() {
  const currentMission = mission.value, slot = depositSlot.value
  if (!canReviewDeposit.value || !currentMission || !slot) return
  void run(() => write('SEQUO_DEPOSIT', {
    missionId: currentMission.id, lockerId: slot.id, expectedMissionUpdatedAt: currentMission.updatedAt,
    expectedSlotUpdatedAt: slot.updatedAt, physicalReceiptConfirmed: true, reason: receiptReason.value,
  }))
}
function discard() {
  if (pending.value && window.confirm('Discard only the saved local retry? This does not undo any server action. Review server history before creating a different action.')) { save(null); void run(() => load()) }
}
onMounted(() => { void run(() => load(pending.value?.siteId ?? '', !pending.value)) })
async function openSite(id: string) {
  if (busy.value || pending.value) return
  clearDrafts()
  selectTab('slots')
  siteId.value = id
  await run(() => load(id))
}
defineExpose({ openSite, showOperations });
</script>
<template>
  <section class="relay-administration">
    <section class="relay-site-context" aria-label="Selected relay point">
      <label class="relay-site-picker">Recorded relay
        <select v-model="siteId" :disabled="busy || !!pending" @change="chooseSite">
          <option value="">Choose a site</option>
          <option v-for="site in rows" :key="site.id" :value="site.id">{{ site.name }} · {{ site.status }}</option>
        </select>
      </label>
      <dl>
        <div><dt>Location</dt><dd>{{ location }}</dd></div>
        <div><dt>Operator</dt><dd>{{ selected ? operator : '—' }}</dd></div>
        <div><dt>Site status</dt><dd>{{ selected ? selected.site.status.toLowerCase().replaceAll('_', ' ') : '—' }}</dd></div>
      </dl>
      <button class="secondary" type="button" :disabled="busy" @click="run(() => load())">Refresh server state</button>
    </section>

    <div class="relay-tabs" role="tablist" aria-label="Relay workflows">
      <button
        v-for="(item, index) in tabs"
        :id="`relay-tab-${item.id}`"
        :key="item.id"
        :aria-controls="`relay-panel-${item.id}`"
        :aria-selected="tab === item.id"
        :tabindex="tab === item.id ? 0 : -1"
        role="tab"
        type="button"
        @click="selectTab(item.id)"
        @keydown="keyTab($event, index)"
      >{{ item.label }}</button>
    </div>

    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="notice" role="status" class="relay-message">{{ notice }}</p>
    <p v-if="busy" role="status" class="relay-message">Loading server records…</p>
    <div v-if="pending" class="pending">
      <strong>Unconfirmed saved action: {{ pending.action }}</strong>
      <p>Target: {{ selected ? referenceText(selected.site) : 'Recorded target' }}. Inputs are frozen until its server result is confirmed.</p>
      <div class="relay-tools">
        <button type="button" :disabled="busy" @click="run(() => write(pending!.action))">Retry saved action unchanged</button>
        <button class="secondary" type="button" :disabled="busy" @click="discard">Discard local retry after review</button>
      </div>
    </div>

    <section v-show="tab === 'slots'" id="relay-panel-slots" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-slots">
      <header class="relay-panel-heading">
        <div>
          <h2>Storage slots</h2>
          <p v-if="selected">{{ availableSlots.length }} available · {{ selected.slots.filter(slot => slot.status === 'OCCUPIED').length }} occupied · {{ selected.slots.filter(slot => slot.status === 'MAINTENANCE').length }} under maintenance</p>
        </div>
        <button type="button" :disabled="!canWriteSelected" @click="openSlotDialog()">+ Add slot</button>
      </header>
      <p v-if="!selected && !busy" class="relay-empty">{{ rows.length ? 'Select a relay point to view its recorded slots.' : 'No relay points are recorded.' }}</p>
      <p v-else-if="selected && !selected.slots.length" class="relay-empty">No logical slots. This site cannot be selected for a new relay checkout.</p>
      <div v-else-if="selected" class="relay-table-wrap">
        <table class="relay-table" aria-label="Recorded logical storage slots">
          <thead><tr><th scope="col">Slot</th><th scope="col">Status</th><th scope="col">Last updated</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>
            <tr v-for="slot in selected.slots" :key="slot.id">
              <th scope="row">{{ slot.lockerCode }}</th>
              <td><span class="relay-slot-state" :data-state="slot.status">{{ slotStatus[slot.status] }}</span></td>
              <td>{{ stamp(slot.updatedAt) }}</td>
              <td><button v-if="slot.status !== 'OCCUPIED'" class="text-button" type="button" :aria-label="`Manage slot ${slot.lockerCode}`" :disabled="!canWriteSelected" @click="openSlotDialog(slot)">Manage ›</button><span v-else aria-hidden="true">—</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="relay-footer"><span>Storage availability is recorded here. Physical access is managed on site.</span><button class="text-button" type="button" @click="openControl('relay-logical-slots')">Logical storage slot details →</button></footer>
    </section>

    <section v-show="tab === 'parcels'" id="relay-panel-parcels" role="tabpanel" aria-labelledby="relay-tab-parcels">
      <slot name="parcels" />
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" @click="openControl('relay-parcels')">Relay parcel custody →</button>
        <button class="text-button" type="button" @click="openControl('relay-overdue')">Overdue queue →</button>
        <button class="text-button" type="button" @click="openControl('relay-pickup-proof')">Pickup code / QR validation →</button>
      </div>
    </section>

    <section v-show="tab === 'site'" id="relay-panel-site" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-site">
      <header class="relay-panel-heading">
        <div><h2>Site &amp; operator</h2><p v-if="selected">{{ selected.site.name }}</p></div>
        <button v-if="selected && canManageSite" class="secondary" type="button" :disabled="!canWriteSelected" :aria-expanded="siteEditorOpen" @click="siteEditorOpen = !siteEditorOpen">Edit site details</button>
        <button v-else-if="canManageSite && !managedOnboarding" class="secondary" type="button" :disabled="busy || !!pending" @click="newSite">Prepare new site</button>
      </header>
      <dl v-if="selected" class="relay-site-details">
        <div><dt>Recorded operator</dt><dd>{{ operator }}</dd></div>
        <div><dt>Access instructions</dt><dd>{{ selected.site.landmark || '—' }}</dd></div>
        <div><dt>Coordinates</dt><dd>{{ selected.site.latitude ?? '—' }}, {{ selected.site.longitude ?? '—' }}</dd></div>
      </dl>
      <p v-else-if="!busy" class="relay-empty">Choose a relay point to view its setup and operator.</p>
      <form v-if="canManageSite && (selected || !managedOnboarding)" v-show="siteEditorOpen" class="relay-form" @submit.prevent="submitSite">
        <fieldset :disabled="busy || !!pending || stale">
          <legend>{{ selected ? 'Recorded site details' : 'New relay site' }}</legend>
          <div class="relay-form-grid">
            <label>Name<input v-model="name" required maxlength="120"></label>
            <label>City<input v-model="city" maxlength="128"></label>
            <label>Neighborhood<input v-model="neighborhood" maxlength="128"></label>
            <label>Latitude<input v-model="latitude" inputmode="decimal" required></label>
            <label>Longitude<input v-model="longitude" inputmode="decimal" required></label>
            <label>Landmark / access instructions<input v-model="landmark" maxlength="500"></label>
          </div>
          <p v-if="selected?.slots.length">Location cannot be moved once storage slots exist.</p>
          <label>Reason for the site update<textarea v-model="reason" required maxlength="1000" rows="2"></textarea></label>
          <button :disabled="busy || stale || !!pending || !reason.trim()">{{ selected ? 'Review site update' : 'Review new site' }}</button>
        </fieldset>
      </form>
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" @click="openControl(selected ? 'relay-site-detail' : 'relay-site-management')">{{ selected && canManageSite ? 'Manage operator assignment' : 'Relay assignment and history' }} →</button>
        <button v-if="selected && isOwner(roles)" class="text-button" type="button" @click="openControl('owner-hubs')">Hub profile and removal →</button>
      </div>
      <slot name="onboarding" />
    </section>

    <section v-show="tab === 'receive'" id="relay-panel-receive" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-receive">
      <header class="relay-panel-heading">
        <div><h2>Receive parcel</h2><p v-if="selected">Record physical receipt at <strong>{{ selected.site.name }}</strong>.</p></div>
      </header>
      <p v-if="!selected && !busy" class="relay-empty">Select the destination relay point before checking the delivery mission.</p>
      <template v-if="selected">
        <form class="relay-form relay-mission-search" @submit.prevent="readMission">
          <label>Mission ID<AdminReferenceInput v-model="missionId" :field="missionField" :request="request" :disabled="busy || !!pending" /></label>
          <button class="secondary" :disabled="busy || !!pending || !missionId.trim()">Read mission from server</button>
        </form>
        <div v-if="mission" class="relay-receipt">
          <dl class="relay-mission-summary" aria-label="Recorded delivery mission">
            <div><dt>Mission</dt><dd>{{ referenceText(mission) }}</dd></div>
            <div><dt>Order</dt><dd>{{ referenceText(mission, 'orderId') }}</dd></div>
            <div><dt>Assigned rider</dt><dd>{{ referenceText(mission, 'courierId') }}</dd></div>
            <div><dt>Status</dt><dd>{{ mission.status.toLowerCase().replaceAll('_', ' ') }}</dd></div>
          </dl>
          <p v-if="!missionEligible" role="status">Receipt requires a recorded seller pickup and this relay point as the mission destination.</p>
          <p v-else-if="!availableSlots.length" role="status">No storage slots are available at this relay point.</p>
          <form v-else class="relay-form" @submit.prevent="deposit">
            <fieldset :disabled="busy || stale || !!pending">
              <label>Free logical slot
                <select v-model="depositSlotId" required>
                  <option value="">Choose a slot</option>
                  <option v-for="slot in availableSlots" :key="slot.id" :value="slot.id">{{ slot.lockerCode }}</option>
                </select>
              </label>
              <label class="relay-checkbox"><input v-model="physicalReceipt" type="checkbox" required> I confirm SEQUO physically received this parcel at the selected relay point.</label>
              <label>Reason for receipt<textarea v-model="receiptReason" required maxlength="1000" rows="2"></textarea></label>
              <button :disabled="!canReviewDeposit">Review SEQUO receipt and deposit</button>
            </fieldset>
          </form>
        </div>
      </template>
    </section>

    <section v-show="tab === 'activity'" id="relay-panel-activity" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-activity">
      <header class="relay-panel-heading"><div><h2>Activity</h2><p>Recorded setup and SEQUO actions for this relay point.</p></div></header>
      <p v-if="!selected && !busy" class="relay-empty">Choose a relay point to view its activity.</p>
      <p v-else-if="selected && !selected.history.length" class="relay-empty">No setup history was recorded for this site.</p>
      <div v-else-if="selected" class="relay-table-wrap">
        <table class="relay-table" aria-label="Relay setup history">
          <thead><tr><th scope="col">Event</th><th scope="col">Actor</th><th scope="col">When</th><th scope="col">Reason and changes</th></tr></thead>
          <tbody>
            <tr v-for="event in selected.history" :key="event.id">
              <th scope="row">{{ activityLabels[event.action] }}</th>
              <td>{{ referenceText(event, 'actorUserId') }}</td>
              <td>{{ stamp(event.createdAt) }}</td>
              <td><p>{{ event.reason }}</p><small>{{ referenceDisplayTree(event.before) }} → {{ referenceDisplayTree(event.after) }}</small></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" @click="openControl('relay-fees')">Recorded storage fee history →</button>
      </div>
    </section>

    <div v-if="$slots.operations" class="relay-section-tools">
      <button class="text-button" type="button" :aria-expanded="operationsTab === tab" aria-controls="relay-operational-controls" @click="toggleOperations">{{ operationsTab === tab ? 'Hide operational controls' : 'Show operational controls' }}</button>
      <div v-show="operationsTab === tab" id="relay-operational-controls"><slot name="operations" /></div>
    </div>

    <dialog ref="slotDialog" class="relay-slot-dialog" aria-labelledby="relay-slot-dialog-title">
      <header class="relay-panel-heading">
        <div><h2 id="relay-slot-dialog-title">{{ managingSlotId ? `Manage ${managingSlot?.lockerCode ?? 'slot'}` : 'Add storage slot' }}</h2><p>{{ selected?.site.name }}</p></div>
        <button class="icon-button" type="button" aria-label="Close dialog" @click="slotDialog?.close()">×</button>
      </header>
      <form class="relay-form" @submit.prevent="submitSlot">
        <label v-if="!managingSlotId">New logical slot code<input v-model="slotCode" maxlength="32" required :disabled="busy || !!pending"></label>
        <p v-else-if="managingSlot">Current status: {{ slotStatus[managingSlot.status] }}</p>
        <label>Reason for the next action<textarea v-model="slotReason" required maxlength="1000" rows="3" :disabled="busy || !!pending"></textarea></label>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <div class="relay-tools">
          <button class="secondary" type="button" @click="slotDialog?.close()">Cancel</button>
          <button :disabled="!canWriteSelected || !slotReason.trim() || Boolean(managingSlotId && (!managingSlot || managingSlot.status === 'OCCUPIED'))">{{ !managingSlotId ? 'Review new logical slot' : managingSlot?.status === 'MAINTENANCE' ? 'Review return to available' : 'Review maintenance' }}</button>
        </div>
      </form>
    </dialog>
  </section>
</template>
<style scoped>
.relay-administration { display: grid; gap: 14px; min-width: 0; }
.relay-administration :is(h2, p, dl) { margin: 0; }
.relay-administration label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
.relay-site-context {
  display: grid;
  grid-template-columns: minmax(170px, 1fr) minmax(0, 2fr) auto;
  align-items: end;
  gap: 14px 20px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}
.relay-site-context button { align-self: center; }
.relay-site-context dl, .relay-site-details, .relay-mission-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(106px, 1fr));
  gap: 12px;
}
.relay-administration dt { color: var(--muted); font-size: 12px; }
.relay-administration dd { margin: 4px 0 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.relay-site-context dl > div {
  display: block;
  padding: 0;
  border: 0;
}
.relay-site-context dd { margin-top: 4px; color: var(--ink); }
.relay-site-context dl div:last-child dd, .relay-mission-summary div:last-child dd { text-transform: capitalize; }
.relay-tabs {
  display: flex;
  gap: 20px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
  padding: 2px 2px 0;
}
.relay-tabs button {
  min-height: 36px;
  flex: 0 0 auto;
  white-space: nowrap;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 6px 2px;
  background: transparent;
  color: var(--muted);
  box-shadow: none;
  font-size: 13px;
}
.relay-tabs button:hover, .relay-tabs button[aria-selected="true"] { color: var(--ink); background: transparent; }
.relay-tabs button[aria-selected="true"] { border-color: var(--green); font-weight: 700; }
.relay-panel { padding: 0; overflow: hidden; }
.relay-panel-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 17px 18px;
}
.relay-panel-heading h2 { font-size: 19px; line-height: 1.3; }
.relay-panel-heading p, .relay-empty, .relay-footer, .relay-message { color: var(--muted); font-size: 13px; }
.relay-panel-heading p { margin-top: 4px; }
.relay-panel > .relay-empty, .relay-site-details { padding: 0 18px 17px; }
.relay-table-wrap { overflow-x: auto; }
.relay-table { width: 100%; min-width: 410px; border-collapse: collapse; text-align: left; }
.relay-table :is(th,td) { padding: 10px 18px; border-top: 1px solid var(--line); font-size: 13px; vertical-align: middle; }
.relay-table thead th { background: var(--surface-soft, #f5f3ed); color: var(--muted); font-size: 12px; }
.relay-table tbody th { color: var(--ink); font-weight: 650; }
#relay-panel-slots .relay-table td:last-child { text-align: right; }
.relay-table small { display: block; color: var(--muted); overflow-wrap: anywhere; }
.relay-slot-state { display: inline-flex; gap: 7px; align-items: center; white-space: nowrap; }
.relay-slot-state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--muted); }
.relay-slot-state[data-state="AVAILABLE"]::before { background: var(--dispatch-positive, var(--green)); }
.relay-slot-state[data-state="MAINTENANCE"]::before { background: #956b2c; }
.relay-footer, .relay-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.relay-footer { justify-content: space-between; padding: 11px 18px; border-top: 1px solid var(--line); }
.relay-tools { align-items: baseline; }
.relay-section-tools { padding: 10px 18px; }
.relay-section-tools :deep(.operations-controls) { margin-top: 12px; }
.relay-panel > .relay-section-tools, .relay-dialog-actions { border-top: 1px solid var(--line); }
.relay-form, .relay-form fieldset { display: grid; justify-items: start; gap: 12px; }
.relay-form { width: min(100%, 720px); padding: 0 18px 16px; }
.relay-form fieldset { width: 100%; border: 0; padding: 0; margin: 0; min-width: 0; }
.relay-form legend { font-weight: 650; padding: 0 0 8px; }
.relay-form label:not(.relay-checkbox) { width: min(100%, 420px); }
.relay-form-grid {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px 12px;
}
.relay-mission-search { grid-template-columns: minmax(170px, 310px) auto; align-items: start; justify-content: start; }
.relay-mission-search > button { margin-top: 22px; }
.relay-receipt { padding: 0 18px 16px; }
.relay-receipt .relay-form { padding: 12px 0 0; }
.relay-mission-summary { padding: 12px; background: var(--surface-soft, #f5f3ed); margin-bottom: 10px !important; }
.relay-receipt label.relay-checkbox { display: flex; align-items: start; font-weight: 500; gap: 8px; }
.relay-checkbox input { width: 15px; height: 15px; min-height: 0; margin: 2px 0 0; accent-color: var(--green); }
.relay-slot-dialog {
  width: min(95vw, 505px);
  max-height: 95dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
}
.relay-slot-dialog::backdrop { background: rgb(25 24 20 / 50%); }
.relay-slot-dialog .relay-tools { justify-content: flex-end; justify-self: stretch; }
.relay-administration .error { color: var(--danger, #a52b2b); }
.relay-administration .pending { padding: 12px; border: 1px solid #b08325; border-radius: 6px; }
.relay-administration .pending p { margin: 6px 0 8px; }
@media (max-width: 750px) {
  .relay-site-context { grid-template-columns: 1fr auto; }
  .relay-site-context dl { grid-column: 1 / -1; grid-row: 2; }
  .relay-site-context button { grid-column: 2; grid-row: 1; }
  .relay-table :is(th,td) { padding-inline: 12px; }
}
@media (max-width: 450px) {
  .relay-site-context { display: flex; align-items: start; flex-direction: column; }
  .relay-site-picker, .relay-site-context dl { width: 100%; }
  .relay-site-context button { align-self: start; }
  .relay-mission-search { grid-template-columns: minmax(0, 1fr); justify-items: start; }
  .relay-mission-search > button { margin-top: 0; }
}
</style>
