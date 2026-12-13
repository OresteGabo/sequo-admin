import { AdminDisplayError } from './adminErrors.ts'
import { adminLanguage, formatAdminDateTime } from './adminLocale.ts'
import { formatAdminCode } from './adminControlCopy.ts'
import { isValidReference } from "./humanReference.ts"
import type { AdminControlRequest, AdminControlGroup } from './adminControls'
export type FixtureAccount = { publicReference?: string; id: string; name: string; email: string; roles: string[]; purpose: string }
export type FixtureScenario = { id: string; title: string; summary: string; category: AdminControlGroup | 'dashboard'; resourceIds: Record<string, string>; resourceReferences?: Record<string, string>; nextActions: string[]; credentials: Record<string, string> }
export type LocalFixtureManifest = { environment: 'LOCAL_FIXTURE'; namespace: 'local-ops-v1'; version: 1; seededAt: string | null; accounts: FixtureAccount[]; scenarios: FixtureScenario[]; note: string }
const categories = new Set(['dashboard', 'users', 'merchants', 'catalog', 'riders', 'orders', 'deliveries', 'relay', 'returns', 'payments', 'commissions', 'negotiations', 'cooperatives', 'benefits', 'notifications', 'audit', 'settings'])
const roles = new Set(['CUSTOMER', 'MERCHANT_OWNER', 'MERCHANT_STAFF', 'COURIER', 'RELAY_PARTNER', 'SUPPORT_AGENT', 'ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'])
const privateKey = /token|secret|password|authorization|bearer|session|api.?key/i
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(value)
const text = (value: unknown, max: number, empty = false): value is string => typeof value === 'string' && value.length <= max && (empty || !!value.trim()) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
function instant(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) return false
  const parts = value.slice(0, 19).split(/[-T:]/).map(Number)
  const calendar = new Date(0); calendar.setUTCFullYear(parts[0]!, parts[1]! - 1, parts[2]!)
  return calendar.getUTCFullYear() === parts[0] && calendar.getUTCMonth() + 1 === parts[1] && calendar.getUTCDate() === parts[2] && parts[3]! < 24 && parts[4]! < 60 && parts[5]! < 60
}
function invalid(): never { throw new AdminDisplayError('The local fixture guide could not be verified. Refresh after starting the updated isolated workspace.', 'Le guide d’entraînement n’a pas pu être vérifié. Démarrez l’environnement de test à jour, puis actualisez.') }
function map(value: unknown, credentials: boolean): Record<string, string> {
  if (!object(value) || Object.keys(value).length > (credentials ? 20 : 30)) return invalid()
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (!text(key, 64) || privateKey.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key) || (credentials ? !text(item, 2048) : !identifier(item))) return invalid()
    result[key] = item as string
  }
  return result
}
export function validateLocalFixtureManifest(value: unknown): LocalFixtureManifest {
  if (!object(value) || value.environment !== 'LOCAL_FIXTURE' || value.namespace !== 'local-ops-v1' || value.version !== 1 || (value.seededAt !== null && !instant(value.seededAt)) || !text(value.note, 4000, true) || !Array.isArray(value.accounts) || value.accounts.length > 100 || !Array.isArray(value.scenarios) || value.scenarios.length > 100) return invalid()
  const accountIds = new Set<string>(); const scenarioIds = new Set<string>()
  const accounts = value.accounts.map(account => {
    if (!object(account) || !identifier(account.id) || accountIds.has(account.id) || !text(account.name, 200) || !text(account.email, 254) || !account.email.toLowerCase().endsWith('.invalid') || !text(account.purpose, 1000) || !Array.isArray(account.roles) || !account.roles.length || account.roles.some(role => typeof role !== 'string' || !roles.has(role))) return invalid()
    accountIds.add(account.id)
    return { ...(typeof account.publicReference === "string" && isValidReference(account.publicReference, "USER") ? { publicReference: account.publicReference } : {}), id: account.id, name: account.name, email: account.email, roles: [...account.roles] as string[], purpose: account.purpose }
  })
  const scenarios = value.scenarios.map(scenario => {
    if (!object(scenario) || !identifier(scenario.id) || scenarioIds.has(scenario.id) || !text(scenario.title, 200) || !text(scenario.summary, 2000) || typeof scenario.category !== 'string' || !categories.has(scenario.category) || !Array.isArray(scenario.nextActions) || scenario.nextActions.length > 30 || scenario.nextActions.some(action => !text(action, 1000))) return invalid()
    scenarioIds.add(scenario.id)
    return { id: scenario.id, title: scenario.title, summary: scenario.summary, category: scenario.category as FixtureScenario['category'], resourceIds: map(scenario.resourceIds, false), ...(scenario.resourceReferences === undefined ? {} : { resourceReferences: references(scenario.resourceReferences) }), nextActions: [...scenario.nextActions] as string[], credentials: map(scenario.credentials, true) }
  })
  return { environment: 'LOCAL_FIXTURE', namespace: 'local-ops-v1', version: 1, seededAt: value.seededAt as string | null, accounts, scenarios, note: value.note }
}
export async function readLocalFixtures(request: AdminControlRequest): Promise<LocalFixtureManifest> {
  return validateLocalFixtureManifest(await request<unknown>('/api/admin/local-fixtures'))
}

