import type { RecordSection } from './adminRecordDetails.ts'

const profileHistory: RecordSection = {
  title: ['Profile changes', 'Modifications du profil'],
  path: 'history',
  timeline: true,
  collapsed: true,
  fields: [
    ['createdAt', 'When', 'Date', 'date'],
    ['action', 'Change', 'Modification', 'code'],
    ['actorUserId', 'By', 'Par'],
    ['reason', 'Reason', 'Motif'],
  ],
}

const accessHistory: RecordSection = {
  ...profileHistory,
  title: ['Access changes', 'Modifications des accès'],
  fields: [
    ['createdAt', 'When', 'Date', 'date'],
    ['action', 'Change', 'Modification', 'code'],
    ['beforeValue', 'Before', 'Avant', 'history-value'],
    ['afterValue', 'After', 'Après', 'history-value'],
    ['actorUserId', 'By', 'Par'],
    ['reason', 'Reason', 'Motif'],
  ],
}

const relayParcelSections: readonly RecordSection[] = [
  {
    title: ['Parcel at the relay point', 'Colis au point relais'],
    fields: [
      ['id', 'Parcel', 'Colis'],
      ['status', 'Status', 'Statut', 'code'],
      ['relayPointId', 'Relay point', 'Point relais'],
      ['lockerId', 'Locker', 'Casier'],
      ['orderId', 'Order', 'Commande'],
      ['returnId', 'Return', 'Retour'],
      ['depositedAt', 'Deposited', 'Déposé le', 'date'],
      ['pickedUpAt', 'Picked up', 'Retiré le', 'date'],
      ['collectedAt', 'Collected', 'Collecté le', 'date'],
    ],
  },
  {
    title: ['Pickup by a rider', 'Collecte par un livreur'],
    path: 'riderPickup',
    fields: [
      ['missionReference', 'Delivery', 'Livraison'],
      ['missionStatus', 'Status', 'Statut', 'code'],
      ['courierId', 'Rider', 'Livreur'],
    ],
  },
  {
    title: ['Storage and review', 'Stockage et examen'],
    path: 'custody',
    collapsed: true,
    fields: [
      ['feeStartsAt', 'Storage fees start', 'Début des frais de stockage', 'date'],
      ['reviewDueAt', 'Review due', 'Examen à effectuer avant le', 'date'],
      ['storageFeeEligible', 'Storage charge applicable', 'Frais de stockage applicables'],
      ['reviewDue', 'Review required', 'Examen requis'],
    ],
  },
  {
    title: ['Parcel movements', 'Mouvements du colis'],
    path: 'history',
    timeline: true,
    collapsed: true,
    fields: [
      ['createdAt', 'When', 'Date', 'date'],
      ['type', 'Event', 'Événement', 'code'],
      ['actorUserId', 'By', 'Par'],
    ],
  },
]

const returnSections: readonly RecordSection[] = [
  {
    title: ['Return request', 'Demande de retour'],
    fields: [
      ['id', 'Return', 'Retour'],
      ['orderId', 'Order', 'Commande'],
      ['status', 'Status', 'Statut', 'code'],
      ['requestedAt', 'Requested', 'Demandé le', 'date'],
      ['reason', 'Customer’s reason', 'Motif du client'],
      ['requestedRefundCfa', 'Requested refund', 'Remboursement demandé', 'money'],
    ],
  },
  {
    title: ['Handoffs and inspection', 'Remises et inspection'],
    fields: [
      ['relayPointId', 'Relay point', 'Point relais'],
      ['droppedAt', 'Dropped off', 'Déposé le', 'date'],
      ['collectedBySequoAt', 'Collected by Sequo', 'Collecté par Sequo', 'date'],
      ['receivedBySequoAt', 'Received by Sequo', 'Reçu par Sequo', 'date'],
      ['inspectionDecision', 'Inspection decision', 'Décision après inspection', 'code'],
      ['conditionAssessment', 'Condition of the item', 'État de l’article'],
      ['inspectedAt', 'Inspected', 'Inspecté le', 'date'],
      ['responsibility', 'Refund responsibility', 'Responsable du remboursement', 'code'],
    ],
  },
  {
    title: ['Refund progress', 'Suivi du remboursement'],
    fields: [
      ['refundInstructionState', 'Refund request', 'Demande de remboursement', 'code'],
      ['refundInstruction.paymentStatus', 'Payment status', 'Statut du paiement', 'code'],
      ['refundInstruction.amountCfa', 'Amount requested for payment', 'Montant demandé au paiement', 'money'],
      ['refundInstruction.requestedAt', 'Payment requested', 'Paiement demandé le', 'date'],
      ['refundDueAt', 'Deadline', 'Date limite', 'date'],
      ['refundDeadlineState', 'Deadline status', 'Statut du délai', 'code'],
    ],
  },
  {
    title: ['Return history', 'Historique du retour'],
    path: 'history',
    timeline: true,
    collapsed: true,
    fields: [
      ['createdAt', 'When', 'Date', 'date'],
      ['action', 'Event', 'Événement', 'code'],
      ['actorUserId', 'By', 'Par'],
    ],
  },
]

