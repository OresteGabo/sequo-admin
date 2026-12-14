import type { AdminLanguage } from './adminLocale.ts'

export type PaymentMode = 'test' | 'sandbox'

export function paymentMode(reference: unknown): PaymentMode | undefined {
  // These are the persisted checkout markers, independent of status or provider name.
  if (typeof reference !== 'string') return undefined
  if (reference.startsWith('TEST_NO_FUNDS:')) return 'test'
  if (reference.startsWith('KKIAPAY_SANDBOX:')) return 'sandbox'
}

export function paymentModeLabel(mode: PaymentMode | undefined, language: AdminLanguage): string {
  if (mode === 'test') {
    return language === 'fr' ? 'Session de test · aucun fonds débité' : 'Test checkout · no funds moved'
  }
  if (mode === 'sandbox') {
    return language === 'fr' ? 'Paiement en environnement de test · aucun fonds réel' : 'Sandbox payment · no live funds'
  }
  return ''
}

export function formatPaymentCfa(value: number, language: AdminLanguage, currency?: string | null): string {
  if (!Number.isFinite(value)) return language === 'fr' ? 'Montant indisponible' : 'Amount unavailable'
  const code = currency == null ? 'XOF'
    : typeof currency === 'string' ? currency.trim().toUpperCase().replace(/\s+/g, '') || 'XOF' : ''
  const amount = value.toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US')
  if (['XOF', 'CFA', 'FCFA'].includes(code)) return `${amount} CFA`
  if (/^[A-Z]{3}$/.test(code)) return `${amount} ${code}`
  return language === 'fr' ? `${amount} · devise indisponible` : `${amount} · currency unavailable`
}

const reconciliationLabels: Readonly<Record<string, readonly [string, string]>> = {
  PENDING: ['Verification pending', 'Vérification en attente'],
  FULFILLED: ['Order recorded', 'Commande enregistrée'],
  IGNORED: ['No change to the order', 'Aucune modification de la commande'],
  REVIEW_REQUIRED: ['Needs review', 'À examiner'],
  ERROR: ['Processing failed', 'Échec du traitement'],
  LEGACY_REVIEW_REQUIRED: ['Older payment needs review', 'Ancien paiement à examiner'],
}

const reasonLabels: Record<string, readonly [string, string]> = {
  pending_checkout_not_found: ['Payment session unavailable', 'Session de paiement introuvable'],
  test_checkout_is_not_provider_payment: ['Test payment', 'Paiement de test'],
  currency_mismatch: ['Currency differs from the order', 'La devise ne correspond pas à la commande'],
  provider_mismatch: ['Provider differs from the order', 'Le prestataire ne correspond pas à la commande'],
  payment_reference_mismatch: ['Payment references differ', 'Les références de paiement diffèrent'],
  amount_mismatch: ['Amount differs from the order', 'Le montant ne correspond pas à la commande'],
  terminal_event_after_completion: ['Provider status conflicts with the completed payment', 'Le statut du prestataire diffère du paiement terminé'],
  completed_checkout_provider_reference_mismatch: ['Provider references differ', 'Les références du prestataire diffèrent'],
  completed_checkout_without_order: ['No order found for this completed payment', 'Aucune commande trouvée pour ce paiement terminé'],
  provider_transaction_reference_already_used: ['Provider reference already used', 'Référence du prestataire déjà utilisée'],
  validated_payment_after_failed_checkout: ['Payment was verified after the session failed', 'Paiement vérifié après l’échec de la session'],
  validated_payment_after_cancelled_checkout: ['Payment was verified after cancellation', 'Paiement vérifié après l’annulation'],
  pending_after_completion: ['Provider still reports pending after completion', 'Le prestataire indique encore un paiement en attente après confirmation'],
  already_fulfilled: ['Order already recorded', 'Commande déjà enregistrée'],
  checkout_not_awaiting_webhook: ['This session no longer awaits a provider update', 'Cette session n’attend plus de mise à jour du prestataire'],
  webhook_still_pending: ['Provider confirmation pending', 'Confirmation du prestataire en attente'],
  payment_failed: ['Payment failed', 'Échec du paiement'],
  payment_cancelled: ['Payment cancelled', 'Paiement annulé'],
  order_fulfilled: ['Order recorded', 'Commande enregistrée'],
  processing_failed: ['The payment update could not be processed', 'La mise à jour du paiement n’a pas pu être traitée'],
  terminal_checkout_conflict: ['Provider status conflicts with the closed payment session', 'Le statut du prestataire diffère de la session de paiement clôturée'],
  verified_receipt_not_due: ['Waiting for the next payment check', 'En attente de la prochaine vérification du paiement'],
  verified_receipt_not_found: ['Payment update unavailable', 'Mise à jour de paiement introuvable'],
  receipt_already_processed: ['Payment update already processed', 'Mise à jour de paiement déjà traitée'],
  legacy_event_review_required: ['Older payment update needs review', 'Ancienne mise à jour de paiement à examiner'],
}

export function paymentReconciliationLabel(status: string | null | undefined, language: AdminLanguage): string {
  const match = status && Object.hasOwn(reconciliationLabels, status) ? reconciliationLabels[status] : undefined
  const labels = match ?? ['Outcome unavailable', 'Résultat indisponible'] as const
  return labels[language === 'fr' ? 1 : 0]
}

export function paymentReconciliationReason(reason: string, language: AdminLanguage): string {
  const match = Object.hasOwn(reasonLabels, reason) ? reasonLabels[reason] : undefined
  const labels = match ?? ['Reason unavailable', 'Motif indisponible'] as const
  return labels[language === 'fr' ? 1 : 0]
}