function references(value: unknown): Record<string, string> { if (value === undefined) return {}; if (!object(value)) return invalid(); return Object.fromEntries(Object.entries(value).map(([key, item]) => { if (typeof item !== "string" || !isValidReference(item) || privateKey.test(key)) return invalid(); return [key, item]; })); }

// The local fixture API sends fixed training copy. Keep names, references and test values as supplied.
const frenchFixtureText: Readonly<Record<string, string>> = {
  'Owns the synthetic orders and returns': 'Effectue les commandes et les retours de test',
  'Second customer for isolation and access controls': 'Second compte client pour tester les droits d’accès',
  'First store owner': 'Propriétaire de la première boutique',
  'Second store owner': 'Propriétaire de la seconde boutique',
  'First store team member': 'Membre de l’équipe de la première boutique',
  'Eligible existing account for membership assignment': 'Compte pouvant rejoindre une équipe de boutique',
  'Available independent rider': 'Livreur indépendant disponible',
  'Available salaried rider': 'Livreur salarié disponible',
  'Independent rider with active mission': 'Livreur indépendant en cours de livraison',
  'Paused independent rider': 'Livreur indépendant en pause',
  'First relay operator': 'Opérateur du premier point relais',
  'Second relay operator': 'Opérateur du second point relais',
  'Unassigned operator for safe relay assignment practice': 'Opérateur sans affectation pour s’entraîner à gérer les accès des points relais',
  'Existing ordinary administrator for role/access practice': 'Compte Opérations pour tester les rôles et les accès',
  'Spare super administrator; fixed local fixture only': 'Compte Propriétaire de secours réservé aux tests locaux',
  'Accounts, roles and store teams': 'Comptes, rôles et équipes de boutique',
  'Synthetic people with scoped store memberships; no passwords or real contact details.': 'Comptes fictifs avec des accès limités par boutique. Aucune coordonnée ni aucun mot de passe réel.',
  'Assign the unassigned staff account to a store.': 'Affectez le compte sans boutique à une équipe.',
  "Change another test account's access or role; seeding again will not repair it.": 'Modifiez les accès ou le rôle d’un autre compte de test. La réinstallation conserve cette modification.',
  'Catalog editing and publication': 'Modification et publication du catalogue',
  'Two active standard products, an unpublished draft and an unpublished photo-required food menu.': 'Deux produits actifs, un brouillon et un menu qui doit avoir une photo avant publication.',
  'Edit portion supplements or availability.': 'Modifiez les suppléments ou la disponibilité des portions.',
  'Photo-required publication stays blocked without genuine camera evidence.': 'Pour publier un produit qui exige une photo, prenez une photo avec l’appareil.',
  'Available, busy and paused riders': 'Livreurs disponibles, en livraison et en pause',
  'Independent and salaried fixtures preserve their workforce snapshots.': 'Les livraisons de test conservent le statut professionnel du livreur au moment de la mission.',
  'Resume the paused rider with a reason.': 'Réactivez le livreur en pause et indiquez le motif.',
  "Change a test rider's future workforce classification; existing earnings stay recorded.": 'Modifiez le statut professionnel pour les futures livraisons. Les gains déjà enregistrés sont conservés.',
  'Two relay sites and a replacement operator': 'Deux points relais et un opérateur remplaçant',
  'Logical slots only; no physical locker controls.': 'Les emplacements de stockage sont simulés.',
  'Review site membership and storage slots.': 'Consultez les opérateurs et les emplacements du site.',
  'Remove an operator assignment before moving that operator to another site.': 'Retirez l’affectation de l’opérateur avant de l’ajouter à un autre site.',
  'Store hours and ordering pause': 'Horaires de boutique et suspension des commandes',
  'Test stores start with legacy manual availability; no schedule or tariff is invented.': 'La disponibilité des boutiques de test est d’abord gérée manuellement.',
  'Configure store hours or pause new orders; historical orders remain.': 'Configurez les horaires ou suspendez les nouvelles commandes. Les commandes existantes sont conservées.',
  'Payment pending': 'Paiement en attente',
  'Pending local fixture evidence never enters fulfillment.': 'La préparation attend la validation du paiement de test.',
  'Payment rejected': 'Paiement refusé',
  'Failed local fixture payment has no fulfillment order.': 'Le paiement de test a échoué et aucune commande n’a été créée.',
  'New paid merchant order': 'Nouvelle commande payée',
  'Synthetic paid order waiting for merchant acceptance.': 'Commande de test payée en attente de confirmation du commerçant.',
  'Merchant preparing': 'Préparation en cours chez le commerçant',
  'Accepted package with preparation in progress.': 'Le commerçant a accepté la commande et prépare le colis.',
  'Ready for dispatch': 'Prêt pour l’affectation',
  'Prepared package; dispatch can be exercised from the admin controls.': 'Le colis est prêt. Vous pouvez tester l’affectation d’un livreur dans l’espace Admin.',
  'Unassigned delivery': 'Livraison sans livreur',
  'Paid prepared package with a real unassigned mission.': 'Colis payé et préparé, en attente d’affectation.',
  'Completed independent delivery': 'Livraison terminée par un indépendant',
  'Normal proof and settlement accrual; no provider transfer was submitted.': 'Justificatif et montant à régler enregistrés. Aucun transfert envoyé au prestataire.',
  'Completed salaried delivery': 'Livraison terminée par un salarié',
  'Salaried workforce snapshot with no independent courier payable.': 'Le livreur était salarié lors de la livraison. Aucun versement pour livreur indépendant n’est dû.',
  'Assigned rider mission': 'Livraison affectée',
  "An offered mission occupies the busy rider's capacity.": 'Une offre de livraison occupe la capacité du livreur.',
  'Consolidated final dispatch': 'Expédition finale du groupement',
  'Two-merchant collection': 'Collecte chez deux commerçants',
  'Two synthetic merchant packages; ordinary SEQUO grouping and actor history.': 'Deux colis de test, avec le regroupement et l’historique des intervenants.',
  'New synthetic paid order for native incoming-order practice; its server deadlines are not reset on retry.': 'Nouvelle commande de test payée pour s’entraîner à la recevoir. Réessayer conserve les délais d’origine.',
  'Dedicated paid synthetic relay source, created before its manual logical-slot deposit; no home delivery is claimed.': 'Commande de test payée créée avant le dépôt manuel dans un emplacement du point relais.',
  'Open the referenced record in the admin controls; existing edits are retained when seeding again.': 'Ouvrez le dossier indiqué. La réinstallation conserve les modifications existantes.',
  'Inspect the recorded refund instruction; no money was sent to a provider.': 'Consultez l’instruction de remboursement enregistrée. Aucun fonds n’a été transmis.',
  'Review an explicit refund instruction amount in Returns.': 'Vérifiez le montant proposé dans Retours.',
  'Record the actual condition inspection before authorizing an instruction.': 'Enregistrez l’inspection du colis avant d’autoriser le remboursement.',
  'Confirm physical receipt, then inspect the synthetic package.': 'Confirmez la réception physique, puis inspectez le colis de test.',
  'Record SEQUO collection through the normal Returns workflow.': 'Enregistrez la collecte par Sequo dans Retours.',
  "Use the test return PIN at the assigned relay's return-intake form.": 'Saisissez le code de test dans le formulaire de réception des retours du point relais affecté.',
  'Read current return status and routing instructions; existing operator changes are retained.': 'Consultez le statut et les instructions d’acheminement du retour. Les dernières modifications sont conservées.',
  'Use the test code or QR in relay pickup and explicitly confirm identity; no ID image is required. Expired or changed credentials are not reset.': 'Utilisez le code de test ou le QR pour le retrait et confirmez l’identité. Aucune photo d’identité n’est requise. Les codes expirés ou modifiés ne sont pas renouvelés.',
  'Review stored deadlines and custody history. Leave storage fees unassessed without an approved tariff; disposition remains operator-controlled.': 'Consultez les délais et l’historique de garde. Appliquez des frais de stockage uniquement si le tarif est approuvé. L’opérateur décide de la suite.',
}

