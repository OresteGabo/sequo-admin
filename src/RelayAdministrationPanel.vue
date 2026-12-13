<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { referenceText } from "./adminReferences";
import AdminReferenceInput from './AdminReferenceInput.vue'
import type { AdminControlField } from './adminControls'
import { formatAdminDateTime, t } from './adminLocale'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { canManagePersonnel, isOwner } from './adminPermissions'
import { relayAcknowledged, relayConfirmed, relayIntent, validRelayIntent, parseRelaySites, parseRelaySetup, parseRelayMission, type RelayAction, type RelayIntent, type RelayMutation, type RelayOperation, type RelaySetup, type RelaySite, type RelaySlot } from './relayAdministration'
type Request = <T>(path: string, retryAfterRefresh?: boolean, method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown) => Promise<T>
type Mission = { id: string; orderId: string; relayPointId: string | null; status: string; destinationType: string; pickupAt: string | null; updatedAt: string; courierId: string | null }
const missionField = computed<AdminControlField>(() => ({ name: 'missionId', label: t('Delivery mission', 'Mission de livraison'), type: 'string', location: 'path', required: true, maxLength: 128 }))
const props = defineProps<{ request: Request; actorId: string; roles: readonly string[]; managedOnboarding?: boolean; operationsWorking?: boolean }>()
const canManageSite = computed(() => canManagePersonnel(props.roles))
const emit = defineEmits<{ changed: []; openControl: [id: string, values: Record<string, unknown>]; openAccount: [userId: string] }>()
const storageKey = `sequo_relay_admin_pending:${props.actorId}`
const rows = ref<RelaySite[]>([]), selected = ref<RelaySetup | null>(null), siteId = ref(''), error = ref(''), notice = ref(''), busy = ref(false), stale = ref(true)
const directoryLoaded = ref(false)
const name = ref(''), latitude = ref(''), longitude = ref(''), city = ref(''), neighborhood = ref(''), landmark = ref('')
const reason = ref(''), slotReason = ref(''), receiptReason = ref(''), slotCode = ref('')
const missionId = ref(''), mission = ref<Mission | null>(null), depositSlotId = ref(''), physicalReceipt = ref(false)
const pending = ref<RelayIntent | null>(restore())
const tabs = [
  { id: 'parcels', label: 'Parcels', french: 'Colis' },
  { id: 'site', label: 'Site & operator', french: 'Site et opérateur' },
  { id: 'slots', label: 'Slots', french: 'Emplacements' },
  { id: 'receive', label: 'Receive parcel', french: 'Réceptionner un colis' },
  { id: 'activity', label: 'Activity', french: 'Activité' },
] as const
type RelayTab = (typeof tabs)[number]['id']
const tab = ref<RelayTab>('parcels')
const operationsTab = ref<RelayTab | null>(null)
const operationsControl = ref('relay-parcels')
const siteEditorOpen = ref(false)
const directoryView = ref<'sites' | 'parcels' | 'controls'>('sites')
const inSiteWorkspace = computed(() => Boolean(siteId.value || selected.value || siteEditorOpen.value))
const siteHeading = ref<HTMLElement | null>(null)
const directoryHeading = ref<HTMLElement | null>(null)
const siteControlIds = computed<readonly string[] | undefined>(() => {
  if (!siteId.value) return undefined
  const control = operationsControl.value
  if (control === 'relay-site-detail' || control === 'owner-hubs') return ['relay-site-detail', 'owner-hubs']
  if (control === 'relay-parcels' || control === 'relay-parcel-detail') return ['relay-parcels', 'relay-parcel-detail']
  return [control]
})
const slotDialog = ref<HTMLDialogElement | null>(null)
const managingSlotId = ref<string | null>(null)
const managingSlot = computed(() => selected.value?.slots.find(slot => slot.id === managingSlotId.value))
const availableSlots = computed(() => selected.value?.slots.filter(slot => slot.status === 'AVAILABLE') ?? [])
const occupiedCount = computed(() => selected.value?.slots.filter(slot => slot.status === 'OCCUPIED').length ?? 0)
const maintenanceCount = computed(() => selected.value?.slots.filter(slot => slot.status === 'MAINTENANCE').length ?? 0)
const depositSlot = computed(() => availableSlots.value.find(slot => slot.id === depositSlotId.value))
const missionEligible = computed(() => mission.value?.status === 'PICKED_UP_FROM_SELLER' &&
  mission.value.destinationType === 'RELAY_POINT' && mission.value.relayPointId === siteId.value)
const canWriteSelected = computed(() => Boolean(selected.value && !busy.value && !stale.value && !pending.value))
const canReviewDeposit = computed(() => canWriteSelected.value && missionEligible.value && depositSlot.value &&
  physicalReceipt.value && Boolean(receiptReason.value.trim()))
