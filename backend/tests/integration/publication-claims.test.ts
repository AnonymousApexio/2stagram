import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPublicationClaims } from '../../src/repositories/publication-claims.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  VALID_AT,
} from './database-helpers.ts';

let database: ReturnType<typeof createTestDatabase>;
const now = Date.parse(VALID_AT);
const request = {
  userId: '1',
  key: 'key',
  fingerprint: 'a'.repeat(64),
  now,
  expiresAt: now + 86_400_000,
};
beforeEach(() => {
  database = createTestDatabase();
  insertTwoUsers(database);
});
afterEach(() => database.close());

it('should_protect_active_lease_and_reject_a_stale_owner_after_takeover', () => {
  const claims = createPublicationClaims(database);
  const first = claims.claimCreation(request);
  if (first.state !== 'claimed') throw new Error('Expected initial lease.');
  const heartbeat = claims.refreshCreation(first.claim, now + 10_000);
  expect(heartbeat?.token).not.toBe(first.claim.token);
  expect(claims.claimCreation({ ...request, now: now + 39_999 })).toEqual({
    state: 'busy',
  });
  const newOwner = claims.claimCreation({ ...request, now: now + 40_001 });
  if (newOwner.state !== 'claimed')
    throw new Error('Expected an abandoned lease takeover.');
  expect(claims.refreshCreation(first.claim, now + 40_002)).toBeUndefined();
  claims.releaseCreation(first.claim);
  expect(claims.claimCreation({ ...request, now: now + 40_003 })).toEqual({
    state: 'busy',
  });
  expect(
    claims.complete(first.claim, () => {
      throw new Error('Lost lease reached creation.');
    }),
  ).toBe(false);
  claims.releaseCreation(newOwner.claim);
  expect(
    database.prepare('SELECT key FROM idempotency_reservations').all(),
  ).toEqual([]);
});

it('should_preserve_valid_reservation_when_same_key_has_a_different_payload', () => {
  const claims = createPublicationClaims(database);
  expect(claims.claimCreation(request).state).toBe('claimed');
  expect(
    claims.claimCreation({ ...request, fingerprint: 'b'.repeat(64) }),
  ).toEqual({ state: 'conflict' });
  expect(
    database.prepare('SELECT request_hash FROM idempotency_reservations').get(),
  ).toEqual({
    request_hash: request.fingerprint,
  });
});
