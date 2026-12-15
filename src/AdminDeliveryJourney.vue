<script setup lang="ts">
import CopyableReference from './CopyableReference.vue'
import { computed } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { referenceText } from './adminReferences'
import { deliveryJourney, latestEvent, placeText, quotedDeliveryMinutes, recordedTransitMinutes, textValue } from './deliveryJourney'

const props = defineProps<{ record: Record<string, unknown> }>()

const statuses = {
  CREATED: ['Awaiting dispatch', 'En attente d’affectation'],
  OFFERED_TO_COURIER: ['Offered to the rider', 'Proposée au livreur'],
  ACCEPTED_BY_COURIER: ['Rider accepted', 'Acceptée par le livreur'],
  PICKED_UP_FROM_SELLER: ['In transit', 'En cours d’acheminement'],
  DEPOSITED_AT_RELAY: ['Ready for collection', 'Prêt pour le retrait'],
  RELEASED_BY_RELAY: ['Collected at relay point', 'Retiré au point relais'],
  DELIVERED_TO_CUSTOMER: ['Delivered', 'Livrée'],
  HANDED_TO_SEQUO: ['Received by Sequo', 'Reçu par Sequo'],
  PROBLEM_REPORTED: ['Delivery problem reported', 'Problème de livraison signalé'],
  CANCELLED: ['Delivery cancelled', 'Livraison annulée'],
  COLLECTED_FROM_RELAY: ['Collected for onward delivery', 'Collecté pour poursuite de la livraison'],
  RETURNED_TO_MERCHANT: ['Returned to the merchant', 'Renvoyé au commerçant'],
} as const

const eventLabels: Record<string, readonly [string, string]> = {
  CREATED: ['Delivery created', 'Livraison créée'],
  ASSIGNED: ['Rider assigned', 'Livreur affecté'],
  OFFERED: ['Offered to the rider', 'Livraison proposée au livreur'],
  ACCEPTED: ['Rider accepted', 'Livraison acceptée par le livreur'],
  PICKED_UP: ['Parcel picked up', 'Colis récupéré'],
  REROUTED_TO_RELAY: ['Rerouted to a relay point', 'Redirigé vers un point relais'],
  RECEIVED_AT_RELAY: ['Arrived at the relay point', 'Arrivé au point relais'],
  COLLECTED_AT_RELAY: ['Customer collected the parcel', 'Colis retiré par le client'],
  COLLECTED_FROM_RELAY: ['Collected for onward delivery', 'Collecté pour poursuite de la livraison'],
  RECEIVED_BY_SEQUO: ['Handed over to Sequo', 'Remis à Sequo'],
  DELIVERED: ['Delivered to the customer', 'Remis au client'],
  PROBLEM_REPORTED: ['Problem reported', 'Problème signalé'],
  PROBLEM_RESOLVED: ['Problem resolved', 'Problème résolu'],
  CANCELLED: ['Delivery cancelled', 'Livraison annulée'],
  RETURNED_TO_MERCHANT: ['Returned to the merchant', 'Renvoyé au commerçant'],
}

const formatters = computed(() => {
  const locale = t('en-GB', 'fr-FR')
  return {
    date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
    time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }),
    shortTime: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }),
    number: new Intl.NumberFormat(locale),
  }
})
const journey = computed(() => deliveryJourney(props.record))
const relay = computed(() => props.record.destinationType === 'RELAY_POINT')
const consolidation = computed(() => props.record.destinationType === 'SEQUO_CONSOLIDATION')
const state = computed(() => {
  const missionState = textValue(props.record.status) ?? ''
  if (relay.value && (missionState === 'DEPOSITED_AT_RELAY' || missionState === 'CANCELLED')) {
    const custodyExit = latestEvent(journey.value.events, 'COLLECTED_FROM_RELAY', 'RETURNED_TO_MERCHANT')
    if (custodyExit && (missionState === 'DEPOSITED_AT_RELAY' || custodyExit.kind === 'RETURNED_TO_MERCHANT')) return custodyExit.kind
  }
  return missionState
})
const arrived = computed(() => ['RELEASED_BY_RELAY', 'DELIVERED_TO_CUSTOMER', 'HANDED_TO_SEQUO', 'COLLECTED_FROM_RELAY'].includes(state.value))
const interrupted = computed(() => ['PROBLEM_REPORTED', 'CANCELLED', 'RETURNED_TO_MERCHANT'].includes(state.value))
const statusText = computed(() => {
  const key = state.value as keyof typeof statuses
  if (!Object.hasOwn(statuses, key)) return t('Status unavailable', 'Statut indisponible')
  const [english, french] = statuses[key]
  return t(english, french)
})
const statusTone = computed(() => interrupted.value ? 'alert' : arrived.value ? 'complete' : 'active')
const destinationLabel = computed(() => relay.value ? t('Relay point', 'Point relais')
  : consolidation.value ? t('Sequo consolidation', 'Regroupement Sequo')
  : props.record.destinationType === 'CUSTOMER_ADDRESS' ? t('Customer address', 'Adresse du client')
  : t('Location not recorded', 'Lieu non enregistré'))
