import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, ref } from 'vue'
import { AdminRequestError } from '../src/adminErrors.ts'
import { parseWorkspaceCapabilities, useWorkspaceCapabilities } from '../src/workspaceCapabilities.ts'

test('only recognized features can enable a workspace', () => {
  const capabilities = parseWorkspaceCapabilities({ features: ['live-map', 'future-feature', 'live-map', 'settlements'] })
  assert.deepEqual([...capabilities], ['live-map', 'settlements'])
  assert.throws(() => parseWorkspaceCapabilities({ features: ['live-map', true] }))
  assert.throws(() => parseWorkspaceCapabilities({}))
})

test('temporary errors preserve confirmed capabilities and an older API clears them', async () => {
  const account = ref('reviewer')
  const online = ref(true)
  const replies = [
    { features: ['rider-monitor', 'rider-payout-accounts'] },
    new AdminRequestError(503),
    new AdminRequestError(404),
  ]
  const paths = []
  const scope = effectScope()
  try {
    const capability = scope.run(() => useWorkspaceCapabilities(account, online, async path => {
      paths.push(path)
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      return reply
    }))
    assert.equal(capability.supports('rider-monitor'), false)
    await Promise.resolve()
    assert.equal(capability.supports('rider-monitor'), true)
    assert.equal(capability.supports('rider-payout-accounts'), true)
    await capability.refresh()
    assert.equal(capability.supports('rider-monitor'), true)
    await capability.refresh()
    assert.equal(capability.supports('rider-monitor'), false)
    assert.deepEqual(paths, Array(3).fill('/api/admin/web/workspace-capabilities'))
  } finally {
    scope.stop()
  }
})

test('a late response cannot enable workspaces for a different account and reconnect retries', async () => {
  const account = ref('first')
  const online = ref(true)
  const pending = []
  const scope = effectScope()
  try {
    const capability = scope.run(() => useWorkspaceCapabilities(account, online, () => new Promise(resolve => pending.push(resolve))))
    assert.equal(pending.length, 1)
    account.value = 'second'
    assert.equal(pending.length, 2)
    pending[0]({ features: ['kyc-verification'] })
    await Promise.resolve()
    assert.equal(capability.supports('kyc-verification'), false)
    pending[1]({ features: ['settlements'] })
    await Promise.resolve()
    assert.equal(capability.supports('settlements'), true)

    online.value = false
    assert.equal(capability.supports('settlements'), true)
    online.value = true
    assert.equal(pending.length, 3)
    pending[2]({ features: ['incidents'] })
    await Promise.resolve()
    assert.equal(capability.supports('settlements'), false)
    assert.equal(capability.supports('incidents'), true)
  } finally {
    scope.stop()
  }
})
