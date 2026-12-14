import assert from 'node:assert/strict'
import test from 'node:test'
import { activityActionLabel, activityResultLabel, isOperationalActivity } from '../src/activityHistory.ts'

test('activity hides the reference resolver and retains operational and sign-in events', () => {
  const rows = [
    { action: 'POST /api/references/resolve', phase: 'STARTED' },
    { action: 'POST /api/references/resolve', phase: 'HTTP_SUCCEEDED' },
    { action: 'POST /api/references/resolve', phase: 'HTTP_FAILED' },
    { action: 'PUT /api/admin/web/users/{userId}/access', phase: 'HTTP_SUCCEEDED' },
    { action: 'ADMIN_AUTH LOGIN_REQUEST_EXCHANGED', phase: 'AUTH_EVENT' },
    { action: 'POST /api/references/resolve-batch', phase: 'HTTP_FAILED' },
  ]

  assert.deepEqual(rows.filter(isOperationalActivity), rows.slice(3))
})

test('activity describes business actions and sign-ins in both workspace languages', () => {
  const accountAction = 'PUT /api/admin/web/users/{userId}/access'
  assert.equal(activityActionLabel(accountAction, 'en'), 'Change account access')
  assert.equal(activityActionLabel(accountAction, 'fr'), 'Modifier l’accès au compte')
  assert.equal(activityActionLabel('PUT /api/admin/web/relay-sites/{id}/operator', 'en'), 'Assign relay operator')
  assert.equal(activityActionLabel('DELETE /api/admin/web/relay-sites/{relayPointId}/operator', 'en'), 'Remove relay operator assignment')
  assert.equal(activityActionLabel('ADMIN_AUTH LOGIN_REQUEST_EXCHANGED', 'en'), 'Admin signed in')
  assert.equal(activityActionLabel('ADMIN_AUTH LOGIN_REQUEST_EXCHANGED', 'fr'), 'Connexion admin réussie')
})

test('unmapped activity never exposes a raw route or internal action code', () => {
  assert.equal(activityActionLabel('POST /api/admin/web/relay-sites/{id}/deposits', 'en'), 'Relay point activity')
  assert.equal(activityActionLabel('POST /api/rider/missions/{missionId}/pickup/start', 'fr'), 'Activité des livreurs')
  assert.equal(activityActionLabel('DELETE /api/unrecognized-domain/{internalId}', 'fr'), 'Activité enregistrée')
  assert.equal(activityActionLabel('ADMIN_AUTH toString', 'en'), 'Admin sign-in activity')
  assert.equal(activityActionLabel(undefined, 'en'), 'Recorded activity')
})

test('request outcomes keep starting, acceptance and failure distinct', () => {
  assert.equal(activityResultLabel('STARTED', 'en'), 'Started')
  assert.equal(activityResultLabel('HTTP_SUCCEEDED', 'en'), 'Request accepted')
  assert.equal(activityResultLabel('HTTP_FAILED', 'en'), 'Request failed')
  assert.equal(activityResultLabel('HTTP_FAILED', 'fr'), 'Échec de la demande')
  assert.equal(activityResultLabel('AUTH_EVENT', 'en'), 'Sign-in event')
  assert.equal(activityResultLabel(503, 'en'), 'No result recorded')
})

test('sign-in summaries show the recorded stage and final result in both languages', () => {
  const stages = [
    ['LOGIN_REQUEST_CREATED', 'Approval requested', 'Approbation demandée'],
    ['LOGIN_REQUEST_APPROVAL_CODE_REJECTED', 'Code rejected', 'Code refusé'],
    ['LOGIN_REQUEST_APPROVED', 'Approved', 'Approuvée'],
    ['LOGIN_REQUEST_EXCHANGED', 'Completed', 'Terminée'],
    ['LOGIN_REQUEST_REJECTED', 'Denied', 'Refusée'],
    ['LOGIN_REQUEST_EXPIRED', 'Expired', 'Expirée'],
    ['EMAIL_OTP_VERIFIED', 'Completed', 'Terminée'],
  ]
  for (const [event, english, french] of stages) {
    assert.equal(activityResultLabel('AUTH_EVENT', 'en', `ADMIN_AUTH ${event}`), english)
    assert.equal(activityResultLabel('AUTH_EVENT', 'fr', `ADMIN_AUTH ${event}`), french)
  }
  assert.equal(activityResultLabel('AUTH_EVENT', 'fr', 'ADMIN_AUTH future_event'), 'Événement de connexion')
  assert.equal(activityResultLabel('HTTP_FAILED', 'en', 'ADMIN_AUTH LOGIN_REQUEST_EXCHANGED'), 'Request failed')
})

test('failed sign-in operations are recognizable without showing the route', () => {
  assert.equal(activityActionLabel('POST /api/admin-auth/mobile/login-requests/qr/preview', 'en'), 'Check sign-in QR code')
  assert.equal(activityActionLabel('POST /api/admin-auth/mobile/login-requests/qr/approve', 'fr'), 'Approuver la connexion par code QR')
  assert.equal(activityActionLabel('POST /api/admin-auth/login-requests/{requestId}/exchange', 'en'), 'Complete Admin sign-in')
  assert.equal(activityActionLabel('POST /api/admin-auth/email-codes/verify', 'fr'), 'Vérifier le code de connexion reçu par e-mail')
})