const order = computed(() => referenceText(props.record, 'orderId', ''))
const courier = computed(() => referenceText(props.record, 'courierId', ''))
const riderReferenceFallback = computed(() => props.record.courierId || props.record.courierReference
  ? referenceText(props.record, 'courierId') : t('No rider assigned', 'Aucun livreur affecté'))
const quote = computed(() => quotedDeliveryMinutes(props.record))
const elapsed = computed(() => recordedTransitMinutes(journey.value.events))
const next = computed(() => {
  switch (state.value) {
    case 'CREATED': return latestEvent(journey.value.events, 'ASSIGNED') ? t('Offer to the assigned rider', 'Proposer au livreur affecté') : t('Assign a rider', 'Affecter un livreur')
    case 'OFFERED_TO_COURIER': return t('Rider acceptance', 'Acceptation par le livreur')
    case 'ACCEPTED_BY_COURIER': return t('Parcel pickup', 'Collecte du colis')
    case 'PICKED_UP_FROM_SELLER': return relay.value ? t('Relay drop-off', 'Dépôt au point relais')
      : consolidation.value ? t('Handoff to Sequo', 'Remise à Sequo') : t('Customer handoff', 'Remise au client')
    case 'DEPOSITED_AT_RELAY': return t('Customer pickup at the relay', 'Retrait du colis au point relais')
    case 'PROBLEM_REPORTED': return t('Review the reported problem', 'Examiner le problème signalé')
    default: return null
  }
})

type Step = { key: string; label: string; dates: string[] }
const steps = computed(() => {
  const path: Step[] = [
    { key: 'assignment', label: t('Assignment', 'Affectation'), dates: ['ASSIGNED'] },
    { key: 'pickup', label: t('Pickup', 'Collecte'), dates: ['PICKED_UP'] },
  ]
  if (relay.value) path.push({ key: 'relay', label: t('Relay drop-off', 'Dépôt au relais'), dates: ['RECEIVED_AT_RELAY'] })
  path.push({
    key: 'handoff',
    label: state.value === 'COLLECTED_FROM_RELAY' ? t('Onward handoff', 'Remise pour poursuite de la livraison')
      : state.value === 'RETURNED_TO_MERCHANT' ? t('Merchant return', 'Retour au commerçant')
      : relay.value ? t('Customer collection', 'Retrait du client') : t('Handoff', 'Remise'),
    dates: ['DELIVERED', 'COLLECTED_AT_RELAY', 'RECEIVED_BY_SEQUO', 'COLLECTED_FROM_RELAY', 'RETURNED_TO_MERCHANT'],
  })

  const finalIndex = path.length - 1
  const active = ['CREATED', 'OFFERED_TO_COURIER'].includes(state.value) ? 0
    : state.value === 'ACCEPTED_BY_COURIER' ? 1
    : state.value === 'PICKED_UP_FROM_SELLER' ? 2
    : state.value === 'DEPOSITED_AT_RELAY' || arrived.value ? finalIndex
    : -1
  return path.map((step, index) => {
    const at = latestEvent(journey.value.events, ...step.dates)?.at
    const missing = !at && (index < active || (arrived.value && index === finalIndex))
    const current = !at && index === active && !arrived.value
    return { ...step, at, current, tone: at ? 'complete' : current ? 'active' : missing ? 'missing' : 'upcoming' }
  })
})

function eventLabel(kind: string) {
  return Object.hasOwn(eventLabels, kind) ? t(...eventLabels[kind]!) : t('Delivery update', 'Mise à jour de la livraison')
}

function dateLabel(at: string) {
  return formatters.value.date.format(new Date(at))
}

function timeLabel(at: string, precision: 'time' | 'shortTime' = 'time') {
  return formatters.value[precision].format(new Date(at))
}

function duration(minutes: number) {
  if (minutes === 0) return t('Less than 1 min', 'Moins de 1 min')
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  const { number } = formatters.value
  return [
    hours ? `${number.format(hours)} h` : '',
    remainder ? `${number.format(remainder)} min` : '',
  ].filter(Boolean).join(' ')
}
</script>