export const networkRecordDetails: Record<string, readonly RecordSection[]> = {
  'courier-detail': [
    {
      title: ['Rider profile', 'Profil du livreur'],
      path: 'courier',
      fields: [
        ['id', 'Rider reference', 'Référence du livreur'],
        ['displayName', 'Name', 'Nom'],
        ['status', 'Status', 'Statut', 'code'],
        ['workforceType', 'Employment type', 'Type de contrat', 'code'],
        ['vehicleType', 'Vehicle', 'Véhicule', 'code'],
        ['activeMissionCount', 'Active deliveries', 'Livraisons en cours', 'count'],
      ],
    },
    { ...accessHistory, title: ['Employment changes', 'Modifications du contrat'] },
  ],
  'courier-availability': [
    {
      title: ['Dispatch availability', 'Disponibilité pour les livraisons'],
      fields: [
        ['status', 'Status', 'Statut', 'code'],
        ['pausedReason', 'Reason for pause', 'Motif de la suspension'],
        ['pausedAt', 'Paused since', 'Suspendue depuis le', 'date'],
        ['pausedUntil', 'Paused until', 'Suspendue jusqu’au', 'date'],
      ],
    },
  ],
  'courier-pay-overview': [
    {
      title: ['Recorded pay', 'Rémunération enregistrée'],
      path: 'payOverview',
      fields: [
        ['earnedTotalCfa', 'Total earned', 'Total gagné', 'money'],
        ['availableBalanceCfa', 'Available balance', 'Solde disponible', 'money'],
        ['onHoldCfa', 'On hold', 'Montant retenu', 'money'],
        ['reviewRequiredCfa', 'Needs review', 'À examiner', 'money'],
        ['unverifiedTransferCfa', 'Unconfirmed transfers', 'Virements non confirmés', 'money'],
        ['settledMissionCount', 'Deliveries accounted for', 'Livraisons comptabilisées', 'count'],
      ],
    },
  ],
  'courier-enrollment': [
    {
      title: ['Enrollment', 'Inscription'],
      path: 'courier',
      fields: [
        ['id', 'Rider reference', 'Référence du livreur'],
        ['createdAt', 'Registered', 'Inscrit le', 'date'],
      ],
    },
    {
      title: ['Enrollment history', 'Historique de l’inscription'],
      path: 'history',
      timeline: true,
      fields: [
        ['createdAt', 'When', 'Date', 'date'],
        ['actorUserId', 'Registered by', 'Inscrit par'],
        ['workforceType', 'Employment type', 'Type de contrat', 'code'],
        ['vehicleType', 'Vehicle', 'Véhicule', 'code'],
        ['reason', 'Reason', 'Motif'],
      ],
    },
  ],
  'user-access-management': [
    {
      title: ['Account access', 'Accès au compte'],
      path: 'user',
      fields: [
        ['id', 'Account reference', 'Référence du compte'],
        ['displayName', 'Name', 'Nom'],
        ['email', 'Email address', 'Adresse e-mail'],
        ['status', 'Account status', 'Statut du compte', 'code'],
        ['active', 'Account enabled', 'Compte actif'],
        ['roles', 'Roles', 'Rôles', 'role-list'],
      ],
    },
    {
      title: ['Shop memberships', 'Appartenances aux boutiques'],
      path: 'memberships',
      fields: [
        ['merchantId', 'Shop', 'Boutique'],
        ['role', 'Role', 'Rôle', 'code'],
        ['active', 'Active', 'Active'],
      ],
    },
    accessHistory,
  ],
  'merchant-memberships': [
    {
      title: ['Shop access', 'Accès à la boutique'],
      fields: [['merchantId', 'Shop reference', 'Référence de la boutique']],
    },
    {
      title: ['Members', 'Membres'],
      path: 'memberships',
      fields: [
        ['userId', 'Account', 'Compte'],
        ['role', 'Role', 'Rôle', 'code'],
        ['active', 'Active', 'Actif'],
      ],
    },
    accessHistory,
  ],
  'owner-accounts': [
    {
      title: ['Personnel profile', 'Profil du personnel'],
      path: 'record',
      fields: [
        ['name', 'Name', 'Nom'],
        ['email', 'Email address', 'Adresse e-mail'],
        ['phoneNumber', 'Phone', 'Téléphone'],
        ['status', 'Status', 'Statut', 'code'],
        ['roles', 'Roles', 'Rôles', 'role-list'],
      ],
    },
    profileHistory,
  ],
  'owner-merchants': [
    {
      title: ['Merchant profile', 'Profil du commerçant'],
      path: 'record',
      fields: [
        ['name', 'Shop name', 'Nom de la boutique'],
        ['status', 'Status', 'Statut', 'code'],
      ],
    },
    profileHistory,
  ],
  'owner-couriers': [
    {
      title: ['Rider profile', 'Profil du livreur'],
      path: 'record',
      fields: [
        ['vehicleType', 'Vehicle', 'Véhicule', 'code'],
        ['status', 'Status', 'Statut', 'code'],
      ],
    },
    profileHistory,
  ],
  'owner-hubs': [
    {
      title: ['Relay point profile', 'Profil du point relais'],
      path: 'record',
      fields: [
        ['name', 'Relay point name', 'Nom du point relais'],
        ['status', 'Status', 'Statut', 'code'],
      ],
    },
    profileHistory,
  ],
  'account-deletion-case': [
    {
      title: ['Deletion request', 'Demande de suppression'],
      fields: [
        ['userId', 'Account', 'Compte'],
        ['status', 'Status', 'Statut', 'code'],
        ['requestedAt', 'Requested', 'Demandée le', 'date'],
        ['reviewedAt', 'Last reviewed', 'Dernier examen', 'date'],
      ],
    },
    {
      title: ['Review decisions', 'Décisions prises'],
      path: 'reviewHistory',
      timeline: true,
      fields: [
        ['occurredAt', 'When', 'Date', 'date'],
        ['status', 'Decision', 'Décision', 'code'],
        ['actorUserId', 'By', 'Par'],
        ['reason', 'Reason', 'Motif'],
        ['completionEvidence', 'Completion reference', 'Référence de clôture'],
      ],
    },
  ],
  'merchant-store-settings': [
    {
      title: ['Current availability', 'Disponibilité actuelle'],
      fields: [
        ['openStatus', 'Shop status', 'Statut de la boutique', 'code'],
        ['canAcceptOrders', 'Accepting orders', 'Accepte les commandes'],
        ['closureReason', 'Reason for closure', 'Motif de fermeture'],
      ],
    },
  ],
  'relay-site-detail': [
    {
      title: ['Relay point and operator', 'Point relais et responsable'],
      path: 'site',
      fields: [
        ['id', 'Relay point reference', 'Référence du point relais'],
        ['name', 'Name', 'Nom'],
        ['status', 'Status', 'Statut', 'code'],
        ['operatorDisplayName', 'Assigned operator', 'Responsable affecté'],
        ['neighborhood', 'Neighborhood', 'Quartier'],
        ['city', 'City', 'Ville'],
      ],
    },
    {
      ...accessHistory,
      title: ['Operator assignments', 'Affectations des responsables'],
    },
  ],
  'relay-parcels': relayParcelSections.slice(0, 3),
  'relay-parcel-detail': relayParcelSections,
  'relay-overdue': relayParcelSections.slice(0, 3),
  returns: returnSections.slice(0, 1),
  'return-detail': returnSections,
}
