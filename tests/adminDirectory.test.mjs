import assert from 'node:assert/strict'
import test from 'node:test'
import { readAdminDirectory } from '../src/adminDirectory.ts'
import { readAdminControl } from '../src/adminControls.ts'

test('users search and role filtering run on the server for the selected page', async () => {
  const record = { id: 'beyond-first-page', roles: ['CUSTOMER'] }
  const response = await readAdminDirectory('users', { query: ' name+one@example.test ', page: 2, role: 'CUSTOMER' }, async path => {
    assert.equal(path, '/api/admin/web/users/search?page=2&limit=50&q=name%2Bone%40example.test&role=CUSTOMER')
    return { items: [record], page: 2, limit: 50, hasNext: true }
  })
  assert.deepEqual(response, { items: [record], page: 2, limit: 50, hasNext: true })
})

test('the Users directory combines server filters and rejects unfiltered results from older APIs', async () => {
  const filters = { query: '', page: 0, group: 'merchants', state: 'active', role: 'MERCHANT_STAFF', includeCounts: true }
  const oldPage = { items: [{ id: 'outside-the-filter' }], page: 0, limit: 50, hasNext: false }
  await assert.rejects(readAdminDirectory('users', filters, async path => {
    const params = new URL(path, 'http://fixture.invalid').searchParams
    assert.deepEqual(Object.fromEntries(params), {
      page: '0', limit: '50', role: 'MERCHANT_STAFF', group: 'merchants', state: 'active', includeCounts: 'true',
    })
    return oldPage
  }), /filter is unavailable/)
  const counts = { all: 56, customers: 50, relay: 2, merchants: 2, admins: 1 }
  const currentPage = { items: [{ id: 'merchant-fixture' }], page: 0, limit: 50, hasNext: false, counts }
  assert.deepEqual(await readAdminDirectory('users', filters, async () => currentPage), currentPage)
})

test('merchant directory does not turn a mismatched or malformed page into an empty result', async () => {
  for (const payload of [[], { items: [], page: 0, limit: 50, hasNext: false }, { items: [{}], page: 1, limit: 50, hasNext: false }]) {
    await assert.rejects(readAdminDirectory('merchants', { query: '', page: 1 }, async () => payload), /invalid directory page/)
  }
  const empty = await readAdminDirectory('merchants', { query: '', page: 1 }, async path => {
    assert.equal(path, '/api/admin/web/merchants/search?page=1&limit=50')
    return { items: [], page: 1, limit: 50, hasNext: false }
  })
  assert.deepEqual(empty.items, [])
})

test('merchant search forwards a shop support reference and preserves the record identities', async () => {
  const record = { id: 'merchant-fixture', publicReference: 'VAB-CDE-FVD', supportReference: 'TOKOIN-4827' }
  const response = await readAdminDirectory('merchants', { query: ' Tokoin-4827 ', page: 0 }, async path => {
    assert.equal(path, '/api/admin/web/merchants/search?page=0&limit=50&q=Tokoin-4827')
    return { items: [record], page: 0, limit: 50, hasNext: false }
  })
  assert.deepEqual(response.items, [record])
})

test('generic directory workspaces consume the same paginated API', async () => {
  const result = await readAdminControl('users', { q: 'confirm-test', page: 1, limit: 30, role: 'COURIER' }, async path => {
    assert.equal(path, '/api/admin/web/users/search?q=confirm-test&page=1&limit=30&role=COURIER')
    return { items: [{ id: 'rider-a' }], page: 1, limit: 30, hasNext: false }
  })
  assert.equal(result.rows[0].id, 'rider-a')
})
