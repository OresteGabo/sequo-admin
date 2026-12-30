<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import CooperativeMerchantPicker from './CooperativeMerchantPicker.vue'
import CooperativeCreationSummary from './CooperativeCreationSummary.vue'
import type { AdminControlRequest } from './adminControls'
import { AdminRequestError, displayAdminError } from './adminErrors'
import { t } from './adminLocale'
import { asCooperative, cooperativeCities, type CooperativeMerchant, type CooperativeRecord, type CooperativeRole } from './cooperativeForm'

type CreateBody = {
  name: string
  city: string
  area?: string
  ownerMerchantId: string
  memberMerchantIds: string[]
  idempotencyKey: string
}
type MembershipBody = { merchantIds: string[]; role: CooperativeRole }
type SaveIntent = { mode: 'create'; body: CreateBody } | { mode: 'members'; body: MembershipBody }

const props = defineProps<{
  actorId: string
  request: AdminControlRequest
  cooperative?: CooperativeRecord
}>()
const emit = defineEmits<{ saved: [record: CooperativeRecord]; cancel: [] }>()
const root = '/api/admin/cooperatives'
const otherCityOption = '__other_city__'
const selectionLimit = 50
const creating = computed(() => !props.cooperative)
const name = ref('')
const cityChoice = ref('')
const otherCity = ref('')
const area = ref('')
const selected = ref<CooperativeMerchant[]>([])
const ownerId = ref('')
const lead = computed(() => selected.value.find(merchant => merchant.id === ownerId.value))
const memberCount = computed(() => selected.value.length - (lead.value ? 1 : 0))
const role = ref<CooperativeRole>('MEMBER')
const busy = ref(false)
const pending = ref<SaveIntent>()
const error = ref<(() => string)>()
const cities = ref(cooperativeCities())
const merchantPicker = ref<InstanceType<typeof CooperativeMerchantPicker>>()
const existing = computed(() => props.cooperative?.members.map(member => member.merchantId) ?? [])
const city = computed(() => cityChoice.value === otherCityOption ? otherCity.value.trim() : cityChoice.value)
const ready = computed(() => selected.value.length > 0 &&
  (!creating.value || Boolean(name.value.trim() && city.value && lead.value)))
const storageKey = `sequo_cooperative_pending:${props.actorId}:${props.cooperative?.id ?? 'create'}`
let active = true

watch(selected, merchants => {
  if (creating.value && !merchants.some(merchant => merchant.id === ownerId.value))
    ownerId.value = merchants[0]?.id ?? ''
}, { flush: 'sync' })

function chooseLead(merchant: CooperativeMerchant) {
  if (!creating.value || busy.value || pending.value || ownerId.value === merchant.id) return
  if (!selected.value.some(item => item.id === merchant.id)) {
    if (selected.value.length >= selectionLimit) return
    selected.value = [...selected.value, merchant]
  }
  ownerId.value = merchant.id
}

function updatePending(intent?: SaveIntent) {
  pending.value = intent
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // The form still holds the exact intent until it closes.
  }
}

function recordConfirms(record: CooperativeRecord, intent: SaveIntent): boolean {
  const members = new Map(record.members.map(member => [member.merchantId, member.role]))
  if (intent.mode === 'members') return record.id === props.cooperative?.id &&
    intent.body.merchantIds.every(id => members.get(id) === intent.body.role)
  return record.name === intent.body.name && record.city === intent.body.city &&
    (record.area ?? null) === (intent.body.area ?? null) && members.get(intent.body.ownerMerchantId) === 'OWNER' &&
    intent.body.memberMerchantIds.every(id => members.get(id) === 'MEMBER')
}

async function save(intent: SaveIntent) {
  if (busy.value) return
  busy.value = true
  error.value = undefined
  updatePending(intent)
  try {
    const path = intent.mode === 'create' ? root : `${root}/${encodeURIComponent(props.cooperative!.id)}/members`
    const record = asCooperative(await props.request<unknown>(path, false, 'POST', intent.body))
    if (!active) return
    if (!record || !recordConfirms(record, intent)) {
      error.value = () => t('The response did not confirm the changes. Retry this save to verify it.',
        'La réponse n’a pas confirmé les modifications. Relancez l’enregistrement pour les vérifier.')
      return
    }
    updatePending()
    emit('saved', record)
  } catch (failure) {
    if (!active) return
    const status = failure instanceof AdminRequestError ? failure.status : undefined
    if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429) updatePending()
    error.value = () => displayAdminError(failure,
      t('Could not save this cooperative. Review the selection and try again.',
        'Impossible d’enregistrer cette coopérative. Vérifiez la sélection puis réessayez.'))
  } finally { if (active) busy.value = false }
}

