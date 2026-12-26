import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressOf, placeOf } from '../web/src/lib/address.js';

test('every place in the app has an address that leads back to it', () => {
  for (const place of [
    { kind: 'room', roomId: 'e7tBFit4ghno' },
    { kind: 'room', roomId: '-_a9Bc-_0Z1x' },
    { kind: 'room', roomId: null },
    { kind: 'approvals' },
    { kind: 'archived' },
    { kind: 'settings' },
  ] as const) {
    assert.deepEqual(placeOf(addressOf(place)), place);
  }
  assert.equal(addressOf({ kind: 'room', roomId: 'e7tBFit4ghno' }), '/room/e7tBFit4ghno');
  assert.deepEqual(placeOf('/room/e7tBFit4ghno/'), { kind: 'room', roomId: 'e7tBFit4ghno' });
});

test('an address outside the app leads to no place in it', () => {
  for (const path of ['/join', '/pair', '/privacy', '/room', '/room/', '/room/a/b', '/room/a.b', '//evil.example', '/approvals/x', '']) {
    assert.equal(placeOf(path), null, path);
  }
});
