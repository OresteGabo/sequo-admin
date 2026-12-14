import assert from 'node:assert/strict'
import test from 'node:test'
import { readFinanceSource } from '../src/financeReads.ts'
import { readAdminSection } from '../src/adminReads.ts'

const entry = (sourceType, sourceId, account, amountCfa) => ({ id: `${sourceId}:${account}`, sourceType, sourceId, account,
  direction: account === 'SequoDeliveryShortfallExpense' ? 'Debit' : 'Credit', amountCfa,
  merchantId: sourceType === 'OrderItem' ? 'merchant-1' : null, courierId: sourceType === 'DeliveryMission' ? 'courier-1' : null,
  relayPointId: null, workforceType: sourceType === 'DeliveryMission' ? 'Freelancer' : null,
  description: 'Persisted fixture entry', createdAt: '2026-11-08T12:00:00Z' })
const snapshot = { id: 'sub-1', orderId: 'order-1', merchantId: 'merchant-1', status: 'HANDED_TO_COURIER',
  itemSubtotalCfa: 4000, commissionRateBps: 1500, commissionCfa: 600, merchantNetCfa: 3400 }

test('mission finance shows posted courier payable separately from the SEQUO shortfall expense', async () => {
  const result = await readFinanceSource('DeliveryMission', 'mission:1', async path => {
    assert.equal(path, '/api/settlements/ledger?sourceType=DeliveryMission&sourceId=mission%3A1')
    return [entry('DeliveryMission', 'mission:1', 'CourierPayable', 400), entry('DeliveryMission', 'mission:1', 'SequoDeliveryShortfallExpense', 80)]
  })
  assert.deepEqual(result.ledger.map(item => [item.account, item.direction, item.amountCfa]), [['CourierPayable', 'Credit', 400], ['SequoDeliveryShortfallExpense', 'Debit', 80]])
  assert.equal(result.snapshot, null)
  assert.deepEqual(result.errors, [])
})

test('supported legacy ledger remains visible when its source has no merchant sub-order snapshot', async () => {
  const result = await readFinanceSource('OrderItem', 'legacy-line', async path => {
    if (path.startsWith('/api/merchant/')) throw new Error('Not found')
    return [entry('OrderItem', 'legacy-line', 'MerchantPayable', 3400), entry('OrderItem', 'legacy-line', 'SequoCommissionRevenue', 600)]
  })
  assert.equal(result.ledger.length, 2)
  assert.equal(result.snapshot, null)
  assert.match(result.errors.join(' '), /Commission details for this order are unavailable/)
})

test('failed ledger is unavailable rather than an invented zero balance while a valid frozen snapshot remains readable', async () => {
  const result = await readFinanceSource('OrderItem', 'sub-1', async path => {
    if (path.startsWith('/api/settlements/')) throw new Error('Service unavailable')
    return snapshot
  })
  assert.equal(result.ledger, null)
  assert.equal(result.snapshot.commissionRateBps, 1500)
  assert.equal(result.snapshot.merchantNetCfa, 3400)
  assert.match(result.errors.join(' '), /Accounting entries could not be loaded/)
})

test('a mismatched source response cannot replace the selected financial record', async () => {
  const result = await readFinanceSource('DeliveryMission', 'mission-1', async () => [entry('DeliveryMission', 'another-mission', 'CourierPayable', 900)])
  assert.equal(result.ledger, null)
  assert.equal(result.errors.length, 1)
})

test('deliveries expose recorded amounts including salaried zero without asserting a posted per-order payout', async () => {
  const groups = await readAdminSection('deliveries', async () => ({ missions: [{id:'mission-salary',deliveryCode:'delivery-salary',orderId:'order-1',courierId:'courier-salary',deliveryMode:'STANDARD',destinationType:'CUSTOMER_ADDRESS',status:'CREATED',updatedAt:'2026-11-08T12:00:00Z',assignmentWorkforceType:'SequoSalaried',customerDeliveryFeeCfa:320,courierFeeCfa:0,shortfallCfa:0}],merchantSubOrderCounts:{} }))
  const finance = groups.find(group => group.title === 'Recorded delivery amounts')
  assert.match(finance.summary, /an estimate/)
  assert.deepEqual(finance.rows[0].cells.slice(1), ['320 CFA', '0 CFA', '0 CFA'])
  assert.ok(finance.rows[0].details.some(detail => detail.label === 'Employment type' && detail.value === 'Sequo employee'))
})

test('stored accrual split and frozen commission remain distinct from a later merchant override', async () => {
  const payments = await readAdminSection('payments', async () => ({merchantPayouts:[{id:'payout-1',merchantId:'merchant-1',orderId:'order-1',sourceOrderItemId:'sub-1',publicReference:'F00-000-09J',merchantReference:'VAB-CDE-FVD',orderReference:'C12-345-6E6',merchantOrderReference:'MAB-CDE-FJZ',merchantNetCfa:3400,commissionCfa:600,platformMarginCfa:0,status:'HeldReturnWindow',activeReturnHold:true,activeDisputeHold:false}],webhookEvents:[]}))
  const payout = payments[0].rows[0]
  assert.deepEqual(payout.cells.slice(0, 4), ['VAB-CDE-FVD', 'C12-345-6E6', '3,400 CFA', 'On hold during return period'])
  assert.deepEqual(payout.details, [
    { label: 'Merchant order', value: 'MAB-CDE-FJZ' },
    { label: 'Commission', value: '600 CFA' },
    { label: 'Margin', value: '0 CFA' },
    { label: 'Hold for return', value: 'Active' },
  ])
  assert.doesNotMatch(JSON.stringify([payout.cells, payout.details]), /payout-1|merchant-1|order-1|sub-1/)
  const current = await readAdminSection('commissions', async () => ({defaultRateBps:1500,overrides:[{merchantId:'merchant-1',commissionRateBps:1000,reason:'Later approved override',updatedByUserId:'admin-1',actorReference:'A12-345-6BJ',updatedAt:'2026-11-08T13:00:00Z'}]}))
  assert.equal(current[0].rows[0].cells[1], '10%')
  assert.deepEqual(current[0].rows[0].details, [
    { label: 'Reason', value: 'Later approved override' }, { label: 'Changed by', value: 'A12-345-6BJ' },
  ])
  const frozen = await readFinanceSource('OrderItem','sub-1',async path => path.startsWith('/api/merchant/') ? snapshot : [])
  assert.equal(frozen.snapshot.commissionRateBps,1500)
  assert.equal(frozen.snapshot.commissionCfa,600)
})

test('older responses with missing finance amounts show unavailable instead of manufactured zero', async () => {
  const groups = await readAdminSection('payments',async()=>({merchantPayouts:[{id:'legacy-payout',merchantId:'merchant-1',orderId:'order-1',merchantNetCfa:3400,status:'Accrued',activeReturnHold:false,activeDisputeHold:false}],webhookEvents:[]}))
  assert.deepEqual(groups[0].rows[0].details, [
    { label: 'Commission', value: 'Unavailable' }, { label: 'Margin', value: 'Unavailable' },
  ])
})