function submit() {
  if (!ready.value || pending.value) return
  const merchantIds = selected.value.map(merchant => merchant.id)
  if (creating.value) {
    void save({
      mode: 'create',
      body: { name: name.value.trim(), city: city.value, ...(area.value.trim() ? { area: area.value.trim() } : {}),
        ownerMerchantId: ownerId.value, memberMerchantIds: merchantIds.filter(id => id !== ownerId.value),
        idempotencyKey: crypto.randomUUID() },
    })
  } else {
    void save({ mode: 'members', body: { merchantIds, role: role.value } })
  }
}

onMounted(async () => {
  try {
    const restored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as SaveIntent | null
    if (restored?.mode === (creating.value ? 'create' : 'members') && restored.body) pending.value = restored
  } catch {
    // A missing or unreadable saved intent leaves the form available.
  }
  if (!creating.value || pending.value) return
  const placeResults = await Promise.allSettled([
    props.request<unknown>(root),
    props.request<unknown>('/api/admin/web/relay-sites'),
  ])
  if (active) cities.value = cooperativeCities(...placeResults.flatMap(result => result.status === 'fulfilled' ? [result.value] : []))
})
onBeforeUnmount(() => { active = false })
defineExpose({ busy, refreshMerchants: () => merchantPicker.value?.refreshQuietly() })
</script>

<template>
  <div class="cooperative-form" :class="{ panel: !creating || pending, 'cooperative-form--create': creating && !pending }">
    <p v-if="error" class="error-text" role="alert">{{ error() }}</p>
    <div v-if="pending" class="cooperative-pending">
      <p role="status">{{ busy ? t('Saving cooperative…', 'Enregistrement de la coopérative…')
        : t('This save still needs confirmation. Retry to check the original changes.', 'Cet enregistrement reste à confirmer. Réessayez pour vérifier les modifications d’origine.') }}</p>
      <button v-if="!busy" type="button" @click="save(pending)">{{ t('Retry save', 'Réessayer l’enregistrement') }}</button>
    </div>
    <form v-else :class="{ 'cooperative-creation-grid': creating }" @submit.prevent="submit">
      <div class="cooperative-form-content">
        <section v-if="creating" class="panel cooperative-details">
          <h2>{{ t('Cooperative details', 'Détails de la coopérative') }}</h2>
          <div class="cooperative-fields">
            <label class="cooperative-name">
              <span>{{ t('Cooperative name', 'Nom de la coopérative') }} <span class="required-mark" aria-hidden="true">*</span></span>
              <input v-model="name" type="text" required maxlength="180"
                :placeholder="t('Enter cooperative name', 'Saisir le nom de la coopérative')" />
            </label>
            <label>
              <span>{{ t('City', 'Ville') }} <span class="required-mark" aria-hidden="true">*</span></span>
              <span class="cooperative-city-field">
                <AdminIcon name="location_on" :size="16" />
                <select v-model="cityChoice" required>
                  <option value="" disabled>{{ t('Choose a city', 'Choisir une ville') }}</option>
                  <option v-for="suggestion in cities" :key="suggestion" :value="suggestion">{{ suggestion }}</option>
                  <option :value="otherCityOption">{{ t('Other city', 'Autre ville') }}</option>
                </select>
              </span>
            </label>
            <label v-if="cityChoice === otherCityOption">
              {{ t('City name', 'Nom de la ville') }}
              <input v-model="otherCity" type="text" maxlength="120" required />
            </label>
            <label>
              {{ t('Neighborhood (optional)', 'Quartier (facultatif)') }}
              <input v-model="area" type="text" maxlength="160" placeholder="Tokoin, Adidogomé" />
            </label>
          </div>
        </section>

        <section class="cooperative-merchant-section" :class="{ panel: creating }" :aria-label="t('Merchants', 'Commerçants')">
          <h2>{{ t('Merchants', 'Commerçants') }}</h2>
          <p v-if="creating" class="subtle">
            {{ t('Choose a lead merchant. You can add other members now or later.',
              'Choisissez un commerçant responsable. Vous pouvez ajouter les autres membres maintenant ou plus tard.') }}
          </p>
          <p v-else class="subtle">{{ t('Select the merchants to add.', 'Sélectionnez les commerçants à ajouter.') }}</p>
          <p v-if="cooperative?.status === 'APPROVED'" class="notice-text">
            {{ t('Adding merchants sends this cooperative back for review.',
              'L’ajout de commerçants remet cette coopérative en attente de validation.') }}
          </p>
          <CooperativeMerchantPicker ref="merchantPicker" v-model="selected" :request="request" :excluded-ids="existing"
            :limit="selectionLimit" :disabled="busy">
            <template v-if="creating" #role="{ merchant, canSelect }">
              <button type="button" class="secondary lead-merchant-action" :class="{ 'is-lead': merchant.id === ownerId }"
                :disabled="!canSelect" :aria-disabled="merchant.id === ownerId"
                :aria-label="merchant.id === ownerId
                  ? t(`Lead merchant ${merchant.name}`, `Commerçant responsable ${merchant.name}`)
                  : t(`Set as lead ${merchant.name}`, `Désigner responsable ${merchant.name}`)"
                @click="chooseLead(merchant)">
                {{ merchant.id === ownerId ? t('Lead merchant', 'Commerçant responsable') : t('Set as lead', 'Désigner responsable') }}
              </button>
            </template>
          </CooperativeMerchantPicker>
          <label v-if="!creating && selected.length" class="membership-role">
            {{ t('Role for selected merchants', 'Rôle des commerçants sélectionnés') }}
            <select v-model="role">
              <option value="MEMBER">{{ t('Member', 'Membre') }}</option>
              <option value="OWNER">{{ t('Lead merchant', 'Commerçant responsable') }}</option>
            </select>
          </label>
          <p class="cooperative-email-note subtle">{{ t(
            'Sequo emails the account owners of newly added merchants when an address is available.',
            'Sequo informe par e-mail les titulaires de compte des commerçants ajoutés lorsqu’une adresse est disponible.',
          ) }}</p>
        </section>
      </div>
      <CooperativeCreationSummary v-if="creating" :name="name.trim()" :city="city" :area="area.trim()" :lead="lead?.name ?? ''"
        :members="memberCount" :ready="ready" @cancel="emit('cancel')" />
      <footer v-else class="cooperative-form-actions">
        <button type="button" class="secondary" @click="emit('cancel')">{{ t('Cancel', 'Annuler') }}</button>
        <button type="submit" :disabled="!ready">{{ t('Confirm merchants', 'Confirmer les commerçants') }}</button>
      </footer>
    </form>
  </div>