const operator = computed(() => {
  const site = selected.value?.site as (RelaySite & { operatorDisplayName?: string | null }) | undefined
  return site?.operatorUserId ? site.operatorDisplayName || relayReference(site, 'operatorUserId') : t('Unassigned', 'Non affecté')
})
const location = computed(() => [selected.value?.site.neighborhood, selected.value?.site.city].filter(Boolean).join(', ') || '—')
const slotStatus = computed(() => ({ AVAILABLE: t('Available', 'Disponible'), OCCUPIED: t('Occupied', 'Occupé'), MAINTENANCE: t('Maintenance', 'En maintenance') }))
const activityLabels = computed<Record<RelayAction, string>>(() => ({
  CREATE_SITE: t('Relay point created', 'Point relais créé'), UPDATE_SITE: t('Site details updated', 'Informations du site modifiées'), CREATE_SLOT: t('Storage slot added', 'Emplacement ajouté'),
  SET_SLOT_AVAILABILITY: t('Slot availability changed', 'Disponibilité de l’emplacement modifiée'), SEQUO_DEPOSIT: t('Parcel received', 'Colis réceptionné'),
}))
const actionLabels: Readonly<Record<RelayAction, readonly [string, string]>> = {
  CREATE_SITE: ['Create relay point', 'Créer le point relais'],
  UPDATE_SITE: ['Update relay point', 'Modifier le point relais'],
  CREATE_SLOT: ['Add storage location', 'Ajouter un emplacement'],
  SET_SLOT_AVAILABILITY: ['Change location availability', 'Modifier la disponibilité de l’emplacement'],
  SEQUO_DEPOSIT: ['Receive parcel', 'Réceptionner le colis'],
}
const statusLabels: Readonly<Record<string, readonly [string, string]>> = {
  ACTIVE: ['Active', 'Actif'], INACTIVE: ['Inactive', 'Inactif'], PAUSED: ['Paused', 'En pause'],
  SUSPENDED: ['Suspended', 'Suspendu'], DISABLED: ['Disabled', 'Désactivé'], OPEN: ['Open', 'Ouvert'], CLOSED: ['Closed', 'Fermé'],
  CREATED: ['Created', 'Créée'], OFFERED_TO_COURIER: ['Offered to rider', 'Proposée au livreur'],
  ACCEPTED_BY_COURIER: ['Accepted by rider', 'Acceptée par le livreur'],
  PICKED_UP_FROM_SELLER: ['Collected from merchant', 'Récupéré chez le commerçant'],
  DEPOSITED_AT_RELAY: ['Deposited at relay', 'Déposé au point relais'], HANDED_TO_SEQUO: ['Handed to Sequo', 'Remis à Sequo'],
  DELIVERED_TO_CUSTOMER: ['Delivered', 'Livré au client'], RELEASED_BY_RELAY: ['Collected at relay', 'Retiré au point relais'],
  PROBLEM_REPORTED: ['Incident reported', 'Incident signalé'], CANCELLED: ['Cancelled', 'Annulée'],
  AVAILABLE: ['Available', 'Disponible'], OCCUPIED: ['Occupied', 'Occupé'], MAINTENANCE: ['Under maintenance', 'En maintenance'],
}
const activityFields: Readonly<Record<string, readonly [string, string]>> = {
  name: ['Name', 'Nom'], city: ['City', 'Ville'], neighborhood: ['Neighborhood', 'Quartier'], landmark: ['Landmark', 'Point de repère'],
  latitude: ['Latitude', 'Latitude'], longitude: ['Longitude', 'Longitude'],
  lockerCode: ['Storage location', 'Emplacement de stockage'], status: ['Status', 'Statut'],
}
const validationMessages: Readonly<Record<string, readonly [string, string]>> = {
  'A reason of at most 1000 characters is required.': ['Enter a reason of up to 1,000 characters.', 'Indiquez un motif de 1 000 caractères maximum.'],
  'Refresh and select a relay site first.': ['Refresh the list and select a relay point.', 'Actualisez la liste et sélectionnez un point relais.'],
  'Select a recorded logical slot.': ['Select a storage location.', 'Sélectionnez un emplacement de stockage.'],
  'Relay directory is incomplete. Refresh server state.': ['The relay point list is incomplete. Refresh to try again.', 'La liste des points relais est incomplète. Actualisez pour réessayer.'],
  'Relay detail is incomplete or belongs to another site. Refresh before acting.': ['Check this relay point and refresh its details.', 'Vérifiez le point relais et actualisez ses informations.'],
  'Mission detail is incomplete or belongs to another mission. Read it again before receipt.': ['Check the delivery reference and reload before recording receipt.', 'Vérifiez la référence de livraison et actualisez avant d’enregistrer la réception.'],
}
function statusLabel(status: string) {
  return Object.hasOwn(statusLabels, status) ? t(...statusLabels[status]!) : t('Status unavailable', 'Statut indisponible')
}
function relayReference(row: unknown, field = 'id') {
  return referenceText(row, field, t('Reference unavailable', 'Référence indisponible'))
}
function activityChanges(event: RelayOperation) {
  const statusOrValue = (key: string, value: string | null | undefined) => value ? (key === 'status' ? statusLabel(value) : value) : '—'
  const changes = Object.entries(activityFields).flatMap(([key, title]) => {
    const before = event.before?.[key]
    const after = event.after[key]
    if (before === after) return []
    const value = statusOrValue(key, after)
    return [{ key, label: t(...title), value: event.before ? `${statusOrValue(key, before)} → ${value}` : value }]
  })
  const lockerCode = event.after.lockerCode ?? selected.value?.slots.find(slot => slot.id === event.after.lockerId)?.lockerCode
  if (lockerCode && !changes.some(change => change.key === 'lockerCode')) {
    changes.unshift({ key: 'lockerCode', label: t('Storage location', 'Emplacement de stockage'), value: lockerCode })
  }
  return changes
}
const operationTabs: Record<string, RelayTab> = {
  'relay-sites': 'site', 'relay-site-management': 'site', 'relay-site-detail': 'site', 'owner-hubs': 'site',
  'relay-logical-slots': 'slots', 'relay-parcels': 'parcels', 'relay-parcel-detail': 'parcels',
  'relay-overdue': 'parcels', 'relay-fees': 'activity', 'relay-pickup-proof': 'parcels',
}
function selectTab(next: RelayTab) {
  if (props.operationsWorking) return
  tab.value = next
  if (next === 'parcels' && selected.value) openControl('relay-parcels')
}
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
  operationsControl.value = controlId
  if (!inSiteWorkspace.value) directoryView.value = 'controls'
}
function openControl(id: string) {
  if (props.operationsWorking) return
  showOperations(id)
  emit('openControl', id, selected.value ? { relayPointId: selected.value.site.id } : {})
}
function backToSites() {
  if (busy.value || pending.value || props.operationsWorking) return
  clearDrafts()
  selected.value = null
  siteId.value = ''
  operationsTab.value = null
  directoryView.value = 'sites'
  void nextTick(() => directoryHeading.value?.focus())
}
function clearReceipt() {
  mission.value = null
  physicalReceipt.value = false
  depositSlotId.value = ''
}
watch(missionId, clearReceipt)
let disposed = false
onUnmounted(() => { disposed = true })
function restore(): RelayIntent | null {
  try { const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'); return validRelayIntent(value, props.actorId) ? value : null } catch { return null }
}
function save(intent: RelayIntent | null) { pending.value = intent; if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent)); else sessionStorage.removeItem(storageKey) }
async function run(action: () => Promise<void>, reading = false) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await action() } catch (failure) {
    if (!disposed) {
      stale.value = true
      const safe = displayAdminError(failure, reading
        ? t('Relay records could not be loaded.', 'Impossible de charger les données du point relais.')
        : t('Action was not confirmed.', 'L’action n’a pas été confirmée.'))
      const message = Object.hasOwn(validationMessages, safe) ? t(...validationMessages[safe]!) : safe
      const next = pending.value
        ? t('Retry the same action or refresh the history.', 'Réessayez la même action ou actualisez l’historique.')
        : t('Refresh before another action.', 'Actualisez les données avant une nouvelle action.')
      error.value = `${message} ${next}`
    }
  }
  finally { if (!disposed) busy.value = false }
}
async function load(id = siteId.value) {
  stale.value = true
  if (selected.value?.site.id !== id) selected.value = null
  const [sites, detail] = await Promise.all([props.request<RelaySite[]>('/api/admin/web/relay-sites'), id ? props.request<RelaySetup>(`/api/admin/web/relay-sites/${encodeURIComponent(id)}/setup`) : Promise.resolve(null)])
  if (disposed) return
  const checkedSites = parseRelaySites(sites)
  const checkedDetail = id ? parseRelaySetup(detail, id) : null
  if (disposed) return
  rows.value = checkedSites; directoryLoaded.value = true
  selected.value = checkedDetail; stale.value = false; siteId.value = checkedDetail?.site.id ?? ''
  const current = checkedDetail
  if (current) {
    name.value = current.site.name; latitude.value = String(current.site.latitude ?? ''); longitude.value = String(current.site.longitude ?? '')
    city.value = current.site.city ?? ''; neighborhood.value = current.site.neighborhood ?? ''; landmark.value = current.site.landmark ?? ''
  }
  if (pending.value?.operationId && current && relayConfirmed(current, pending.value)) { save(null); notice.value = t('Action confirmed in the history.', 'Action confirmée dans l’historique.'); emit('changed') }
}
function refresh() { void run(() => load(), true) }
function newSite() {
  if (pending.value || busy.value) return
  selected.value = null; siteId.value = ''; name.value = ''; latitude.value = ''; longitude.value = ''; city.value = ''; neighborhood.value = ''; landmark.value = ''; reason.value = ''
  clearReceipt(); operationsTab.value = null; selectTab('site'); siteEditorOpen.value = true
}
function clearDrafts() {
  reason.value = ''; slotReason.value = ''; receiptReason.value = ''; slotCode.value = ''
  missionId.value = ''; clearReceipt(); siteEditorOpen.value = false
}
async function write(action: RelayAction, body?: Record<string, unknown>, slotId?: string) {
  if (['CREATE_SITE', 'UPDATE_SITE'].includes(action) && !canManageSite.value) throw new AdminDisplayError(t('Staff manager or owner access is required to manage relay sites.', 'La gestion des points relais est réservée au responsable du personnel et au propriétaire.'))
  if (!pending.value) {
    if (stale.value || !body) return
    const selectedSlot = t('Selected slot', 'Emplacement sélectionné')
    const slotCodeFor = (id: string) => selected.value?.slots.find(item => item.id === id)?.lockerCode ?? selectedSlot
    const missionReference = relayReference(mission.value)
    const orderReference = relayReference(mission.value, 'orderId')
    const displaySite = `${selected.value?.site.name} (${relayReference(selected.value?.site)})`
    const preview = action === 'SEQUO_DEPOSIT' ? t(
      `Confirm actual SEQUO physical receipt for mission ${missionReference}, order ${orderReference}, slot ${slotCodeFor(depositSlotId.value)}?\nRecorded rider pickup must already exist; this does not create a pickup or change assignment.`,
      `Confirmer la réception physique par SEQUO pour la mission ${missionReference}, la commande ${orderReference} et l’emplacement ${slotCodeFor(depositSlotId.value)} ?\nLe retrait par le livreur doit déjà être enregistré. Cette action enregistre uniquement la réception et conserve l’affectation en cours.`,
    ) : action === 'CREATE_SITE' ? t(
      `Create relay ${name.value} at ${latitude.value}, ${longitude.value}?\nIt remains unavailable for checkout until an operator and an available storage location are assigned.`,
      `Créer le point relais ${name.value} aux coordonnées ${latitude.value}, ${longitude.value} ?\nIl pourra être proposé à la commande dès qu’un opérateur est affecté et un emplacement est disponible.`,
    ) : t(
      `${actionLabels[action][0]} · ${displaySite}${slotId ? ` · slot ${slotCodeFor(slotId)}` : ''}\nConfirm the change at this relay point.`,
      `${actionLabels[action][1]} · ${displaySite}${slotId ? ` · emplacement ${slotCodeFor(slotId)}` : ''}\nConfirmez la modification pour ce point relais.`,
    )
    const draft = relayIntent(action, props.actorId, action === 'CREATE_SITE' ? null : siteId.value, body, slotId)
    if (!window.confirm(`${preview}\n${t('Reason', 'Motif')}: ${body.reason}`)) return
    save(draft)
  }
  const intent = pending.value!
  const response = await props.request<RelayMutation>(intent.path, true, intent.method, intent.body)
  if (disposed) return
  if (!relayAcknowledged(response, intent)) throw new AdminDisplayError(t('The action could not be confirmed. Refresh this record.', 'L’action n’a pas pu être confirmée. Actualisez le dossier.'))
  save({ ...intent, siteId: response.operation.relayPointId, operationId: response.operation.id })
  await load(response.operation.relayPointId)
  if (pending.value) throw new AdminDisplayError(t('Action received. Refresh to check the history.', 'Action reçue. Actualisez pour vérifier l’historique.'))
  if (intent.action === 'CREATE_SITE' || intent.action === 'UPDATE_SITE') { reason.value = ''; siteEditorOpen.value = false }
  if (intent.action === 'CREATE_SLOT' || intent.action === 'SET_SLOT_AVAILABILITY') { slotReason.value = ''; slotCode.value = '' }
  if (intent.action === 'SEQUO_DEPOSIT') { receiptReason.value = ''; missionId.value = ''; clearReceipt() }
}
function siteBody() {
  if (!latitude.value.trim() || !longitude.value.trim()) throw new AdminDisplayError(t('Latitude and longitude are required.', 'La latitude et la longitude sont obligatoires.'))
  const lat = Number(latitude.value), lon = Number(longitude.value)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) throw new AdminDisplayError(t('Enter valid latitude and longitude.', 'Saisissez une latitude et une longitude valides.'))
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
  }, true)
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
  if (pending.value && window.confirm(t('Forget the saved retry? Check the history before starting another action. Any completed action stays recorded.', 'Abandonner la relance enregistrée ? Consultez l’historique avant toute nouvelle action. Les actions terminées restent enregistrées.'))) { save(null); refresh() }
}
onMounted(() => {
  siteId.value = pending.value?.siteId ?? ''
  refresh()
})
async function openSite(id: string, initialControl = 'relay-parcels') {
  if (busy.value || pending.value) return
  clearDrafts()
  operationsTab.value = null
  siteId.value = id
  await run(() => load(id), true)
  if (disposed || stale.value || selected.value?.site.id !== id) return
  openControl(initialControl)
  void nextTick(() => siteHeading.value?.focus())
}
defineExpose({ openSite, showOperations });
</script>
<template>
  <section class="relay-administration">
    <article v-if="!inSiteWorkspace && directoryView === 'sites'" class="panel relay-panel">
      <header class="relay-panel-heading">
        <h2 ref="directoryHeading" tabindex="-1">{{ t('Relay point directory', 'Répertoire des points relais') }}</h2>
        <div class="relay-tools">
          <button v-if="canManageSite && !managedOnboarding" class="secondary" type="button" :disabled="busy || !!pending" @click="newSite">{{ t('+ Add site', '+ Ajouter un site') }}</button>
          <button class="secondary" type="button" :disabled="busy" @click="refresh">{{ t('Refresh', 'Actualiser') }}</button>
        </div>
      </header>
      <p v-if="directoryLoaded && !rows.length && !busy && !error" class="relay-empty" role="status">{{ t('No relay points are recorded.', 'Aucun point relais enregistré.') }}</p>
      <div v-if="rows.length" class="relay-table-wrap">
        <table class="relay-table" :aria-label="t('Recorded relay points', 'Points relais enregistrés')">
          <thead><tr>
            <th scope="col">{{ t('Site', 'Site') }}</th>
            <th scope="col">{{ t('Location', 'Localisation') }}</th>
            <th scope="col">{{ t('Status', 'Statut') }}</th>
            <th scope="col"><span class="sr-only">{{ t('Open site', 'Ouvrir le site') }}</span></th>
          </tr></thead>
          <tbody>
            <tr v-for="site in rows" :key="site.id">
              <th scope="row">{{ site.name }}</th>
              <td>{{ [site.neighborhood, site.city].filter(Boolean).join(', ') || '—' }}</td>
              <td>{{ statusLabel(site.status) }}</td>
              <td><button class="text-button" type="button" :disabled="busy || !!pending"
                :aria-label="t(`Open ${site.name}`, `Ouvrir ${site.name}`)" @click="openSite(site.id)"
              >{{ t('Open site ›', 'Ouvrir le site ›') }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="relay-footer">
        <button class="text-button" type="button" @click="directoryView = 'parcels'">{{ t('Parcels across all sites', 'Colis de tous les points relais') }}</button>
        <button class="text-button" type="button" @click="openControl('relay-sites')">{{ t('Relay operator tools', 'Outils opérateur du point relais') }}</button>
      </footer>
    </article>

    <template v-if="!inSiteWorkspace && directoryView !== 'sites'">
      <div>
        <button type="button" class="secondary" :disabled="operationsWorking" @click="backToSites">{{ t('Back to relay points', 'Retour aux points relais') }}</button>
      </div>
      <slot v-if="directoryView === 'parcels'" name="parcels" />
    </template>

    <section v-if="inSiteWorkspace" class="relay-site-context" :aria-label="t('Selected relay point', 'Point relais sélectionné')">
      <div class="relay-site-picker">
        <button type="button" class="text-button" :disabled="busy || !!pending || operationsWorking" @click="backToSites">{{ t('‹ Relay points', '‹ Points relais') }}</button>
        <h2 ref="siteHeading" tabindex="-1">{{ selected?.site.name ?? (siteId ? t('Relay point', 'Point relais') : t('New relay point', 'Nouveau point relais')) }}</h2>
      </div>
      <dl>
        <div><dt>{{ t('Location', 'Localisation') }}</dt><dd>{{ location }}</dd></div>
        <div><dt>{{ t('Operator', 'Opérateur') }}</dt><dd>{{ selected ? operator : '—' }}</dd></div>
        <div><dt>{{ t('Site status', 'Statut du site') }}</dt><dd>{{ selected ? statusLabel(selected.site.status) : '—' }}</dd></div>
      </dl>
      <button class="secondary" type="button" :disabled="busy" @click="refresh">{{ t('Refresh relay point', 'Actualiser le point relais') }}</button>
    </section>

    <div v-if="inSiteWorkspace" class="relay-tabs" role="tablist" :aria-label="t('Relay workflows', 'Gestion des points relais')">
      <button
        v-for="(item, index) in tabs"
        :id="`relay-tab-${item.id}`"
        :key="item.id"
        :aria-controls="`relay-panel-${item.id}`"
        :aria-selected="tab === item.id"
        :tabindex="tab === item.id ? 0 : -1"
        :disabled="operationsWorking"
        role="tab"
        type="button"
        @click="selectTab(item.id)"
        @keydown="keyTab($event, index)"
      >{{ t(item.label, item.french) }}</button>
    </div>

    <p v-if="error" role="alert" class="error">
      {{ error }}
      <template v-if="selected">{{ t('Showing the last loaded site details.', 'Les dernières informations chargées sur le site restent affichées.') }}</template>
    </p>
    <p v-if="notice" role="status" class="relay-message">{{ notice }}</p>
    <p v-if="busy" role="status" class="relay-message">{{ t('Loading relay point…', 'Chargement du point relais…') }}</p>
    <div v-if="pending" class="pending">
      <strong>{{ t('Unconfirmed saved action:', 'Action enregistrée à confirmer :') }} {{ t(...actionLabels[pending.action]) }}</strong>
      <p>{{ t('Relay point', 'Point relais') }} {{ selected ? relayReference(selected.site) : t('Selected relay point', 'Point relais sélectionné') }}{{ t('. Refresh or retry before editing.', '. Actualisez ou réessayez avant de modifier.') }}</p>
      <div class="relay-tools">
        <button type="button" :disabled="busy" @click="run(() => write(pending!.action))">{{ t('Retry saved action unchanged', 'Réessayer l’action à l’identique') }}</button>
        <button class="secondary" type="button" :disabled="busy" @click="discard">{{ t('Discard saved retry', 'Abandonner la relance enregistrée') }}</button>
      </div>
    </div>

    <section v-show="inSiteWorkspace && tab === 'slots'" id="relay-panel-slots" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-slots">
      <header class="relay-panel-heading">
        <div>
          <h2>{{ t('Storage slots', 'Emplacements de stockage') }}</h2>
          <p v-if="selected">{{ availableSlots.length }} {{ t('available', availableSlots.length <= 1 ? 'disponible' : 'disponibles') }} · {{ occupiedCount }} {{ t('occupied', occupiedCount <= 1 ? 'occupé' : 'occupés') }} · {{ maintenanceCount }} {{ t('under maintenance', 'en maintenance') }}</p>
        </div>
        <button type="button" :disabled="!canWriteSelected" @click="openSlotDialog()">{{ t('+ Add slot', '+ Ajouter un emplacement') }}</button>
      </header>
      <p v-if="!selected && !busy" class="relay-empty">{{ rows.length ? t('Select a relay point to view its recorded slots.', 'Sélectionnez un point relais pour voir ses emplacements.') : t('No relay points are recorded.', 'Aucun point relais enregistré.') }}</p>
      <p v-else-if="selected && !selected.slots.length" class="relay-empty">{{ t('Add a storage location to make this relay point available for new orders.', 'Ajoutez un emplacement pour rendre ce point relais disponible pour les nouvelles commandes.') }}</p>
      <div v-else-if="selected" class="relay-table-wrap">
        <table class="relay-table" :aria-label="t('Storage locations', 'Emplacements de stockage')">
          <thead><tr><th scope="col">{{ t('Slot', 'Emplacement') }}</th><th scope="col">{{ t('Status', 'Statut') }}</th><th scope="col">{{ t('Last updated', 'Dernière mise à jour') }}</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>
            <tr v-for="slot in selected.slots" :key="slot.id">
              <th scope="row">{{ slot.lockerCode }}</th>
              <td><span class="relay-slot-state" :data-state="slot.status">{{ slotStatus[slot.status] }}</span></td>
              <td>{{ formatAdminDateTime(slot.updatedAt) }}</td>
              <td><button v-if="slot.status !== 'OCCUPIED'" class="text-button" type="button" :aria-label="t(`Manage slot ${slot.lockerCode}`, `Gérer l’emplacement ${slot.lockerCode}`)" :disabled="!canWriteSelected" @click="openSlotDialog(slot)">{{ t('Manage ›', 'Gérer ›') }}</button><span v-else aria-hidden="true">—</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="relay-footer"><span>{{ t('Storage availability is recorded here. Physical access is managed on site.', 'La disponibilité du stockage est enregistrée ici. L’accès physique est géré sur place.') }}</span><button class="text-button" type="button" @click="openControl('relay-logical-slots')">{{ t('Logical storage slot details →', 'Détails des emplacements logiques →') }}</button></footer>
    </section>

    <section v-show="inSiteWorkspace && tab === 'parcels'" id="relay-panel-parcels" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-parcels">
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" :disabled="operationsWorking || !selected" @click="openControl('relay-parcels')">{{ t('Parcels at this site', 'Colis de ce point relais') }}</button>
        <button class="text-button" type="button" :disabled="operationsWorking || !selected" @click="openControl('relay-overdue')">{{ t('Overdue queue', 'Colis en retard') }}</button>
        <slot name="operator-link" />
      </div>
    </section>

    <section v-show="inSiteWorkspace && tab === 'site'" id="relay-panel-site" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-site">
      <header class="relay-panel-heading">
        <div><h2>{{ t('Site & operator', 'Site et opérateur') }}</h2><p v-if="selected">{{ selected.site.name }}</p></div>
        <button v-if="selected && canManageSite" class="secondary" type="button" :disabled="!canWriteSelected" :aria-expanded="siteEditorOpen" @click="siteEditorOpen = !siteEditorOpen">{{ t('Edit site details', 'Modifier le site') }}</button>
        <button v-else-if="canManageSite && !managedOnboarding" class="secondary" type="button" :disabled="busy || !!pending" @click="newSite">{{ t('Prepare new site', 'Préparer un nouveau site') }}</button>
      </header>
      <dl v-if="selected" class="relay-site-details">
        <div><dt>{{ t('Recorded operator', 'Opérateur enregistré') }}</dt><dd>{{ operator }}</dd></div>
        <div><dt>{{ t('Access instructions', 'Indications d’accès') }}</dt><dd>{{ selected.site.landmark || '—' }}</dd></div>
        <div><dt>{{ t('Coordinates', 'Coordonnées') }}</dt><dd>{{ selected.site.latitude ?? '—' }}, {{ selected.site.longitude ?? '—' }}</dd></div>
      </dl>
      <p v-else-if="!busy" class="relay-empty">{{ t('Choose a relay point to view its setup and operator.', 'Choisissez un point relais pour voir sa configuration et son opérateur.') }}</p>
      <form v-if="canManageSite && (selected || !managedOnboarding)" v-show="siteEditorOpen" class="relay-form" @submit.prevent="submitSite">
        <fieldset :disabled="busy || !!pending || stale">
          <legend>{{ selected ? t('Recorded site details', 'Informations du site enregistrées') : t('New relay site', 'Nouveau point relais') }}</legend>
          <div class="relay-form-grid">
            <label>{{ t('Name', 'Nom') }}<input v-model="name" required maxlength="120"></label>
            <label>{{ t('City', 'Ville') }}<input v-model="city" maxlength="128"></label>
            <label>{{ t('Neighborhood', 'Quartier') }}<input v-model="neighborhood" maxlength="128"></label>
            <label>Latitude<input v-model="latitude" inputmode="decimal" required></label>
            <label>Longitude<input v-model="longitude" inputmode="decimal" required></label>
            <label>{{ t('Landmark / access instructions', 'Repère ou indications d’accès') }}<input v-model="landmark" maxlength="500"></label>
          </div>
          <p v-if="selected?.slots.length">{{ t('Location cannot be moved once storage slots exist.', 'La localisation devient fixe dès qu’un emplacement de stockage existe.') }}</p>
          <label>{{ t('Reason for the site update', 'Motif de la modification du site') }}<textarea v-model="reason" required maxlength="1000" rows="2"></textarea></label>
          <button :disabled="busy || stale || !!pending || !reason.trim()">{{ selected ? t('Review site update', 'Vérifier la modification du site') : t('Review new site', 'Vérifier le nouveau site') }}</button>
        </fieldset>
      </form>
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" @click="openControl(selected ? 'relay-site-detail' : 'relay-site-management')">{{ selected && canManageSite ? t('Manage operator assignment', 'Gérer l’affectation de l’opérateur') : t('Relay assignment and history', 'Affectation et historique du point relais') }} →</button>
        <button v-if="selected?.site.operatorUserId" class="text-button" type="button" :disabled="busy || !!pending || operationsWorking"
          @click="emit('openAccount', selected.site.operatorUserId)">
          {{ t('View operator account', 'Voir le compte de l’opérateur') }}
        </button>
        <button v-if="selected && isOwner(roles)" class="text-button" type="button" @click="openControl('owner-hubs')">{{ t('Hub profile and removal →', 'Profil et retrait du point relais →') }}</button>
      </div>
      <slot name="onboarding" />
    </section>

    <section v-show="inSiteWorkspace && tab === 'receive'" id="relay-panel-receive" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-receive">
      <header class="relay-panel-heading">
        <div><h2>{{ t('Receive parcel', 'Réceptionner un colis') }}</h2><p v-if="selected">{{ t('Record physical receipt at', 'Enregistrer la réception physique au point relais') }} <strong>{{ selected.site.name }}</strong>.</p></div>
      </header>
      <p v-if="!selected && !busy" class="relay-empty">{{ t('Select the destination relay point before checking the delivery mission.', 'Sélectionnez le point relais de destination avant de vérifier la mission de livraison.') }}</p>
      <template v-if="selected">
        <form class="relay-form relay-mission-search" @submit.prevent="readMission">
          <label>{{ t('Delivery reference', 'Référence de livraison') }}<AdminReferenceInput v-model="missionId" :field="missionField" :request="request" :disabled="busy || !!pending" /></label>
          <button class="secondary" :disabled="busy || !!pending || !missionId.trim()">{{ t('Find delivery', 'Rechercher la livraison') }}</button>
        </form>
        <div v-if="mission" class="relay-receipt">
          <dl class="relay-mission-summary" :aria-label="t('Recorded delivery mission', 'Mission de livraison enregistrée')">
            <div><dt>Mission</dt><dd>{{ relayReference(mission) }}</dd></div>
            <div><dt>{{ t('Order', 'Commande') }}</dt><dd>{{ relayReference(mission, 'orderId') }}</dd></div>
            <div><dt>{{ t('Assigned rider', 'Livreur affecté') }}</dt><dd>{{ relayReference(mission, 'courierId') }}</dd></div>
            <div><dt>{{ t('Status', 'Statut') }}</dt><dd>{{ statusLabel(mission.status) }}</dd></div>
          </dl>
          <p v-if="!missionEligible" role="status">{{ t('Confirm that the rider collected the parcel from the merchant and that this relay point is its destination.', 'Vérifiez que le livreur a récupéré le colis chez le commerçant et que ce point relais est la destination prévue.') }}</p>
          <p v-else-if="!availableSlots.length" role="status">{{ t('No storage slots are available at this relay point.', 'Aucun emplacement de stockage disponible dans ce point relais.') }}</p>
          <form v-else class="relay-form" @submit.prevent="deposit">
            <fieldset :disabled="busy || stale || !!pending">
              <label>{{ t('Available storage location', 'Emplacement de stockage libre') }}
                <select v-model="depositSlotId" required>
                  <option value="">{{ t('Choose a slot', 'Choisir un emplacement') }}</option>
                  <option v-for="slot in availableSlots" :key="slot.id" :value="slot.id">{{ slot.lockerCode }}</option>
                </select>
              </label>
              <label class="relay-checkbox"><input v-model="physicalReceipt" type="checkbox" required> {{ t('I confirm SEQUO physically received this parcel at the selected relay point.', 'Je confirme que SEQUO a physiquement réceptionné ce colis au point relais sélectionné.') }}</label>
              <label>{{ t('Reason for receipt', 'Motif de la réception') }}<textarea v-model="receiptReason" required maxlength="1000" rows="2"></textarea></label>
              <button :disabled="!canReviewDeposit">{{ t('Review SEQUO receipt and deposit', 'Vérifier la réception et le dépôt par SEQUO') }}</button>
            </fieldset>
          </form>
        </div>
      </template>
    </section>

    <section v-show="inSiteWorkspace && tab === 'activity'" id="relay-panel-activity" class="relay-panel panel" role="tabpanel" aria-labelledby="relay-tab-activity">
      <header class="relay-panel-heading"><div><h2>{{ t('Activity', 'Activité') }}</h2><p>{{ t('Recorded setup and SEQUO actions for this relay point.', 'Configuration enregistrée et actions de SEQUO pour ce point relais.') }}</p></div></header>
      <p v-if="!selected && !busy" class="relay-empty">{{ t('Choose a relay point to view its activity.', 'Choisissez un point relais pour voir son activité.') }}</p>
      <p v-else-if="selected && !selected.history.length" class="relay-empty">{{ t('No setup history was recorded for this site.', 'Aucun historique de configuration pour ce site.') }}</p>
      <div v-else-if="selected" class="relay-table-wrap">
        <table class="relay-table" :aria-label="t('Relay setup history', 'Historique de configuration du point relais')">
          <thead><tr><th scope="col">{{ t('Event', 'Événement') }}</th><th scope="col">{{ t('Actor', 'Auteur') }}</th><th scope="col">{{ t('When', 'Date') }}</th><th scope="col">{{ t('Reason and changes', 'Motif et modifications') }}</th></tr></thead>
          <tbody>
            <tr v-for="event in selected.history" :key="event.id">
              <th scope="row">{{ activityLabels[event.action] }}</th>
              <td>{{ relayReference(event, 'actorUserId') }}</td>
              <td>{{ formatAdminDateTime(event.createdAt) }}</td>
              <td>
                <p>{{ event.reason }}</p>
                <div v-for="change in activityChanges(event)" :key="change.key">
                  <small>{{ change.label }} · {{ change.value }}</small>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="relay-tools relay-section-tools">
        <button class="text-button" type="button" @click="openControl('relay-fees')">{{ t('Recorded storage fee history →', 'Historique des frais de stockage →') }}</button>
      </div>
    </section>

    <div v-if="$slots.operations && (inSiteWorkspace ? operationsTab === tab : directoryView === 'controls')" id="relay-operational-controls">
      <slot name="operations" :site-id="siteId" :control-ids="siteControlIds" />
    </div>

    <dialog ref="slotDialog" class="relay-slot-dialog" aria-labelledby="relay-slot-dialog-title">
      <header class="relay-panel-heading">
        <div><h2 id="relay-slot-dialog-title">{{ managingSlotId ? t(`Manage ${managingSlot?.lockerCode ?? 'slot'}`, `Gérer ${managingSlot?.lockerCode ?? 'l’emplacement'}`) : t('Add storage slot', 'Ajouter un emplacement de stockage') }}</h2><p>{{ selected?.site.name }}</p></div>
        <button class="icon-button" type="button" :aria-label="t('Close dialog', 'Fermer la fenêtre')" @click="slotDialog?.close()">×</button>
      </header>
      <form class="relay-form" @submit.prevent="submitSlot">
        <label v-if="!managingSlotId">{{ t('Location code', 'Code de l’emplacement') }}<input v-model="slotCode" maxlength="32" required :disabled="busy || !!pending"></label>
        <p v-else-if="managingSlot">{{ t('Current status:', 'Statut actuel :') }} {{ slotStatus[managingSlot.status] }}</p>
        <label>{{ t('Reason for the next action', 'Motif de la prochaine action') }}<textarea v-model="slotReason" required maxlength="1000" rows="3" :disabled="busy || !!pending"></textarea></label>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <div class="relay-tools">
          <button class="secondary" type="button" @click="slotDialog?.close()">{{ t('Cancel', 'Annuler') }}</button>
          <button :disabled="!canWriteSelected || !slotReason.trim() || Boolean(managingSlotId && (!managingSlot || managingSlot.status === 'OCCUPIED'))">{{ !managingSlotId ? t('Review new location', 'Vérifier le nouvel emplacement') : managingSlot?.status === 'MAINTENANCE' ? t('Review return to available', 'Vérifier la remise en disponibilité') : t('Review maintenance', 'Vérifier la mise en maintenance') }}</button>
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