<template>
  <section class="delivery-journey" :aria-label="t('Delivery journey', 'Parcours de livraison')">
    <div class="journey-overview" :data-tone="statusTone">
      <div class="journey-status">
        <span class="journey-status-icon">
          <AdminIcon :name="interrupted ? 'warning' : arrived ? 'check' : 'local_shipping'" :size="21" />
        </span>
        <div>
          <p>{{ t('Current status', 'Statut actuel') }}</p>
          <h4>{{ statusText }}</h4>
        </div>
      </div>
      <div v-if="next" class="journey-next">
        <p>{{ t('Next step', 'Prochaine étape') }}</p>
        <strong>{{ next }}</strong>
      </div>
      <div v-else-if="elapsed !== null" class="journey-next">
        <p>{{ t('Pickup to handoff', 'De la collecte à la remise') }}</p>
        <strong>{{ duration(elapsed) }}</strong>
      </div>
    </div>

    <ol class="journey-steps" :aria-label="t('Delivery progress', 'Progression de la livraison')">
      <li v-for="step in steps" :key="step.key" :data-tone="step.tone" :aria-current="step.current ? 'step' : undefined">
        <span class="journey-step-dot" aria-hidden="true">
          <AdminIcon v-if="step.at" name="check" :size="12" />
          <span v-else />
        </span>
        <strong>{{ step.label }}</strong>
        <time v-if="step.at" :datetime="step.at">{{ dateLabel(step.at) }} · {{ timeLabel(step.at, 'shortTime') }}</time>
        <span v-else-if="step.tone === 'missing'">{{ t('Time not recorded', 'Heure non enregistrée') }}</span>
        <span v-else-if="step.current">{{ t('Current step', 'Étape actuelle') }}</span>
      </li>
    </ol>

    <div class="journey-body">
      <section class="journey-history">
        <h4>{{ t('Delivery timeline', 'Historique de la livraison') }}</h4>
        <p v-if="!journey.events.length" class="journey-empty">{{ t('No dated events were recorded for this delivery.', 'Aucun événement daté n’a été enregistré pour cette livraison.') }}</p>
        <ol v-else class="journey-timeline">
          <li v-for="(milestone, index) in journey.events" :key="`${milestone.kind}:${milestone.at}:${index}`" :data-event-kind="milestone.kind">
            <time :datetime="milestone.at"><strong>{{ timeLabel(milestone.at) }}</strong><span>{{ dateLabel(milestone.at) }}</span></time>
            <span class="journey-event-dot" aria-hidden="true" />
            <div class="journey-event-copy">
              <strong>{{ eventLabel(milestone.kind) }}</strong>
              <p v-if="milestone.place">{{ placeText(milestone.place) }}</p>
            </div>
          </li>
        </ol>
      </section>

      <aside class="journey-facts" :aria-label="t('Route and references', 'Trajet et références')">
        <h4>{{ t('Route and references', 'Trajet et références') }}</h4>
        <dl class="journey-route">
          <div>
            <dt>{{ t('Pickup location', 'Lieu de collecte') }}</dt>
            <dd>{{ placeText(journey.pickup) || t('Location not recorded', 'Lieu non enregistré') }}</dd>
          </div>
          <div>
            <dt>{{ t('Destination', 'Destination') }}</dt>
            <dd>{{ placeText(journey.destination) || destinationLabel }}</dd>
          </div>
        </dl>
        <dl class="journey-references">
          <div>
            <dt>{{ t('Order reference', 'Référence de commande') }}</dt>
            <dd>
              <CopyableReference plain :reference="order" :label="t('Copy order reference', 'Copier la référence de la commande')">
                <template #empty>{{ referenceText(record, 'orderId') }}</template>
              </CopyableReference>
            </dd>
          </div>
          <div>
            <dt>{{ t('Rider reference', 'Référence du livreur') }}</dt>
            <dd>
              <CopyableReference plain :reference="courier" :label="t('Copy rider reference', 'Copier la référence du livreur')">
                <template #empty>{{ riderReferenceFallback }}</template>
              </CopyableReference>
            </dd>
          </div>
          <div v-if="quote">
            <dt>{{ t('Quoted delivery duration', 'Durée de livraison annoncée') }}</dt>
            <dd>{{ quote.min === quote.max ? duration(quote.min) : `${duration(quote.min)} – ${duration(quote.max)}` }}</dd>
          </div>
        </dl>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.delivery-journey { min-width: 0; margin-bottom: 24px; }