const frenchFixtureStage: Readonly<Record<string, string>> = {
  request: 'demande', 'awaiting-dropoff': 'en attente de dépôt', dropoff: 'dépôt',
  collected: 'collecté', received: 'reçu', accepted: 'accepté', refund: 'remboursement',
  fresh: 'récent', 'after-eight-days': 'après huit jours', 'after-thirty-days': 'après trente jours',
  accept: 'acceptation', refuse: 'refus', wait: 'en attente',
}

export function fixtureText(text: string): string {
  const language = adminLanguage.value
  const code = (value: string) => formatAdminCode(value, language)
  if (Object.hasOwn(frenchFixtureText, text)) return language === 'fr' ? frenchFixtureText[text]! : text

  // Keep the seeding snapshot available in both languages and format its status codes as words.
  const seeded = /^(.+) Checkout at seeding: ([A-Z_]+); order: ([A-Z_]+)\. LOCAL_FIXTURE; no real payment, transfer or delivery\.$/.exec(text)
  if (seeded) {
    const summary = seeded[1]!
    const payment = seeded[2]!
    const order = seeded[3]!
    const orderLabel = order === 'NONE' ? language === 'fr' ? 'Aucune commande' : 'No order' : code(order)
    return language === 'fr'
      ? `${fixtureText(summary)} Paiement au départ · ${code(payment)}. Commande · ${orderLabel}. Opérations simulées.`
      : `${summary} Payment at seeding · ${code(payment)}. Order · ${orderLabel}. Simulated activity only.`
  }
  const returned = /^Current persisted status: (\w+)\. Inspection: (.+?)\. Refund provider: (.+?)\. No funds move\.$/.exec(text)
  if (returned) {
    const status = returned[1]!
    const inspection = returned[2]!
    const refund = returned[3]!
    if (language === 'fr') {
      const result = inspection === 'not recorded' ? 'Non enregistrée' : code(inspection)
      const reimbursement = refund === 'not instructed' ? 'Aucune instruction' : code(refund)
      return `Statut · ${code(status)}. Inspection · ${result}. Remboursement · ${reimbursement}. Aucun fonds transféré.`
    }
    return `Status · ${code(status)}. Inspection · ${inspection === 'not recorded' ? 'Not recorded' : code(inspection)}. Refund · ${refund === 'not instructed' ? 'No instruction' : code(refund)}. No funds moved.`
  }
  const parcel = /^Current persisted status: (\w+); deposited ([^ ]+)\. Original scenario age: PT(\d+)H\. No storage fees are assessed; reseeding never resets custody or credentials\.$/.exec(text)
  if (parcel) {
    const status = parcel[1]!
    const date = parcel[2]!
    const hours = parcel[3]!
    return language === 'fr'
      ? `Statut · ${code(status)}. Dépôt le ${formatAdminDateTime(date)}. Ancienneté au départ · ${hours} h. Aucun frais de stockage. La réinstallation conserve la garde et les codes.`
      : `Status · ${code(status)}. Deposited ${formatAdminDateTime(date)}. Age at seeding · ${hours} h. No storage fees. Reseeding keeps custody and codes.`
  }
  if (language === 'en') return text

  const stage = (key: string) => frenchFixtureStage[key] ?? key
  const prefixes = {
    'Return journey: ': 'Parcours de retour · ',
    'Relay source order: ': 'Commande pour point relais · ',
    '[TEST] Return: ': '[TEST] Retour · ',
    '[TEST] Relay parcel: ': '[TEST] Colis en point relais · ',
  }
  for (const [prefix, translated] of Object.entries(prefixes)) {
    if (text.startsWith(prefix)) return translated + stage(text.slice(prefix.length))
  }
  const incoming = /^\[TEST\] (android|ios)-(accept|refuse|wait) incoming order$/.exec(text)
  if (incoming) return `[TEST] Nouvelle commande · ${incoming[1] === 'ios' ? 'iOS' : 'Android'} · ${stage(incoming[2]!)}`
  const delivered = /^Delivered synthetic order reserved for the ([a-z-]+) return scene\.$/.exec(text)
  if (delivered) return `Commande de test livrée pour le scénario de retour « ${stage(delivered[1]!)} ».`
  return text
}
