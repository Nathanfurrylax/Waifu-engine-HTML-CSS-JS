import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeOAuthState,
  createOAuthState,
  signSessionJwt,
  verifySessionJwt,
} from './auth.ts';

test('HS256 JWT signs and verifies valid session payload', () => {
  const secret = 'test-secret-key-at-least-32-chars-long!!';
  const token = signSessionJwt('123456789012345678', 3600, secret);
  const payload = verifySessionJwt(token, secret);
  assert.ok(payload);
  assert.equal(payload.sub, 'discord:123456789012345678');
  assert.equal(payload.discordId, '123456789012345678');
});

test('JWT rejects tampered signatures and expired tokens', () => {
  const secret = 'test-secret-key-at-least-32-chars-long!!';
  const token = signSessionJwt('999', 3600, secret);
  assert.equal(verifySessionJwt(token + 'x', secret), null);
  assert.equal(verifySessionJwt(token, 'wrong-secret-key-of-different-value!!'), null);

  const expired = signSessionJwt('999', -10, secret);
  assert.equal(verifySessionJwt(expired, secret), null);
});

test('OAuth CSRF state is single-use and bound to nonce cookie', () => {
  const { state, nonce } = createOAuthState('popup');
  // Wrong nonce rejected
  assert.equal(consumeOAuthState(state, 'wrong-nonce').valid, false);
  // Already consumed on previous attempt (single-use anti-replay)
  assert.equal(consumeOAuthState(state, nonce).valid, false);

  const fresh = createOAuthState('redirect');
  const result = consumeOAuthState(fresh.state, fresh.nonce);
  assert.equal(result.valid, true);
  assert.equal(result.mode, 'redirect');
  assert.equal(consumeOAuthState(fresh.state, fresh.nonce).valid, false);
});
