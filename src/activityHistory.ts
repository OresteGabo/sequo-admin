import { referenceText } from './adminReferences.ts'

type Language = 'en' | 'fr'
type Labels = readonly [english: string, french: string]

const signInPrefix = 'ADMIN_AUTH '
type SignInCopy = { action: Labels; result: Labels }

const signInEvents: Readonly<Record<string, SignInCopy>> = {
  LOGIN_REQUEST_CREATED: {
    action: ['Admin sign-in requested', 'Connexion admin demandée'],
    result: ['Approval requested', 'Approbation demandée'],
  },
  LOGIN_REQUEST_APPROVAL_CODE_REJECTED: {
    action: ['Phone approval code rejected', 'Code de confirmation sur téléphone refusé'],
    result: ['Code rejected', 'Code refusé'],
  },
  LOGIN_REQUEST_APPROVED: {
    action: ['Admin sign-in approved', 'Connexion admin approuvée'],
    result: ['Approved', 'Approuvée'],
  },
  LOGIN_REQUEST_REJECTED: {
    action: ['Admin sign-in denied', 'Connexion admin refusée'],
    result: ['Denied', 'Refusée'],
  },
  LOGIN_REQUEST_EXPIRED: {
    action: ['Admin sign-in request expired', 'Demande de connexion admin expirée'],
    result: ['Expired', 'Expirée'],
  },
  LOGIN_REQUEST_EXCHANGED: {
    action: ['Admin signed in', 'Connexion admin réussie'],
    result: ['Completed', 'Terminée'],
  },
  APPLE_OWNER_LINK_STARTED: {
    action: ['Owner Apple linking started', 'Association du compte Apple du propriétaire commencée'],
    result: ['Started', 'Démarrée'],
  },
  APPLE_OWNER_LINK_COMPLETED: {
    action: ['Owner Apple account linked', 'Compte Apple du propriétaire associé'],
    result: ['Linked', 'Compte associé'],
  },
  EMAIL_OTP_REQUESTED: {
    action: ['Admin email code requested', 'Code de connexion admin demandé par e-mail'],
    result: ['Code requested', 'Code demandé'],
  },
  EMAIL_OTP_DELIVERY_FAILED: {
    action: ['Admin email code could not be sent', 'Échec de l’envoi du code de connexion admin par e-mail'],
    result: ['Email failed', 'Échec de l’envoi'],
  },
  EMAIL_OTP_VERIFIED: {
    action: ['Admin email code verified', 'Code de connexion admin par e-mail vérifié'],
    result: ['Completed', 'Terminée'],
  },
  SOCIAL_LOGIN_SUCCEEDED: {
    action: ['Admin signed in', 'Connexion admin réussie'],
    result: ['Completed', 'Terminée'],
  },
  SOCIAL_LOGIN_FAILED: {
    action: ['Admin sign-in failed', 'Échec de la connexion admin'],
    result: ['Failed', 'Échec'],
  },
  LOCAL_DEVELOPMENT_SESSION_CREATED: {
    action: ['Development session created', 'Session de développement créée'],
    result: ['Session opened', 'Session ouverte'],
  },
}

