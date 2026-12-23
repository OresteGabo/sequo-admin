import { networkRecordDetails } from './adminNetworkRecordDetails.ts'

export type RecordFormat = 'code' | 'date' | 'money' | 'count' | 'role-list' | 'text' | 'pricing' |
  'history-value' | 'notification-body' | 'notification-title'
export type RecordField = readonly [key: string, english: string, french: string, format?: RecordFormat,
  copyLabel?: readonly [english: string, french: string]]
export type RecordSection = {
  title: readonly [english: string, french: string]
  path?: string
  fields: readonly RecordField[]
  timeline?: boolean
  collapsed?: boolean
}
export type DisplayFact = { key: string; label: string; value: string; at?: string; copyLabel?: string }
export type DisplaySection = { title: string; rows: DisplayFact[][]; timeline?: boolean; collapsed?: boolean }

const paymentSession: RecordSection = {
  title: ['Payment summary', 'Résumé du paiement'],
  fields: [
    ['checkoutId', 'Payment session reference', 'Référence de la session de paiement'],
    ['paymentMode', 'Payment environment', 'Environnement de paiement'],
    ['status', 'Payment session status', 'État de la session de paiement'],
    ['paymentProvider', 'Provider', 'Prestataire'],
    ['amountCfa', 'Amount', 'Montant', 'money'],
    ['orderId', 'Order reference', 'Référence de la commande'],
    ['orderStatus', 'Order status', 'État de la commande'],
    ['createdAt', 'Created', 'Créé le', 'date'],
    ['completedAt', 'Completed', 'Terminé le', 'date'],
  ],
}

const priceFields: readonly RecordField[] = [
  ['minimumDeliveryFeeCfa', 'Minimum delivery price', 'Tarif minimum', 'money'],
  ['extraKmFeeCfa', 'Price per additional kilometre', 'Prix par kilomètre supplémentaire', 'money'],
  ['includedKm', 'Included kilometres', 'Kilomètres inclus'],
]

const settlementFields: readonly RecordField[] = [
  ['merchantId', 'Merchant reference', 'Référence du commerçant'],
  ['orderId', 'Order reference', 'Référence de la commande'],
  ['merchantNetCfa', 'Amount due to merchant', 'Montant dû au commerçant', 'money'],
  ['commissionCfa', 'Commission', 'Commission', 'money'],
  ['status', 'Settlement status', 'État du règlement', 'code'],
  ['transferStatus', 'Transfer confirmation', 'Confirmation du versement', 'code'],
  ['activeReturnHold', 'Return hold', 'Blocage lié à un retour'],
  ['activeDisputeHold', 'Dispute hold', 'Blocage lié à un litige'],
  ['payoutDueBy', 'Due by', 'Échéance', 'date'],
]

const payoutSummary: RecordSection = { title: ['Settlement summary', 'Résumé du règlement'], fields: settlementFields }

