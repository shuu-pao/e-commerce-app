import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifySyncError, NOT_OWNER } from './syncError.ts';

test('a request sent without a login asks for sign-in, not for the owner list', () => {
  // What the iPad got on 2026-12-16: its saved login was gone, so the upload went as a visitor.
  const e = { message: 'permission denied for function push_records', code: '42501', status: 401 };
  assert.deepEqual(classifySyncError(e), { kind: 'signedOut' });
});

test('a real login missing from the owner list says so', () => {
  const e = { message: 'new row violates row-level security policy for table "records"', code: '42501', status: 403 };
  assert.deepEqual(classifySyncError(e), { kind: 'error', message: NOT_OWNER });
});

test('expired or revoked logins ask for sign-in', () => {
  assert.deepEqual(classifySyncError({ message: 'Invalid Refresh Token: Refresh Token Not Found', status: 400 }), { kind: 'signedOut' });
  assert.deepEqual(classifySyncError(new Error('Auth session missing!')), { kind: 'signedOut' });
});

test('no internet is not an error', () => {
  assert.deepEqual(classifySyncError(new TypeError('Load failed')), { kind: 'offline' });
  assert.deepEqual(classifySyncError({ message: 'TypeError: Failed to fetch' }), { kind: 'offline' });
});

test('anything else shows the server’s words', () => {
  assert.deepEqual(classifySyncError({ message: 'A record is larger than 4 MB', status: 400 }), {
    kind: 'error',
    message: 'Sync failed: A record is larger than 4 MB',
  });
});
