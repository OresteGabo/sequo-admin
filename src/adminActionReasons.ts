export type AdminReasonSuggestion = readonly [english: string, french: string]

const suspendAccount: readonly AdminReasonSuggestion[] = [
  ['Sign-in suspended pending an account security review.', 'Accès suspendu dans l’attente d’un examen de la sécurité du compte.'],
  ['Operational access is no longer required.', 'L’accès opérationnel n’est plus nécessaire.'],
  ['Sign-in suspended while account access is reviewed.', 'Accès suspendu pendant la vérification des droits du compte.'],
]
const restoreAccount: readonly AdminReasonSuggestion[] = [
  ['Account access review completed and sign-in approved.', 'Vérification des droits terminée et accès approuvé.'],
  ['Account security review completed and sign-in approved.', 'Examen de la sécurité du compte terminé et accès approuvé.'],
]
const pauseRider: readonly AdminReasonSuggestion[] = [
  ['Rider requested a temporary pause.', 'Le livreur a demandé une pause temporaire.'],
  ['Vehicle unavailable for new assignments.', 'Véhicule indisponible pour les nouvelles missions.'],
  ['Dispatch paused pending an operational review.', 'Affectations suspendues dans l’attente d’un examen opérationnel.'],
]
const resumeRider: readonly AdminReasonSuggestion[] = [
  ['Rider confirmed availability for new assignments.', 'Le livreur a confirmé sa disponibilité pour de nouvelles missions.'],
  ['Operational review completed.', 'Examen opérationnel terminé.'],
]
const removeProfile: readonly AdminReasonSuggestion[] = [
  ['Service ended and outstanding work has been reviewed.', 'Service terminé et activités en cours vérifiées.'],
  ['Profile withdrawn from service on request.', 'Profil retiré du service sur demande.'],
]
const restoreProfile: readonly AdminReasonSuggestion[] = [
  ['Eligibility reviewed and return to service approved.', 'Admissibilité vérifiée et reprise du service approuvée.'],
  ['Service resumed following an operational review.', 'Service repris après un examen opérationnel.'],
]
const removeOperator: readonly AdminReasonSuggestion[] = [
  ['Relay operator is no longer assigned to this site.', 'L’opérateur du point relais n’est plus affecté à ce site.'],
  ['Operator assignment ended after handover review.', 'Affectation terminée après vérification de la passation.'],
]

export function adminReasonSuggestions(controlId?: string, actionId?: string): readonly AdminReasonSuggestion[] {
  if (controlId === 'user-access-management') {
    if (actionId === 'suspend') return suspendAccount
    if (actionId === 'restore') return restoreAccount
  }
  if (controlId === 'courier-availability') {
    if (actionId === 'pause') return pauseRider
    if (actionId === 'unpause') return resumeRider
  }
  if (controlId === 'owner-couriers' || controlId === 'owner-merchants' || controlId === 'owner-hubs') {
    if (actionId === 'archive') return removeProfile
    if (actionId === 'restore') return restoreProfile
  }
  if ((controlId === 'relay-site-detail' || controlId === 'relay-site-management') && actionId === 'remove-operator') return removeOperator
  return []
}