.delivery-journey h4, .delivery-journey p, .delivery-journey dl, .delivery-journey dd { margin: 0; }
.journey-overview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  column-gap: 24px;
  row-gap: 12px;
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-soft);
}
.journey-overview[data-tone="complete"] { --journey-symbol: var(--dispatch-positive, var(--green-dark)); }
.journey-overview[data-tone="alert"] { --journey-symbol: var(--red); }
.journey-status { display: flex; align-items: center; gap: 12px; }
.journey-status-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  border: 1px solid currentColor;
  border-radius: 6px;
  color: var(--journey-symbol, var(--green-dark));
  background: var(--surface);
}
.journey-overview p { margin-bottom: 4px; color: var(--muted); font-size: 0.94em; }
.journey-status h4 { font-size: 1.5em; line-height: 1.2; }
.journey-next strong { color: var(--ink); font-size: 1.125em; }
.journey-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  gap: 0 14px;
  list-style: none;
  padding: 0;
  margin: 16px 0 22px;
}
.journey-steps li {
  --journey-step-color: var(--line-strong);
  display: grid;
  grid-template-columns: 19px minmax(0, 1fr);
  align-content: start;
  align-items: center;
  column-gap: 7px;
  row-gap: 4px;
  min-width: 0;
  padding: 9px 0;
  border-top: 2px solid var(--journey-step-color);
}
.journey-steps li[data-tone="complete"] { --journey-step-color: var(--dispatch-positive, var(--green-dark)); }
.journey-steps li[data-tone="active"] { --journey-step-color: var(--dispatch-focus, var(--green)); }
.journey-step-dot {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  border: 1px solid var(--journey-step-color);
  color: var(--journey-step-color);
}
.journey-step-dot > span { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.journey-steps li > :is(time,span):not(.journey-step-dot) { grid-column: 2; color: var(--muted); font-size: 0.91em; }
.journey-steps li[data-tone="upcoming"] > strong { color: var(--muted); }
.journey-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 29%);
  gap: 26px;
  align-items: start;
}
.journey-body h4 { font-size: 1.15em; line-height: 1.35; }
.journey-history { min-width: 0; }
.journey-empty { padding-top: 12px; color: var(--muted); }
.journey-timeline { margin: 10px 0 0; padding: 0; list-style: none; }
.journey-timeline li {
  display: grid;
  grid-template-columns: minmax(105px, 17%) 19px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
}
.journey-timeline time { display: grid; padding: 11px 0 12px; row-gap: 4px; font-variant-numeric: tabular-nums; }
.journey-timeline time span, .journey-event-copy p { color: var(--muted); }
.journey-event-dot {
  position: relative;
  align-self: stretch;
  display: grid;
  justify-items: center;
}
.journey-event-dot::before { content: ''; position: absolute; inset-block: 0; width: 1px; background: var(--line-strong); }
.journey-event-dot::after {
  content: '';
  z-index: 1;
  width: 8px;
  height: 8px;
  margin-top: 15px;
  border-radius: 50%;
  border: 1px solid var(--dispatch-positive, var(--green-dark));
  background: var(--surface);
}
.journey-timeline li:first-child .journey-event-dot::before { inset-block-start: 16px; }
.journey-timeline li:last-child .journey-event-dot::before { inset-block-end: auto; height: 16px; }
.journey-timeline li:last-child .journey-event-dot::after { background: var(--dispatch-positive, var(--green-dark)); }
.journey-timeline li[data-event-kind="PROBLEM_REPORTED"] .journey-event-dot::after,
.journey-timeline li[data-event-kind="CANCELLED"] .journey-event-dot::after { border-color: var(--red); background: var(--red-soft); }
.journey-event-copy {
  align-self: stretch;
  min-width: 0;
  padding: 11px 0 12px;
  border-bottom: 1px solid var(--line);
  overflow-wrap: anywhere;
}
.journey-event-copy p { margin-top: 4px; }
.journey-facts { padding: 15px 16px; border: 1px solid var(--line); border-radius: 6px; min-width: 0; }
.journey-route, .journey-references { display: grid; gap: 10px; padding-top: 12px; }
.journey-facts .journey-references { margin-top: 13px; border-top: 1px solid var(--line); }
.journey-facts dt { margin-bottom: 4px; color: var(--muted); font-size: 0.93em; }
.journey-facts dd { font-weight: 600; overflow-wrap: anywhere; }
@media (max-width: 840px) {
  .journey-body { grid-template-columns: 1fr; gap: 18px; }
  .journey-route, .journey-references { grid-template-columns: repeat(auto-fit, minmax(min(145px, 100%), 1fr)); }
}
@media (max-width: 520px) {
  .journey-overview { padding: 13px; }
  .journey-timeline li { grid-template-columns: minmax(85px, 30%) 12px minmax(0, 1fr); gap: 7px; }
}
</style>
