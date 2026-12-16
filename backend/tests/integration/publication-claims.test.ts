import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPublicationRepository } from '../../src/repositories/publication-repository.ts';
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

it('should_allow_reusing_an_expired_key_without_replaying_the_previous_video', () => {
  const { repository } = createPublicationRepository(
    database,
    () => new Date(now),
  );
  const pending = repository.claimCreation(request);
  if (pending.state !== 'claimed') throw new Error('Expected initial lease.');
  const key = '11111111-1111-4111-8111-111111111111.mp4';
  repository.queueCleanup({ key, notBefore: now + 3600000 });
  const result = repository.completeCreation(pending.claim, {
    user_id: '1',
    caption: null,
    createdAt: VALID_AT,
    updatedAt: VALID_AT,
    visibility: 'public',
    version: 1,
    media: {
      key,
      mimeType: 'video/mp4',
      size: 1024,
      width: null,
      height: null,
    },
  });
  expect(result).toMatchObject({
    media: { key, mimeType: 'video/mp4', size: 1024 },
  });
  expect(repository.claimCreation(request).state).toBe('replay');
  const next = repository.claimCreation({
    ...request,
    now: request.expiresAt,
    expiresAt: request.expiresAt + 86400000,
    fingerprint: 'b'.repeat(64),
  });
  expect(next.state).toBe('claimed');
  expect(
    database.prepare('SELECT post_id FROM idempotency_reservations').all(),
  ).toEqual([{ post_id: null }]);
  expect(
    database.prepare('SELECT media_type,file_format FROM media').get(),
  ).toEqual({ media_type: 'video', file_format: 'mp4' });
});
