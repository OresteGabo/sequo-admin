import assert from 'node:assert/strict'
import test from 'node:test'
import { readWorkspaceSection, workspacePath, workspaceSections } from '../src/workspaceRoutes.ts'

const read = (url) => readWorkspaceSection(new URL(url, 'https://admin.example'))

test('all workspace sections have a clean, directly readable path', () => {
  for (const section of workspaceSections) {
    const path = workspacePath(section)
    assert.equal(read(path), section)
    assert.equal(read(`${path}/`), section)
    assert.equal(read(`${path}?from=bookmark#notes`), section)
  }
  assert.equal(read('/'), 'dashboard')
})

test('legacy bookmarks resolve from the root without overriding a clean path', () => {
  for (const section of workspaceSections) assert.equal(read(`/#${section}`), section)
  assert.equal(read('/index.html#orders'), 'orders')
  assert.equal(read('/?from=bookmark#/payments'), 'payments')
  assert.equal(read('/#orders/legacy-detail'), 'orders')
  assert.equal(read('/orders#payments'), 'orders')
})

test('unknown paths, assets and API endpoints are not workspace routes', () => {
  for (const path of ['/unknown', '/#unknown/../orders', '/api/orders', '/assets/index.js', '/orders/123', '/relay-operator.html', '/unknown#orders']) {
    assert.equal(read(path), path.startsWith('/#') ? 'dashboard' : undefined)
  }
})