const operationActions: Readonly<Record<string, Labels>> = {
  'POST /api/admin-auth/login-requests': ['Request Admin sign-in', 'Demander une connexion admin'],
  'POST /api/admin-auth/login-requests/{}/exchange': ['Complete Admin sign-in', 'Terminer la connexion admin'],
  'POST /api/admin-auth/mobile/login-requests/qr/preview': ['Check sign-in QR code', 'Vérifier le code QR de connexion'],
  'POST /api/admin-auth/mobile/login-requests/qr/approve': ['Approve sign-in by QR code', 'Approuver la connexion par code QR'],
  'POST /api/admin-auth/mobile/login-requests/{}/approve': ['Approve sign-in by phone code', 'Approuver la connexion par code saisi sur le téléphone'],
  'POST /api/admin-auth/mobile/login-requests/{}/reject': ['Deny Admin sign-in', 'Refuser la connexion admin'],
  'POST /api/admin-auth/email-codes': ['Request a sign-in code by email', 'Demander un code de connexion par e-mail'],
  'POST /api/admin-auth/email-codes/verify': ['Verify email sign-in code', 'Vérifier le code de connexion reçu par e-mail'],
  'POST /api/admin-auth/apple-link': ['Link Owner Apple account', 'Associer le compte Apple du propriétaire'],
  'PUT /api/admin/web/users/{}/access': ['Change account access', 'Modifier l’accès au compte'],
  'PUT /api/admin/web/users/{}/roles/{}': ['Grant account role', 'Attribuer un rôle au compte'],
  'DELETE /api/admin/web/users/{}/roles/{}': ['Remove account role', 'Retirer un rôle au compte'],
  'POST /api/admin/web/account-deletion-requests/{}/review': ['Review account deletion request', 'Examiner une demande de suppression de compte'],
  'POST /api/admin/web/directory/accounts': ['Create personnel account', 'Créer un compte de personnel'],
  'PATCH /api/admin/web/directory/accounts/{}': ['Edit personnel profile', 'Modifier le profil du personnel'],
  'PUT /api/admin/web/merchant-memberships/{}/{}/{}': ['Change merchant membership', 'Modifier l’accès à un commerçant'],
  'POST /api/admin/web/partner-applications/{}/approve': ['Approve partner application', 'Approuver une candidature partenaire'],
  'POST /api/admin/web/partner-applications/{}/reject': ['Reject partner application', 'Refuser une candidature partenaire'],
  'PUT /api/admin/web/couriers/{}/workforce': ['Change rider work arrangement', 'Modifier le statut professionnel du livreur'],
  'POST /api/delivery/missions/couriers/pause': ['Pause rider dispatch', 'Suspendre les affectations du livreur'],
  'POST /api/delivery/missions/couriers/unpause': ['Resume rider dispatch', 'Reprendre les affectations du livreur'],
  'POST /api/delivery/missions/{}/assign': ['Assign rider', 'Affecter un livreur'],
  'POST /api/delivery/missions/{}/reassign': ['Reassign rider', 'Réaffecter un livreur'],
  'POST /api/delivery/missions/{}/assign-policy': ['Assign rider automatically', 'Affecter automatiquement un livreur'],
  'POST /api/delivery/missions/{}/offer': ['Offer a delivery to a rider', 'Proposer une livraison à un livreur'],
  'POST /api/delivery/missions/{}/cancel': ['Cancel delivery', 'Annuler une livraison'],
  'POST /api/delivery/missions/{}/force-problem': ['Report delivery problem', 'Signaler un problème de livraison'],
  'POST /api/delivery/missions/{}/resolve-problem': ['Resolve delivery problem', 'Résoudre un problème de livraison'],
  'POST /api/delivery/missions/{}/relay-reroute': ['Reroute delivery to a relay point', 'Rediriger une livraison vers un point relais'],
  'PUT /api/admin/web/relay-sites/{}/operator': ['Assign relay operator', 'Affecter un opérateur au point relais'],
  'DELETE /api/admin/web/relay-sites/{}/operator': ['Remove relay operator assignment', 'Retirer l’affectation de l’opérateur du point relais'],
  'POST /api/admin/web/relay-sites/{}/slots': ['Add relay storage slot', 'Ajouter un emplacement de stockage au point relais'],
  'PUT /api/admin/web/relay-sites/{}/slots/{}/availability': ['Change relay slot availability', 'Modifier la disponibilité d’un emplacement de stockage'],
  'POST /api/merchant/sub-orders/cancellation-operations/{}/resolution': ['Review order cancellation', 'Examiner une annulation de commande'],
  'POST /api/catalog/products/{}/archive': ['Archive catalog product', 'Archiver un produit du catalogue'],
  'POST /api/admin/web/catalog/products/{}/media/publication': ['Change product publication', 'Modifier la publication d’un produit'],
  'PUT /api/admin/web/delivery-pricing/manage': ['Change delivery pricing', 'Modifier la tarification des livraisons'],
}

const operationAreas: readonly (readonly [namespaces: readonly string[], label: Labels])[] = [
  [['users', 'directory', 'account-deletion-requests'], ['Account activity', 'Activité des comptes']],
  [['merchants', 'merchant-memberships', 'merchant'], ['Merchant activity', 'Activité des commerçants']],
  [['couriers', 'rider'], ['Rider activity', 'Activité des livreurs']],
  [['onboarding', 'partner-applications'], ['Partner application activity', 'Activité des candidatures partenaires']],
  [['relay-sites', 'relay'], ['Relay point activity', 'Activité des points relais']],
  [['delivery', 'delivery-pricing', 'consolidations'], ['Delivery activity', 'Activité des livraisons']],
  [['orders'], ['Order activity', 'Activité des commandes']],
  [['catalog'], ['Catalog activity', 'Activité du catalogue']],
  [['returns'], ['Return activity', 'Activité des retours']],
  [['payments', 'settlements', 'refunds', 'commissions'], ['Payment activity', 'Activité des paiements']],
  [['bargaining-threads', 'negotiations'], ['Negotiation activity', 'Activité des négociations']],
  [['cooperatives'], ['Cooperative activity', 'Activité des coopératives']],
  [['benefits', 'subscriptions'], ['Benefits activity', 'Activité des avantages']],
  [['notifications'], ['Notification activity', 'Activité des notifications']],
  [['admin-auth', 'auth'], ['Sign-in activity', 'Activité de connexion']],
]

