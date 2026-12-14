import assert from 'node:assert/strict'
import test from 'node:test'
import { readAdminSignInQr } from '../src/adminSignInQr.ts'

function matrix(size = 29) {
  const rows = Array(size).fill('0'.repeat(size))
  rows[4] = '00001' + '0'.repeat(size - 5)
  return rows
}

test('reads square QR matrices with a quiet zone without retaining the source array', () => {
  const models = [matrix(), matrix(185)]
  for (const model of models) {
    const qr = readAdminSignInQr(model)
    assert.deepEqual(qr, model)
    assert.notEqual(qr, model)
  }
})

test('rejects unexpected dimensions, modules, row types, and missing quiet zones', () => {
  const invalid = [
    null, 'raw-approval-token', [], matrix(28), matrix(30), matrix(189),
    Array(29), matrix().map(() => '0'.repeat(29)),
    matrix().with(4, '0'.repeat(30)), matrix().with(4, 'opaque-token'),
    matrix().with(0, '00001' + '0'.repeat(24)),
    matrix().with(4, '10001' + '0'.repeat(24)),
    matrix().with(4, '00001' + '0'.repeat(23) + '1'),
  ]
  for (const value of invalid) assert.equal(readAdminSignInQr(value), undefined)
})