</template>

<style scoped>
.cooperative-form { max-width: 54rem; }
.cooperative-form--create { max-width: none; }
.cooperative-creation-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 14px; }
.cooperative-form-content { min-width: 0; }
.cooperative-creation-grid .cooperative-form-content { display: grid; gap: 12px; }
.cooperative-form-content .panel { padding: 14px; border-radius: var(--dispatch-card-radius); box-shadow: var(--dispatch-card-shadow); }
.cooperative-form h2 { margin: 0 0 .45rem; color: var(--ink); font-size: 15px; font-weight: 680; }
.cooperative-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .7rem 10px; }
.cooperative-name { grid-column: 1 / -1; }
.cooperative-fields label, .membership-role { display: grid; align-content: start; gap: .3rem; }
.cooperative-fields :is(input, select) { width: 100%; }
.cooperative-city-field { position: relative; }
.cooperative-city-field > .admin-icon { position: absolute; inset-block-start: 50%; inset-inline-start: 10px; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.cooperative-city-field > select { padding-inline-start: 32px; }
.required-mark { color: #974d46; }
.cooperative-merchant-section p { margin: 0 0 .55rem; }
.cooperative-merchant-section p.cooperative-email-note { margin: .65rem 0 0; font-size: 12px; }
.cooperative-merchant-section .lead-merchant-action { min-height: 28px; padding: 3px 7px; font-size: 11px; }
.cooperative-merchant-section .lead-merchant-action.is-lead {
  border-radius: 999px;
  border-color: transparent;
  background: var(--green-soft);
  color: var(--green);
  cursor: default;
}
.membership-role { width: min(18rem, 100%); margin-top: .75rem; }
.cooperative-form-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: .55rem; margin-top: 1rem; padding-top: .8rem; border-top: 1px solid var(--line); }
@media (min-width: 921px) {
  .cooperative-creation-grid { grid-template-columns: minmax(0, 1fr) clamp(230px, 24vw, 320px); gap: 16px; }
}
@media (max-width: 640px) {
  .cooperative-fields { grid-template-columns: minmax(0, 1fr); }
}
</style>