const results: Readonly<Record<string, Labels>> = {
  STARTED: ['Started', 'Démarrée'],
  HTTP_SUCCEEDED: ['Request accepted', 'Demande acceptée'],
  HTTP_FAILED: ['Request failed', 'Échec de la demande'],
  AUTH_EVENT: ['Sign-in event', 'Événement de connexion'],
}

function localize(labels: Labels, language: Language): string {
  return labels[language === 'fr' ? 1 : 0]
}

function lookup<T>(values: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(values, key) ? values[key] : undefined
}

export function activityActionLabel(action: unknown, language: Language): string {
  if (typeof action === 'string') {
    if (action.startsWith(signInPrefix)) {
      return localize(lookup(signInEvents, action.slice(signInPrefix.length))?.action ?? ['Admin sign-in activity', 'Activité de connexion admin'], language)
    }

    // The audit stores the controller route template. Its variable names can differ from the client names.
    const [, method, route] = action.match(/^(POST|PUT|PATCH|DELETE) \/api\/(\S+)$/) ?? []
    if (route) {
      const normalizedRoute = route.replace(/\/$/, '').replace(/\{[^/{}]+\}/g, '{}')
      const specific = lookup(operationActions, `${method} /api/${normalizedRoute}`)
      if (specific) return localize(specific, language)
      const namespace = route.replace(/^admin\/(?:web\/)?/, '').split('/', 1)[0] ?? ''
      const area = operationAreas.find(([namespaces]) => namespaces.includes(namespace))
      if (area) return localize(area[1], language)
    }
  }
  return localize(['Recorded activity', 'Activité enregistrée'], language)
}

export function activityResultLabel(phase: unknown, language: Language, action?: unknown): string {
  if (phase === 'AUTH_EVENT' && typeof action === 'string' && action.startsWith(signInPrefix)) {
    const signInResult = lookup(signInEvents, action.slice(signInPrefix.length))?.result
    if (signInResult) return localize(signInResult, language)
  }
  const label = typeof phase === 'string' ? lookup(results, phase) : undefined
  return localize(label ?? ['No result recorded', 'Aucun résultat enregistré'], language)
}

export function isOperationalActivity(row: Record<string, unknown>): boolean {
  return row.action !== 'POST /api/references/resolve'
}

const accountToolActions = new Set([
  'PUT /api/admin/web/users/{}/access',
  'PUT /api/admin/web/users/{}/roles/{}',
  'DELETE /api/admin/web/users/{}/roles/{}',
  'POST /api/admin/web/account-deletion-requests/{}/review',
  'POST /api/admin/web/directory/accounts',
  'PATCH /api/admin/web/directory/accounts/{}',
  'PUT /api/admin/web/merchant-memberships/{}/{}/{}',
])

export function isAccountToolActivity(row: Record<string, unknown>): boolean {
  const action = row.action
  if (typeof action !== 'string') return false
  if (action.startsWith(signInPrefix)) return row.phase === 'AUTH_EVENT'
  return accountToolActions.has(action.replace(/\/$/, '').replace(/\{[^/{}]+\}/g, '{}'))
}

export function activityActorLabel(row: Record<string, unknown>, language: Language): string {
  const reference = referenceText(row, 'actorUserId', '')
  if (reference && reference !== '—') return reference
  const roles = typeof row.actorRoles === 'string'
    ? row.actorRoles.split(',').map(role => role.trim().replace(/^ROLE_/, ''))
    : []
  if (roles.includes('SUPER_ADMIN')) return localize(['Owner', 'Propriétaire'], language)
  if (roles.includes('STAFF_MANAGER')) return localize(['Staff manager', 'Responsable du personnel'], language)
  if (roles.includes('ADMIN')) return localize(['Operations', 'Opérations'], language)
  if (roles.includes('SUPPORT_AGENT')) return localize(['Support', 'Assistance'], language)
  if (row.phase === 'AUTH_EVENT' && (row.actorRecorded === true ||
      (typeof row.actorUserId === 'string' && row.actorUserId.trim()))) {
    return localize(['Account recorded', 'Compte identifié'], language)
  }
  return localize(['Actor unavailable', 'Intervenant indisponible'], language)
}
