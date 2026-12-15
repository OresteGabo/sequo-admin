import { referenceText } from "./adminReferences.ts"
import { formatAdminCode } from './adminControlCopy.ts'
import type { AdminLanguage } from './adminLocale.ts'
import {
  formatPaymentCfa, paymentMode, paymentModeLabel, paymentReconciliationLabel, paymentReconciliationReason,
} from './paymentDisplay.ts'
export type AdminReadSection = 'deliveries' | 'payments' | 'commissions' | 'returns' | 'relay' | 'settings'

type AdminReadGroupCopy = {
  key?: 'merchant-payouts' | 'payment-events'
  title: string
  summary?: string
  policyKey?: string
  policyState?: string
  columns: string[]
  rows: { id: string; cells: string[]; status?: string; details?: { label: string; value: string }[] }[]
}

export type AdminReadGroup = AdminReadGroupCopy & {
  french?: AdminReadGroupCopy
  paymentUpdates?: PaymentProviderUpdate[]
  nextEffectiveAt?: string | null
}

export function localizeAdminReadGroup(group: AdminReadGroup, language: AdminLanguage): AdminReadGroupCopy {
  return language === 'fr' ? group.french ?? group : group
}

const merchantPayoutCandidateStatuses = new Set(['Accrued', 'Eligible', 'Failed'])
export function paymentReportGroups(
  groups: AdminReadGroup[],
  view: 'merchant-payouts' | 'payment-events',
  candidatesOnly = false,
): AdminReadGroup[] {
  function candidateRows(group: AdminReadGroupCopy) {
    return group.rows.filter(row => row.status && merchantPayoutCandidateStatuses.has(row.status))
  }
  return groups.filter(group => group.key === view).map(group =>
    view === 'merchant-payouts' && candidatesOnly
      ? { ...group, rows: candidateRows(group), french: group.french && { ...group.french, rows: candidateRows(group.french) } }
      : group)
}

type AdminReadRequest = <T>(path: string) => Promise<T>

type Deliveries = {
  missions: {
    id: string; deliveryCode: string; orderId: string; courierId: string | null
    deliveryMode: string; destinationType: string; status: string; updatedAt: string
    deliveryOption?: { id: string; etaMinMinutes: number; etaMaxMinutes: number; deliveryFeeCfa: number; zoneId: string } | null
    assignmentWorkforceType?: string | null; subscriberPriority?: boolean; assignmentReason?: string | null
    customerDeliveryFeeCfa?: number; courierFeeCfa?: number; shortfallCfa?: number
  }[]
  merchantSubOrderCounts: Record<string, number>
}
type Payments = {
  merchantPayouts: {
    id: string; merchantId: string; orderId: string; merchantNetCfa: number; status: string
    activeReturnHold: boolean; activeDisputeHold: boolean
    sourceOrderItemId?: string; commissionCfa?: number; platformMarginCfa?: number
    payoutEligibleAt?: string; payoutDueBy?: string
  }[]
  webhookEvents: PaymentProviderUpdate[]
  checkouts?: { checkoutId: string; publicReference?: string; paymentReference: string }[]
}
type PaymentProviderUpdate = {
  id: string
  provider: string
  eventId?: string | null
  checkoutId: string
  checkoutReference?: string
  publicReference?: string
  checkoutPaymentReference?: string
  paymentReference?: string | null
  providerReference?: string | null
  amountCfa: number
  status: string
  receivedAt: string
  reconciliationStatus?: string | null
  reconciliationReason?: string | null
}
type Commissions = {
  defaultRateBps: number
  overrides: { merchantId: string; commissionRateBps: number; reason: string | null; updatedByUserId?: string; updatedAt?: string }[]
}
type Relay = {
  storageFeeAssessmentCount: number
  parcels: {
    id: string; relayPointId: string; lockerId: string | null; orderId: string | null
    returnId: string | null; status: string; depositedAt: string | null
    pickedUpAt?: string | null; collectedAt?: string | null
  }[]
}
type ReturnRow = {
  id: string; orderId: string; status: string; requestedRefundCfa: number
  relayPointId: string | null; updatedAt: string
}
type DeliveryPricing = {
  nextEffectiveAt?: string | null
  active: {
    profile: string; minimumDeliveryFeeCfa: number; extraKmFeeCfa: number
    includedKm: number; effectiveFrom: string | null
  }
}
export type BusinessParameter = {
  reference: number; key: string; label: string; state: string
  effectiveValues: Record<string, string>; source: string; changeAuthority: string
  changeProcedure: string; verification: string; pendingDecision?: string | null
}
export type BusinessParameters = {
  parameters?: BusinessParameter[]; generatedAt?: string
  defaultCommissionRateBps: number; commissionOverrideCount: number
  relayStorageFeeAssessmentCount: number; relayExcludedProductPolicySource: string; returnWindowPolicySource: string
}

