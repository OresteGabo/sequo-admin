import { t } from './adminLocale.ts'

export const merchantCancellationReviewMessage = 'SEQUO is reviewing a merchant cancellation request.'

const customerMessages: Record<string, readonly [string, string]> = {
  'Refund confirmation is unavailable.': ['Refund confirmation is unavailable.', 'La confirmation du remboursement est indisponible.'],
  'Paid, waiting for seller preparation': ['Paid, waiting for seller preparation', 'Payée, en attente de préparation par le commerçant'],
  'Paid, waiting for Sequo consolidation': ['Paid, waiting for Sequo consolidation', 'Payée, en attente de regroupement par Sequo'],
  'Paid, waiting for pickup readiness': ['Paid, waiting for pickup readiness', 'Payée, en attente de mise à disposition pour le retrait'],
  'Paid, waiting for Point de Relai routing': ['Paid, waiting to be routed to the relay point', 'Payée, en attente d’acheminement vers le point relais'],
  'Awaiting SEQUO consolidation': ['Awaiting Sequo consolidation', 'En attente de regroupement par Sequo'],
  'Cancelled by the merchant.': ['Cancelled by the merchant.', 'Annulée par le commerçant.'],
  'SEQUO is reviewing this order.': ['Sequo is reviewing this order.', 'Sequo examine cette commande.'],
  [merchantCancellationReviewMessage]: ['Sequo is reviewing a merchant cancellation request.', 'Sequo examine une demande d’annulation du commerçant.'],
  'Merchant confirmation expired; SEQUO review is required. Payment remains verified; no refund has been executed.': [
    'The merchant did not confirm in time. Sequo must review the order. Payment is still verified. No refund has been issued.',
    'Le commerçant n’a pas confirmé à temps. Sequo doit examiner la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Merchant confirmation was refused; SEQUO review is required. Payment remains verified; no refund has been executed.': [
    'The merchant declined confirmation. Sequo must review the order. Payment is still verified. No refund has been issued.',
    'Le commerçant a refusé la confirmation. Sequo doit examiner la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Cancelled: merchant confirmation expired. Payment remains verified; no refund has been executed.': [
    'The merchant did not confirm in time. Payment is still verified. No refund has been issued.',
    'Le commerçant n’a pas confirmé à temps. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
  'Cancelled: merchant declined confirmation. Payment remains verified; no refund has been executed.': [
    'The merchant declined the order. Payment is still verified. No refund has been issued.',
    'Le commerçant a refusé la commande. Le paiement reste vérifié. Aucun remboursement n’a été effectué.',
  ],
}

export function orderStatusMessage(value: unknown, status: unknown): string {
  const message = typeof value === 'string' ? value.trim() : ''
  if (!message || message.toUpperCase().replaceAll(' ', '_') === status) return ''
  return Object.hasOwn(customerMessages, message) ? t(...customerMessages[message]!) : ''
}
