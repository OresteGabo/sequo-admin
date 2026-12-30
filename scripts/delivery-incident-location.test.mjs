import assert from 'node:assert/strict'
import test from 'node:test'
import { deliveryIncidentLocation } from '../src/deliveryIncidentLocation.ts'

test('formats reported coordinates and rounds accuracy up to a metre', () => {
  assert.deepEqual(deliveryIncidentLocation({ latitude: 6.1456781, longitude: 1.223456, accuracyMeters: 12.6 }), {
    coordinates: '6.14568, 1.22346', accuracyMeters: 13,
  })
})

test('does not infer coordinates from missing or malformed incident data', () => {
  for (const input of [undefined, [], {}, { latitude: 6.15 }, { latitude: '6.15', longitude: 1.2 },
    { latitude: -91, longitude: 1.2 }, { latitude: NaN, longitude: 1.2 }, { latitude: 6.15, longitude: Infinity },
    { latitude: 6.15, longitude: 181 }]) {
    assert.equal(deliveryIncidentLocation(input), null)
  }
})

test('valid coordinates remain visible when the accuracy was not reported', () => {
  for (const accuracyMeters of [undefined, null, 0, -5, '20', Infinity]) {
    assert.deepEqual(deliveryIncidentLocation({ latitude: 0, longitude: 0, accuracyMeters }), {
      coordinates: '0.00000, 0.00000', accuracyMeters: undefined,
    })
  }
})