export const adminRecordDetails: Record<string, readonly RecordSection[]> = {
  ...networkRecordDetails,
  'catalog-products': [{
    title: ['Listing', 'Produit'],
    fields: [
      ['name', 'Product', 'Produit'],
      ['id', 'Product reference', 'Référence du produit', undefined, ['Copy product reference', 'Copier la référence du produit']],
      ['merchantId', 'Merchant reference', 'Référence du commerçant', undefined, ['Copy merchant reference', 'Copier la référence du commerçant']],
      ['status', 'Listing status', 'État du produit', 'code'],
      ['priceCfa', 'Price', 'Prix', 'money'],
      ['outOfStock', 'Out of stock', 'En rupture de stock'],
      ['bargainingEnabled', 'Negotiable', 'Négociable'],
      ['detail', 'Description', 'Description'],
    ],
  }],
  'merchant-order-detail': [
    {
      title: ['Preparation status', 'État de la préparation'],
      fields: [
        ['id', 'Merchant order reference', 'Référence de la commande commerçant'],
        ['status', 'Status', 'État', 'code'],
        ['packageCount', 'Parcels', 'Colis'],
        ['sellerResponseDueAt', 'Respond by', 'Répondre avant le', 'date'],
        ['packingDueAt', 'Pack by', 'Préparer avant le', 'date'],
        ['packedReadyAt', 'Ready for pickup', 'Prêt pour le retrait', 'date'],
        ['handedToCourierAt', 'Handed to rider', 'Remis au livreur', 'date'],
        ['rejectionReason', 'Reason for rejection', 'Motif du refus'],
      ],
    },
    {
      title: ['Items to prepare', 'Articles à préparer'], path: 'lines',
      fields: [
        ['productName', 'Product', 'Produit'], ['quantity', 'Quantity', 'Quantité'],
        ['optionLabel', 'Options', 'Options'], ['preparationNote', 'Preparation note', 'Note de préparation'],
        ['unitPriceCfa', 'Unit price', 'Prix unitaire'], ['lineTotalCfa', 'Line total', 'Total de la ligne'],
      ],
    },
  ],
  'merchant-orders': [{
    title: ['Preparation deadlines', 'Délais de préparation'],
    fields: [
      ['sellerResponseDueAt', 'Respond by', 'Répondre avant le', 'date'],
      ['packingDueAt', 'Pack by', 'Préparer avant le', 'date'],
      ['rejectionReason', 'Reason for rejection', 'Motif du refus'],
    ],
  }],
  'merchant-cancellation-case': [
    {
      title: ['Cancellation request', 'Demande d’annulation'],
      fields: [
        ['subOrderId', 'Merchant order reference', 'Référence de la commande commerçant'],
        ['orderId', 'Order reference', 'Référence de la commande'],
        ['merchantId', 'Merchant reference', 'Référence du commerçant'],
        ['reviewStatus', 'Review status', 'État de l’examen', 'code'],
        ['requestedReason', 'Reason for request', 'Motif de la demande'],
        ['createdAt', 'Requested', 'Demandé le', 'date'],
      ],
    },
    {
      title: ['Recorded decision', 'Décision enregistrée'], path: 'reviewResolution',
      fields: [
        ['decision', 'Decision', 'Décision', 'code'], ['reason', 'Reason', 'Motif'],
        ['actorUserId', 'Reviewed by', 'Examiné par'], ['reviewedAt', 'Reviewed', 'Examiné le', 'date'],
      ],
    },
  ],
  'payment-checkouts': [paymentSession],
  'payment-events': [{
    title: ['Provider update', 'Mise à jour du prestataire'],
    fields: [
      ['checkoutId', 'Payment session reference', 'Référence de la session de paiement'],
      ['provider', 'Provider', 'Prestataire'], ['paymentMode', 'Payment environment', 'Environnement de paiement'],
      ['status', 'Provider status', 'État chez le prestataire', 'code'],
      ['amountCfa', 'Amount', 'Montant', 'money'],
      ['reconciliationStatus', 'Reconciliation', 'Rapprochement', 'code'],
      ['reconciliationReason', 'Match result', 'Résultat du rapprochement'],
      ['receivedAt', 'Received', 'Reçu le', 'date'], ['reconciledAt', 'Reconciled', 'Rapproché le', 'date'],
    ],
  }],
  'merchant-payout-queue': [payoutSummary],
  'merchant-payouts': [payoutSummary],
  'payout-eligibility': [payoutSummary],
  'notification-inbox': [{
    title: ['Selected message', 'Message sélectionné'],
    fields: [
      ['title', 'Subject', 'Objet', 'notification-title'], ['body', 'Message', 'Message', 'notification-body'],
    ],
  }],
  'cooperatives': [
    {
      title: ['Cooperative', 'Coopérative'],
      fields: [
        ['code', 'Cooperative code', 'Code de la coopérative', undefined, ['Copy cooperative code', 'Copier le code de la coopérative']],
        ['id', 'Cooperative reference', 'Référence de la coopérative', undefined, ['Copy cooperative reference', 'Copier la référence de la coopérative']],
        ['name', 'Name', 'Nom'], ['city', 'City', 'Ville'], ['area', 'Area', 'Quartier'],
        ['status', 'Status', 'État', 'code'], ['reviewReason', 'Decision reason', 'Motif de la décision'],
      ],
    },
    {
      title: ['Merchant members', 'Commerçants membres'], path: 'members',
      fields: [['merchantName', 'Merchant', 'Commerçant'], ['merchantId', 'Merchant reference', 'Référence du commerçant'],
        ['role', 'Role', 'Rôle', 'code']],
    },
    {
      title: ['Decisions', 'Décisions'], path: 'history', timeline: true,
      fields: [['createdAt', 'Recorded', 'Enregistré le', 'date'], ['action', 'Change', 'Modification', 'code'], ['actorUserId', 'Recorded by', 'Enregistré par'],
        ['metadata', 'Reason', 'Motif', 'text']],
    },
  ],
  'negotiation-detail': [
    {
      title: ['Price and status', 'Prix et état'],
      fields: [
        ['id', 'Negotiation reference', 'Référence de la négociation', undefined, ['Copy negotiation reference', 'Copier la référence de la négociation']],
        ['productId', 'Product reference', 'Référence du produit', undefined, ['Copy product reference', 'Copier la référence du produit']],
        ['merchantId', 'Merchant reference', 'Référence du commerçant', undefined, ['Copy merchant reference', 'Copier la référence du commerçant']],
        ['status', 'Status', 'État', 'code'], ['openedAt', 'Started', 'Début', 'date'],
        ['catalogPriceCfa', 'Current catalog price', 'Prix actuel au catalogue', 'money'],
        ['lastOfferCfa', 'Latest offer', 'Dernière offre', 'money'], ['acceptedPriceCfa', 'Agreed price', 'Prix convenu', 'money'],
        ['acceptedAt', 'Price agreed on', 'Accord le', 'date'], ['expiresAt', 'Agreed price valid until', 'Prix convenu valable jusqu’au', 'date'],
        ['nextActor', 'Next response from', 'Prochaine réponse de', 'code'],
      ],
    },
    {
      title: ['Offer limits', 'Limites d’offres'],
      fields: [
        ['customerAttemptsUsed', 'Customer offers used', 'Offres utilisées par le client'],
        ['maxCustomerAttempts', 'Customer offer limit', 'Limite d’offres du client'],
        ['merchantAttemptsUsed', 'Seller counteroffers used', 'Contre-offres utilisées par le commerçant'],
        ['maxMerchantAttempts', 'Seller counteroffer limit', 'Limite de contre-offres du commerçant'],
      ],
    },
    {
      title: ['Negotiation history', 'Historique de la négociation'], path: 'history', timeline: true,
      fields: [
        ['createdAt', 'Recorded', 'Enregistré le', 'date'], ['offerType', 'Activity', 'Activité', 'code'],
        ['actorType', 'By', 'Par', 'code'], ['amountCfa', 'Amount', 'Montant', 'money'],
      ],
    },
  ],
  'operations-monitoring': [
    { title: ['Deliveries', 'Livraisons'], path: 'deliveryCapacity', fields: [
      ['activeMissions', 'In progress', 'En cours'], ['unassignedMissions', 'Unassigned', 'Sans livreur'],
      ['pausedCouriers', 'Paused riders', 'Livreurs en pause'],
    ] },
    { title: ['Shop preparation', 'Préparation en boutique'], path: 'merchantFulfillment', fields: [
      ['sellerBacklog', 'Waiting for preparation', 'En attente de préparation'], ['readyForPickup', 'Ready for pickup', 'Prêt pour le retrait'],
      ['blockedBySellerRejection', 'Blocked by a rejection', 'Bloqué par un refus'],
    ] },
    { title: ['Relay parcels', 'Colis en point relais'], path: 'relayOperations', fields: [
      ['delayedParcels', 'Overdue', 'En retard'], ['returnReviewParcels', 'Awaiting return review', 'Retours à examiner'],
      ['problemParcels', 'Reported problems', 'Problèmes signalés'],
    ] },
    { title: ['Returns', 'Retours'], path: 'returnBottlenecks', fields: [
      ['returnsAwaitingHandoff', 'Awaiting handoff', 'En attente de remise'],
      ['returnsAwaitingInspection', 'Awaiting inspection', 'En attente de contrôle'],
      ['returnsInProblem', 'Reported problems', 'Problèmes signalés'],
    ] },
    { title: ['Merchant payouts', 'Versements aux commerçants'], path: 'payoutQueue', fields: [
      ['merchantPayoutCandidates', 'Ready for review', 'À examiner'],
    ] },
    { title: ['Notification queue', 'File des notifications'], path: 'notificationOutbox', fields: [
      ['waitingEvents', 'Waiting', 'En attente'], ['retryableFailures', 'Will retry', 'À réessayer'], ['finalFailures', 'Failed', 'Échecs définitifs'],
    ] },
  ],
  'delivery-price-management': [
    { title: ['Current delivery rates', 'Tarifs de livraison en vigueur'], path: 'effective', fields: priceFields },
    {
      title: ['Recorded price schedules', 'Grilles tarifaires enregistrées'], path: 'profiles', collapsed: true,
      fields: [['effectiveFrom', 'Effective from', 'En vigueur à partir du', 'date'], ...priceFields, ['active', 'Enabled', 'Activé']],
    },
    {
      title: ['Price changes', 'Modifications tarifaires'], path: 'history', timeline: true, collapsed: true,
      fields: [
        ['createdAt', 'Recorded', 'Enregistré le', 'date'], ['action', 'Change', 'Modification', 'code'],
        ['beforeValue', 'Previous rates', 'Tarifs précédents', 'pricing'], ['afterValue', 'New rates', 'Nouveaux tarifs', 'pricing'],
        ['actorUserId', 'Recorded by', 'Enregistré par'], ['reason', 'Reason', 'Motif'],
      ],
    },
  ],
}

export const actionResultDetails: Record<string, readonly RecordSection[]> = {
  'merchant-support-offer:create': [{ ...adminRecordDetails['catalog-products']![0]!, title: ['Created offer', 'Offre créée'] }],
  'delivery-missions:dispatch-ready': [{
    title: ['Dispatch results', 'Résultat de la répartition'],
    fields: [
      ['scannedReadySubOrders', 'Orders checked', 'Commandes examinées'],
      ['createdMissions', 'Deliveries created', 'Livraisons créées', 'count'],
      ['existingMissions', 'Already dispatched', 'Déjà réparties', 'count'],
      ['skippedSubOrders', 'Awaiting action', 'En attente d’une action', 'count'],
    ],
  }],
}
