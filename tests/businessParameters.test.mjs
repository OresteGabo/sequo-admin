import assert from 'node:assert/strict'
import test from 'node:test'
import { localizeAdminReadGroup, readAdminSection, subscriptionPlanSummary } from '../src/adminReads.ts'

const base = {
  defaultCommissionRateBps: 1500, commissionOverrideCount: 2, relayStorageFeeAssessmentCount: 4,
  relayExcludedProductPolicySource: 'RelayParcelPolicy', returnWindowPolicySource: 'CustomerReturnPolicy',
}
const pricing = { active: { profile: 'LOCAL_FIXTURE_ONLY', minimumDeliveryFeeCfa: 490, extraKmFeeCfa: 120, includedKm: 6, effectiveFrom: '2026-11-08T00:00:00Z' } }
const plan = 'PENDING_APPROVAL; configured discount 12%; monthly price 5000 CFA; monthly discount cap 750 CFA; loyalty 5% after 8 months (verified continuous paid tenure required; startedAt alone is insufficient).'
const values = {
  'minimum-delivery-price': { 'Minimum delivery charge': '490 CFA', 'Included distance': '6 km', 'Active profile': 'LOCAL_FIXTURE_ONLY' },
  'extra-kilometer-price': { 'Additional kilometer charge': '120 CFA', Rounding: 'Distance rounds up; extra charge starts above 6 km.' },
  'merchant-commissions': { 'Runtime default': '1500 basis points', 'Allowed range': '500–1500 basis points', 'Persisted overrides': '2', Precedence: 'MerchantCommissionPolicy default' },
  'subscriber-discounts': { 'Approved active plans': '0', 'Active plans awaiting approval': '1', 'Plan internal-plan-1': plan, 'Customer eligibility': 'Legacy ACTIVE alone grants no discount.' },
  'referral-credits': { 'Effective new award': '0 CFA', 'Configured new award': '300 CFA', 'New award policy enabled': 'false', 'Award expiry': '5 days' },
  'bargaining-attempts': { 'Customer attempts': '6', 'Merchant counteroffers': '4' },
  'bargaining-price-lock': { 'New accepted-price lock': '18 hours' },
  'return-window': { 'Current request window': '75 hours', Boundary: 'Authoritative persisted handoff' },
  'relay-custody': { 'New deposit fee threshold': 'Strictly after PT240H from deposit', 'Review threshold': 'At PT744H from deposit', 'Review scheduler enabled': 'true' },
  'excluded-product-categories': { 'Relay exclusions': 'Food, Sensitive', 'Additional configured return exclusions': 'None configured; no blanket food-return ban inferred.', 'Click and collect return routing': 'PENDING' },
}
const parameters = Object.entries(values).map(([key, effectiveValues], index) => ({
  reference: 131 + index, key, label: `Fixture parameter ${131 + index}`,
  state: index === 3 ? 'PENDING_APPROVAL' : 'CONFIGURED',
  effectiveValues, source: 'ExampleService.resolve() uses database_table',
  changeAuthority: 'SUPER_ADMIN',
  changeProcedure: 'GET /api/internal',
  verification: 'Readback and regression',
  pendingDecision: index === 3 ? 'Written approval required before activation.' : null,
}))

test('settings show live values in both languages without reproducing the engineering runbook', async () => {
  const groups = await readAdminSection('settings', async path => path.endsWith('/delivery-pricing')
    ? pricing : { ...base, parameters, generatedAt: '2026-11-08T00:00:00Z' })
  assert.equal(groups.length, 12)
  assert.equal(groups[0].rows[0].cells[1], '490 CFA')
  assert.deepEqual(groups.slice(2).map(group => group.policyKey), Object.keys(values))
  for (const language of ['en', 'fr']) {
    const visible = groups.map(group => {
      const shown = localizeAdminReadGroup(group, language)
      return [shown.title, shown.summary, shown.policyState, ...shown.columns, ...shown.rows.flatMap(row => row.cells)]
    })
    assert.doesNotMatch(JSON.stringify(visible), /ExampleService|database_table|SUPER_ADMIN|\/api\/|Readback and regression|Fixture parameter|basis points|internal-plan-1|startedAt|LOCAL_FIXTURE_ONLY|PT240H/i)
  }
  assert.equal(groups[4].rows[0].cells[1], '15%')
  assert.equal(groups[4].rows[1].cells[1], '5%–15%')
  assert.equal(localizeAdminReadGroup(groups[4], 'fr').rows[0].cells[1].replace(/\s+/gu, ' '), '15 %')
  assert.equal(groups[5].policyState, 'Awaiting approval')
  assert.match(groups[5].rows.find(row => row.cells[0] === 'Plan 1').cells[1], /12%.*5,000 CFA.*750 CFA.*5%.*8 consecutive paid months/)
  assert.match(subscriptionPlanSummary('fr', plan), /En attente d’approbation.*12\s*%.*750 CFA/)
  assert.equal(groups[6].rows[0].cells[1], '0 CFA')
  assert.equal(groups[6].rows[1].cells[1], '300 CFA')
  assert.match(groups[10].rows[0].cells[1], /More than 10 days/)
  assert.match(groups[10].rows[1].cells[1], /31 days/)
  assert.equal(localizeAdminReadGroup(groups[11], 'fr').rows[2].cells[1], 'Lieu de retour à confirmer')
})

test('older server responses report the unavailable inventory without manufacturing approved values', async () => {
  const groups = await readAdminSection('settings', async path => path.endsWith('/delivery-pricing') ? pricing : base)
  assert.equal(groups.length, 2)
  assert.match(groups[1].summary, /unavailable/)
  assert.equal(groups[0].rows[1].cells[1], '120 CFA')
})

test('failed authenticated parameter read propagates without retaining a successful pricing fragment', async () => {
  await assert.rejects(readAdminSection('settings', async path => {
    if (path.endsWith('/delivery-pricing')) return pricing
    throw new Error('Session expired')
  }), /Session expired/)
})