const prefix = '/api/admin/web'
type Copy = readonly [english: string, french: string]

function copy(language: AdminLanguage, english: string, french: string) {
  return language === 'fr' ? french : english
}

function localizeGroups(present: (language: AdminLanguage) => AdminReadGroupCopy[]): AdminReadGroup[] {
  const french = present('fr')
  return present('en').map((group, index) => ({ ...group, french: french[index] }))
}

function count(language: AdminLanguage, value: number) {
  return value.toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US')
}

function money(language: AdminLanguage, value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${count(language, value)} CFA` : copy(language, 'Unavailable', 'Indisponible')
}

function rate(language: AdminLanguage, bps: number) {
  return (bps / 10000).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US',
    { style: 'percent', maximumFractionDigits: 2 })
}

function timestamp(language: AdminLanguage, value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-GB') : '—'
}

function reference(language: AdminLanguage, row: unknown, field = 'id') {
  return referenceText(row, field, copy(language, 'Reference unavailable', 'Référence indisponible'))
}

function reportDate(language: AdminLanguage, value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }) : '—'
}

function reportDetails(entries: [label: string, value: string | null | undefined][]) {
  return entries.flatMap(([label, value]) => value && value !== '—' ? [{ label, value }] : [])
}

function displayCode(language: AdminLanguage, value?: string | null) {
  return value ? formatAdminCode(value, language) : copy(language, 'Unavailable', 'Indisponible')
}

function quantity(language: AdminLanguage, amount: number, unit: 'day' | 'hour' | 'minute' | 'second') {
  return amount.toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US', { style: 'unit', unit, unitDisplay: 'long' })
}

function scalar(language: AdminLanguage, input: string): string | undefined {
  const value = input.trim()
  const bps = /^(\d+)(?:[–-](\d+))? basis points$/.exec(value)
  if (bps?.[1]) return bps[2] ? `${rate(language, Number(bps[1]))}–${rate(language, Number(bps[2]))}` : rate(language, Number(bps[1]))
  const unit = /^(\d+) (CFA|km|hours|days)$/.exec(value)
  if (unit?.[1] && unit[2]) {
    const number = Number(unit[1])
    if (unit[2] === 'hours' || unit[2] === 'days') return quantity(language, number, unit[2] === 'hours' ? 'hour' : 'day')
    return `${count(language, number)} ${unit[2]}`
  }
  if (/^\d+$/.test(value)) return count(language, Number(value))
  if (value === 'true') return copy(language, 'Yes', 'Oui')
  if (value === 'false') return copy(language, 'No', 'Non')
  if (value === 'Built-in fallback') return copy(language, 'Default rate', 'Tarif par défaut')
  if (value === 'No policy expiry configured') return copy(language, 'No expiry set', 'Aucune expiration définie')
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return timestamp(language, value)
}

function duration(language: AdminLanguage, input: string): string | undefined {
  const match = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?\b/.exec(input)
  if (!match || match.slice(1).every(part => !part)) return undefined
  let hours = Number(match[2] ?? 0)
  const days = Number(match[1] ?? 0) + Math.floor(hours / 24)
  hours %= 24
  const amounts = [days, hours, Number(match[3] ?? 0), Number(match[4] ?? 0)]
  const units = ['day', 'hour', 'minute', 'second'] as const
  const parts = units.flatMap((unit, index) => amounts[index] ? [quantity(language, amounts[index]!, unit)] : [])
  return parts.join(' ') || quantity(language, 0, 'second')
}

export function subscriptionPlanSummary(language: AdminLanguage, input?: string): string {
  const plan = /^(INACTIVE|PENDING_APPROVAL|APPROVED_ACTIVE); configured discount (\d+)%; monthly price (\d+) CFA; monthly discount cap (\d+ CFA|none); loyalty (\d+)% after (\d+) months/.exec(input ?? '')
  if (!plan) return ''
  const [, state, discount, monthlyPrice, cap, loyalty, months] = plan
  const states: Record<string, Copy> = {
    INACTIVE: ['Inactive', 'Inactive'],
    PENDING_APPROVAL: ['Awaiting approval', 'En attente d’approbation'],
    APPROVED_ACTIVE: ['Active and approved', 'Active et approuvée'],
  }
  const stateLabel = states[state!]!
  const capValue = cap === 'none' ? copy(language, 'No cap', 'Aucun plafond') : money(language, Number.parseInt(cap!, 10))
  return [
    copy(language, ...stateLabel),
    copy(language, `Discount ${rate(language, Number(discount) * 100)}`, `Réduction de ${rate(language, Number(discount) * 100)}`),
    `${money(language, Number(monthlyPrice))}${copy(language, ' per month', ' par mois')}`,
    copy(language, `Monthly cap: ${capValue}`, `Plafond mensuel : ${capValue}`),
    Number(loyalty) && Number(months)
      ? copy(language,
        `Loyalty discount of ${rate(language, Number(loyalty) * 100)} after ${months} consecutive paid months`,
        `Réduction fidélité de ${rate(language, Number(loyalty) * 100)} après ${months} mois payés sans interruption`)
      : copy(language, 'No loyalty discount', 'Aucune réduction fidélité'),
  ].join(' · ')
}

export const planEligibility: Copy = [
  'Discounts apply to current, approved subscriptions once payment is verified.',
  'La réduction s’applique aux abonnements en cours et approuvés après vérification du paiement.',
]

const policyStateLabels: Record<string, Copy> = {
  CONTRACT_DEFAULT: ['Contract default', 'Valeur prévue au contrat'],
  CONFIGURED: ['Configured', 'Configuré'],
  PENDING_APPROVAL: ['Awaiting approval', 'En attente d’approbation'],
  PENDING_DECISION: ['Awaiting decision', 'Décision en attente'],
  PREPARED_ONLY: ['Inactive', 'Inactif'],
}

const priceProfiles: Record<string, Copy> = {
  DEFAULT: ['Default rate', 'Tarif par défaut'],
  ENVIRONMENT_DEFAULT: ['Default rate', 'Tarif par défaut'],
  BUILT_IN_FALLBACK: ['Default rate', 'Tarif par défaut'],
  SEQUO_APPROVED: ['Approved by Sequo', 'Approuvé par Sequo'],
  LOCAL_FIXTURE_ONLY: ['Test rate', 'Tarif de test'],
}

function priceProfile(language: AdminLanguage, profile: string) {
  const key = profile?.toUpperCase() ?? ''
  const named = Object.hasOwn(priceProfiles, key) ? priceProfiles[key] : undefined
  return named ? copy(language, ...named) : copy(language, 'Current rate', 'Tarif actuel')
}

const policyNames: Record<string, Copy> = {
  'minimum-delivery-price': ['Minimum delivery fee', 'Tarif minimum de livraison'],
  'extra-kilometer-price': ['Price per extra kilometre', 'Prix par kilomètre supplémentaire'],
  'merchant-commissions': ['Merchant commissions', 'Commissions des commerçants'],
  'subscriber-discounts': ['Subscription discounts', 'Réductions d’abonnement'],
  'referral-credits': ['Referral credits', 'Crédits de parrainage'],
  'bargaining-attempts': ['Offer limits', 'Limites d’offres'],
  'bargaining-price-lock': ['Accepted offer validity', 'Durée de validité du prix accepté'],
  'return-window': ['Return request deadline', 'Délai pour demander un retour'],
  'relay-custody': ['Relay storage deadlines and fees', 'Délais et frais de stockage en point relais'],
  'excluded-product-categories': ['Relay and return exclusions', 'Exclusions en point relais et pour les retours'],
}

function policyGroup(language: AdminLanguage, parameter: BusinessParameter): AdminReadGroupCopy {
  const { key, effectiveValues: values } = parameter
  const t = (english: string, french: string) => copy(language, english, french)
  const titles = Object.hasOwn(policyNames, key) ? policyNames[key] : undefined
  const state = Object.hasOwn(policyStateLabels, parameter.state) ? policyStateLabels[parameter.state] : undefined
  const group: AdminReadGroupCopy = {
    title: titles ? t(...titles) : t('Other business rule', 'Autre règle opérationnelle'),
    policyKey: key,
    policyState: state ? t(...state) : t('Status unavailable', 'Statut indisponible'),
    columns: [t('Rule', 'Règle'), t('Current value', 'Valeur actuelle'), t('Status', 'Statut')],
    rows: [],
  }

  function add(name: string, label: string, value: string | undefined) {
    if (value) group.rows.push({ id: `${key}:${name}`, cells: [label, value, ''] })
  }

  function field(name: string, en: string, fr: string) {
    if (values[name] !== undefined) add(name, t(en, fr), scalar(language, values[name]) ?? t('Unavailable', 'Indisponible'))
  }

  switch (key) {
    case 'minimum-delivery-price':
      field('Minimum delivery charge', 'Minimum delivery fee', 'Tarif minimum de livraison')
      field('Included distance', 'Included distance', 'Distance comprise')
      if (values['Active profile']) add('Active profile', t('Rate in use', 'Tarif en vigueur'), priceProfile(language, values['Active profile']))
      field('Effective from', 'Effective from', 'En vigueur depuis')
      break
    case 'extra-kilometer-price': {
      field('Additional kilometer charge', 'Per extra kilometre', 'Par kilomètre supplémentaire')
      const boundary = /above (\d+) km\./.exec(values.Rounding ?? '')?.[1]
      if (boundary) add('Rounding', t('When it applies', 'Quand le tarif s’applique'),
        t(`Beyond ${boundary} km. Distance rounds up to the next kilometre.`, `Au-delà de ${boundary} km. La distance est arrondie au kilomètre supérieur.`))
      break
    }
    case 'merchant-commissions':
      field('Runtime default', 'Standard rate', 'Taux standard')
      field('Allowed range', 'Allowed range', 'Plage autorisée')
      field('Persisted overrides', 'Merchants with a custom rate', 'Commerçants avec un taux personnalisé')
      if (values.Precedence) add('Precedence', t('Rate applied to orders', 'Taux appliqué aux commandes'),
        t('A merchant’s custom rate applies to new orders. Past orders keep their original rate.', 'Le taux personnalisé du commerçant s’applique aux nouvelles commandes. Les anciennes commandes gardent leur taux.'))
      break
    case 'subscriber-discounts': {
      field('Approved active plans', 'Active approved plans', 'Offres actives approuvées')
      field('Active plans awaiting approval', 'Active plans awaiting approval', 'Offres actives en attente d’approbation')
      if (values['Customer eligibility']) add('Customer eligibility', t('When discounts apply', 'Quand la réduction s’applique'), t(...planEligibility))
      let planNumber = 0
      for (const [name, value] of Object.entries(values)) {
        if (name.startsWith('Plan ') && name !== 'Plan configuration') {
          planNumber++
          add(name, t(`Plan ${planNumber}`, `Offre ${planNumber}`), subscriptionPlanSummary(language, value) || t('Details unavailable', 'Détails indisponibles'))
        }
      }
      if (values['Plan configuration']) add('Plan configuration', t('Plans', 'Offres'), t('No subscription plans configured.', 'Aucune offre d’abonnement configurée.'))
      if (parameter.pendingDecision) group.summary = t('Sequo must approve discounts, caps and loyalty terms before they can apply.', 'Sequo doit approuver les réductions, plafonds et avantages fidélité avant leur application.')
      break
    }
    case 'referral-credits':
      field('Effective new award', 'Credit currently granted', 'Crédit actuellement accordé')
      field('Configured new award', 'Configured credit', 'Crédit prévu')
      field('New award policy enabled', 'New credits enabled', 'Attribution de nouveaux crédits activée')
      field('Award expiry', 'Credit expiry', 'Expiration du crédit')
      if (values['Existing credits']) add('Existing credits', t('Existing credits', 'Crédits existants'), t(
        'Approved credits can reduce delivery fees until their balance runs out or they expire.',
        'Les crédits approuvés réduisent les frais de livraison tant que le solde est disponible et le crédit valable.'))
      if (values.Usage) add('Usage', t('When credit is used', 'Quand le crédit est utilisé'), t(
        'Credit is held at checkout and applied once payment is verified.',
        'Le crédit est réservé à la commande et déduit après vérification du paiement.'))
      if (parameter.pendingDecision) group.summary = t('New credits require a positive amount and written approval.', 'Un montant positif et une approbation écrite sont requis pour accorder de nouveaux crédits.')
      break
    case 'bargaining-attempts':
      field('Customer attempts', 'Customer offers', 'Offres du client')
      field('Merchant counteroffers', 'Merchant counteroffers', 'Contre-offres du commerçant')
      if (values.Scope) add('Scope', t('How limits apply', 'Application des limites'), t(
        'The limit applies to the same customer, merchant and product, even in a new conversation.',
        'La limite vaut pour le même client, le même commerçant et le même produit, même dans une nouvelle conversation.'))
      break
    case 'bargaining-price-lock':
      field('New accepted-price lock', 'Validity for new accepted prices', 'Durée de validité des nouveaux prix acceptés')
      if (values['Validity boundary']) add('Validity boundary', t('Expiry', 'Échéance'), t('The price expires at the time shown.', 'Le prix expire à l’heure indiquée.'))
      if (values['Existing agreements']) add('Existing agreements', t('Existing agreements', 'Accords existants'), t('Existing agreements keep their expiry.', 'Les accords existants gardent leur échéance.'))
      break
    case 'return-window':
      field('Current request window', 'Time to request a return', 'Délai pour demander un retour')
      if (values.Boundary) add('Boundary', t('When the deadline applies', 'Calcul de l’échéance'), t(
        'The window begins at the recorded handoff. Requests made at the deadline are accepted.',
        'Le délai commence à la remise enregistrée. Les demandes faites à l’échéance sont acceptées.'))
      break
    case 'relay-custody': {
      const fees = duration(language, values['New deposit fee threshold'] ?? '')
      const review = duration(language, values['Review threshold'] ?? '')
      if (fees) add('New deposit fee threshold', t('Fees may begin', 'Début possible des frais'), t(`More than ${fees} after deposit`, `Plus de ${fees} après le dépôt`))
      if (review) add('Review threshold', t('Review due', 'Examen à effectuer'), t(`${review} after deposit`, `${review} après le dépôt`))
      if (values['Daily tariff']) add('Daily tariff', t('Standard daily fee', 'Tarif journalier standard'), t(
        'No standard rate. Staff can assess fees at an approved daily rate. Earlier assessments keep their rates.',
        'Aucun tarif standard. Le personnel peut appliquer un tarif journalier approuvé. Les frais déjà calculés gardent leur tarif.'))
      field('Review scheduler enabled', 'Automatic flag for review', 'Signalement automatique pour examen')
      if (values.Disposition) add('Disposition', t('Parcel decision', 'Décision sur le colis'), t(
        'An authorized operator decides what happens to the parcel.',
        'Un opérateur autorisé décide de la suite à donner au colis.'))
      if (values['Legacy fee starts']) add('Legacy fee starts', t('Parcels with no fee start date', 'Colis sans date de début des frais'), t(
        'Approval is required before charging fees for these parcels.', 'Une approbation est requise avant d’appliquer des frais à ces colis.'))
      if (parameter.pendingDecision) group.summary = t('Sequo must approve the tariff and its application to parcels already in storage.',
        'Sequo doit approuver le tarif et son application aux colis déjà stockés.')
      break
    }
    case 'excluded-product-categories': {
      const modes: Record<string, Copy> = {
        PENDING: ['Location awaiting decision', 'Lieu de retour à confirmer'],
        SELLER_MANAGED: ['Managed by the merchant', 'Retour géré par le commerçant'],
        RELAY: ['At a relay point', 'En point relais'],
      }
      for (const [name, label] of [
        ['Relay exclusions', t('Excluded from relay service', 'Exclus du service en point relais')],
        ['Additional configured return exclusions', t('Additional return exclusions', 'Exclusions de retour supplémentaires')],
      ] as const) {
        const excluded = values[name]
        if (excluded !== undefined) add(name, label, excluded && !excluded.startsWith('None configured')
          ? excluded.split(',').map(category => displayCode(language, category.trim())).join(', ')
          : t('None configured', 'Aucune exclusion définie'))
      }
      const mode = values['Click and collect return routing']
      if (mode && Object.hasOwn(modes, mode)) add('Click and collect return routing', t('Return location for pickup orders', 'Lieu de retour des commandes retirées'), t(...modes[mode]!))
      break
    }
  }
  if (!group.summary && parameter.pendingDecision) group.summary = t('A decision is still needed.', 'Une décision reste à prendre.')
  return group
}

export function businessPolicyGroup(parameter: BusinessParameter): AdminReadGroup {
  return { ...policyGroup('en', parameter), french: policyGroup('fr', parameter) }
}

const assignmentReasons: Record<string, Copy> = {
  'Subscriber order assigned to salaried Sequo delivery capacity.': [
    'Subscriber order assigned to a Sequo employee', 'Commande d’un abonné affectée à un salarié Sequo',
  ],
  'Programmed consolidation assigned to Sequo delivery capacity.': [
    'Scheduled group assigned to a Sequo rider', 'Regroupement programmé affecté à un livreur Sequo',
  ],
  'Express delivery assigned to a freelance moto courier.': [
    'Express delivery assigned to an independent motorcycle rider', 'Livraison express affectée à un livreur indépendant à moto',
  ],
  'Assigned to available freelancer capacity.': [
    'Assigned to an available independent rider', 'Affectée à un livreur indépendant disponible',
  ],
  'Assigned to available Sequo delivery capacity.': ['Assigned to an available Sequo rider', 'Affectée à un livreur Sequo disponible'],
}
export function paymentUpdateSummary(event: PaymentProviderUpdate, language: AdminLanguage) {
  const checkoutMode = paymentMode(event.checkoutPaymentReference)
  const reportedMode = event.checkoutPaymentReference === undefined ? paymentMode(event.paymentReference) : undefined
  return {
    checkoutReference: referenceText(event, 'checkoutId', ''),
    provider: displayCode(language, event.provider),
    amount: Number.isFinite(event.amountCfa)
      ? formatPaymentCfa(event.amountCfa, language)
      : copy(language, 'Unavailable', 'Indisponible'),
    mode: checkoutMode ? paymentModeLabel(checkoutMode, language)
      : reportedMode === 'sandbox' ? copy(language, 'Sandbox reference on this update', 'Référence d’environnement de test dans cette mise à jour')
        : reportedMode === 'test' ? copy(language, 'Test reference on this update', 'Référence de test dans cette mise à jour') : '',
    providerStatus: displayCode(language, event.status),
    orderUpdate: paymentReconciliationLabel(event.reconciliationStatus, language),
    reason: event.reconciliationReason ? paymentReconciliationReason(event.reconciliationReason, language) : '',
    receivedAt: timestamp(language, event.receivedAt),
  }
}

function assignmentNote(language: AdminLanguage, note?: string | null) {
  const translated = note && Object.hasOwn(assignmentReasons, note) ? assignmentReasons[note] : undefined
  return translated ? copy(language, ...translated) : note
}

export async function readAdminSection(section: AdminReadSection, request: AdminReadRequest): Promise<AdminReadGroup[]> {
  switch (section) {
    case 'deliveries': {
      const data = await request<Deliveries>(`${prefix}/deliveries`)
      return localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        const rider = (mission: Deliveries['missions'][number]) =>
          mission.courierId ? reference(language, mission, 'courierId') : t('Unassigned', 'Sans livreur')
        const workforce = (mission: Deliveries['missions'][number]) =>
          mission.assignmentWorkforceType ? displayCode(language, mission.assignmentWorkforceType) : '—'
        return [{
          title: t('Delivery missions', 'Livraisons'),
          columns: [
            t('Delivery', 'Livraison'), t('Order', 'Commande'), t('Rider', 'Livreur'),
            t('Service', 'Service'), t('Status', 'État'), t('Updated', 'Mis à jour'),
          ],
          rows: data.missions.map(mission => ({
            id: mission.id,
            cells: [
              reference(language, mission), reference(language, mission, 'orderId'), rider(mission),
              displayCode(language, mission.deliveryOption?.id ?? mission.deliveryMode),
              displayCode(language, mission.status), reportDate(language, mission.updatedAt),
            ],
            details: reportDetails([
              [t('Destination', 'Destination'), displayCode(language, mission.destinationType)],
              [t('Employment type', 'Statut professionnel'), workforce(mission)],
              [t('Subscriber priority', 'Priorité abonné'), mission.subscriberPriority ? t('Yes', 'Oui') : undefined],
              [t('Estimated delivery time', 'Délai de livraison estimé'),
                mission.deliveryOption ? `${mission.deliveryOption.etaMinMinutes}–${mission.deliveryOption.etaMaxMinutes} min` : undefined],
              [t('Quoted delivery fee', 'Tarif de livraison annoncé'),
                mission.deliveryOption ? money(language, mission.deliveryOption.deliveryFeeCfa) : undefined],
              [t('Assignment reason', 'Motif de l’affectation'), assignmentNote(language, mission.assignmentReason)],
            ]),
          })),
        }, {
          title: t('Recorded delivery amounts', 'Montants de livraison enregistrés'),
          summary: t('The rider amount here is an estimate. See Finance records for amounts owed and payment status.',
            'Le montant du livreur est estimatif. Consultez les dossiers financiers pour les montants dus et leur état de paiement.'),
          columns: [
            t('Delivery', 'Livraison'), t('Customer fee', 'Frais client'), t('Rider estimate', 'Estimation livreur'),
            t('Sequo contribution', 'Participation Sequo'),
          ],
          rows: data.missions.map(mission => ({
            id: mission.id,
            cells: [reference(language, mission), money(language, mission.customerDeliveryFeeCfa),
              money(language, mission.courierFeeCfa), money(language, mission.shortfallCfa)],
            details: reportDetails([
              [t('Order', 'Commande'), referenceText(mission, 'orderId', '')],
              [t('Rider', 'Livreur'), rider(mission)],
              [t('Employment type', 'Statut professionnel'), workforce(mission)],
            ]),
          })),
        }, {
          title: t('Merchant preparation', 'Préparation par les commerçants'),
          columns: [t('Status', 'État'), t('Merchant orders', 'Commandes commerçants')],
          rows: Object.entries(data.merchantSubOrderCounts).map(([status, total]) => ({
            id: status, cells: [displayCode(language, status), count(language, total)],
          })),
        }]
      })
    }
    case 'payments': {
      const data = await request<Payments>(`${prefix}/payments`)
      const checkouts = new Map(data.checkouts?.map(checkout => [checkout.checkoutId, checkout]))
      const paymentUpdates = data.webhookEvents.map(event => {
        const checkout = checkouts.get(event.checkoutId)
        return checkout ? {
          ...event,
          publicReference: checkout.publicReference,
          checkoutPaymentReference: checkout.paymentReference,
        } : event
      })
      return localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        return [{
          key: 'merchant-payouts',
          title: t('Merchant payouts', 'Versements aux commerçants'),
          summary: t('View amounts due and payments on hold. Check the transfer status to confirm payment.',
            'Consultez les montants dus et les versements suspendus. Vérifiez l’état du versement pour confirmer le paiement.'),
          columns: [
            t('Merchant', 'Commerçant'), t('Order', 'Commande'), t('Net amount', 'Montant net'),
            t('Payout status', 'État du versement'), t('Due by', 'À verser avant le'),
          ],
          rows: data.merchantPayouts.map(payout => ({
            id: payout.id,
            status: payout.status,
            cells: [
              reference(language, payout, 'merchantId'), reference(language, payout, 'orderId'),
              money(language, payout.merchantNetCfa),
              payout.status === 'Paid' ? t('Recorded as paid', 'Enregistré comme payé') : displayCode(language, payout.status),
              reportDate(language, payout.payoutDueBy),
            ],
            details: reportDetails([
              [t('Merchant order', 'Commande commerçant'), referenceText(payout, 'sourceOrderItemId', '')],
              [t('Commission', 'Commission'), money(language, payout.commissionCfa)],
              [t('Margin', 'Marge'), money(language, payout.platformMarginCfa)],
              [t('Hold for return', 'Suspension pour retour'), payout.activeReturnHold ? t('Active', 'Active') : undefined],
              [t('Hold for dispute', 'Suspension pour litige'), payout.activeDisputeHold ? t('Active', 'Active') : undefined],
              [t('Eligible from', 'Éligible à partir du'), reportDate(language, payout.payoutEligibleAt)],
            ]),
          })),
        }, {
          key: 'payment-events',
          title: t('Payment provider updates', 'Mises à jour du prestataire de paiement'),
          summary: t('Open the payment session to check whether the order was recorded.',
            'Ouvrez la session de paiement pour vérifier si la commande a été enregistrée.'),
          columns: [
            t('Payment session', 'Session de paiement'), t('Provider', 'Prestataire'), t('Amount', 'Montant'),
            t('Payment status', 'État du paiement'), t('Order update', 'Mise à jour de la commande'), t('Received', 'Reçu le'),
            t('Payment type', 'Type de paiement'),
          ],
          rows: paymentUpdates.map(event => {
            const update = paymentUpdateSummary(event, language)
            return {
              id: event.id,
              cells: [
                update.checkoutReference || t('Reference unavailable', 'Référence indisponible'),
                update.provider, update.amount, update.providerStatus, update.orderUpdate, update.receivedAt, update.mode || '—',
              ],
              details: reportDetails([[t('Reason', 'Motif'), update.reason]]),
            }
          }),
        }]
      }).map(group => group.key === 'payment-events' ? { ...group, paymentUpdates } : group)
    }
    case 'commissions': {
      const data = await request<Commissions>(`${prefix}/commissions`)
      return localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        const standard = rate(language, data.defaultRateBps)
        return [{
          title: t('Custom merchant commission rates', 'Taux de commission personnalisés'),
          summary: t(`Standard commission ${standard}. See Finance records for the rate applied to a past order.`,
            `Taux standard ${standard}. Consultez les dossiers financiers pour retrouver le taux d’une commande passée.`),
          columns: [t('Merchant', 'Commerçant'), t('Current rate', 'Taux actuel'), t('Updated', 'Mis à jour')],
          rows: data.overrides.map(item => ({
            id: item.merchantId,
            cells: [reference(language, item, 'merchantId'), rate(language, item.commissionRateBps), reportDate(language, item.updatedAt)],
            details: reportDetails([
              [t('Reason', 'Motif'), item.reason],
              [t('Changed by', 'Modifié par'), referenceText(item, 'updatedByUserId', '')],
            ]),
          })),
        }]
      })
    }
    case 'returns': {
      const data = await request<ReturnRow[]>(`${prefix}/returns`)
      return localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        return [{
          title: t('Return requests', 'Demandes de retour'),
          columns: [
            t('Return', 'Retour'), t('Order', 'Commande'), t('Status', 'État'),
            t('Requested refund', 'Remboursement demandé'), t('Updated', 'Mis à jour'),
          ],
          rows: data.map(item => ({
            id: item.id,
            cells: [
              reference(language, item), reference(language, item, 'orderId'), displayCode(language, item.status),
              money(language, item.requestedRefundCfa), reportDate(language, item.updatedAt),
            ],
            details: reportDetails([[t('Relay point', 'Point relais'), referenceText(item, 'relayPointId', '')]]),
          })),
        }]
      })
    }
    case 'relay': {
      const data = await request<Relay>(`${prefix}/relay`)
      return localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        const total = count(language, data.storageFeeAssessmentCount)
        const collectionLabels: Record<string, Copy> = {
          CollectedBySequo: ['Collected by Sequo', 'Collecté par Sequo'],
          CollectedByCourier: ['Collected by the rider', 'Collecté par le livreur'],
          ReturnedToSeller: ['Returned to merchant', 'Retourné au commerçant'],
        }
        return [{
          title: t('Relay parcels', 'Colis en point relais'),
          summary: t(`Storage fees assessed: ${total}`, `Frais de stockage calculés : ${total}`),
          columns: [t('Parcel', 'Colis'), t('Relay point', 'Point relais'), t('Status', 'État'), t('Deposited', 'Déposé le')],
          rows: data.parcels.map(parcel => ({
            id: parcel.id,
            cells: [
              reference(language, parcel), reference(language, parcel, 'relayPointId'),
              displayCode(language, parcel.status), reportDate(language, parcel.depositedAt),
            ],
            details: reportDetails([
              [t('Order', 'Commande'), referenceText(parcel, 'orderId', '')],
              [t('Return', 'Retour'), referenceText(parcel, 'returnId', '')],
              [t('Locker', 'Casier'), referenceText(parcel, 'lockerId', '')],
              [t('Customer collection', 'Retrait par le client'), reportDate(language, parcel.pickedUpAt)],
              [Object.hasOwn(collectionLabels, parcel.status) ? t(...collectionLabels[parcel.status]!)
                : t('Left the relay point', 'Sortie du point relais'), reportDate(language, parcel.collectedAt)],
            ]),
          })),
        }]
      })
    }
    case 'settings': {
      const [{ active, nextEffectiveAt }, parameters] = await Promise.all([
        request<DeliveryPricing>(`${prefix}/delivery-pricing`),
        request<BusinessParameters>(`${prefix}/business-parameters`),
      ])
      const groups = localizeGroups(language => {
        const t = (en: string, fr: string) => copy(language, en, fr)
        return [{
          title: t('Delivery pricing', 'Tarifs de livraison'), columns: [t('Setting', 'Paramètre'), t('Value', 'Valeur'), t('Rate type', 'Type de tarif')],
          rows: ([
            ['minimum-delivery-price', t('Minimum delivery fee', 'Tarif minimum de livraison'), money(language, active.minimumDeliveryFeeCfa)],
            ['extra-kilometer-price', t('Price per extra kilometre', 'Prix par kilomètre supplémentaire'), money(language, active.extraKmFeeCfa)],
            ['included-distance', t('Included distance', 'Distance comprise'), `${count(language, active.includedKm)} km`],
            ['effective-from', t('Effective from', 'En vigueur depuis'), timestamp(language, active.effectiveFrom)],
          ] satisfies [string, string, string][]).map(([id, name, value]) => ({ id, cells: [name, value, priceProfile(language, active.profile)] })),
        }, {
          title: t('Business rules', 'Règles opérationnelles'), columns: [t('Setting', 'Paramètre'), t('Value', 'Valeur'), t('Area', 'Domaine')],
          summary: parameters.parameters?.length
            ? parameters.generatedAt ? `${t('Last updated', 'Dernière mise à jour')} ${timestamp(language, parameters.generatedAt)}` : undefined
            : t('Business rules are unavailable. Refresh to try again.', 'Les règles opérationnelles sont indisponibles. Actualisez pour réessayer.'),
          rows: ([
            ['default-commission', t('Standard commission rate', 'Taux de commission standard'), rate(language, parameters.defaultCommissionRateBps), t('Merchant commissions', 'Commissions des commerçants')],
            ['custom-commission', t('Merchants with a custom rate', 'Commerçants avec un taux personnalisé'), count(language, parameters.commissionOverrideCount), t('Merchant commissions', 'Commissions des commerçants')],
            ['storage-fees', t('Storage fees assessed', 'Frais de stockage calculés'), count(language, parameters.relayStorageFeeAssessmentCount), t('Relay points', 'Points relais')],
          ] satisfies [string, string, string, string][]).map(([id, name, value, area]) => ({ id, cells: [name, value, area] })),
        }]
      })
      return groups.map((group, index) => index === 0 ? { ...group, nextEffectiveAt } : group)
        .concat((parameters.parameters ?? []).map(businessPolicyGroup))
    }
  }
}
