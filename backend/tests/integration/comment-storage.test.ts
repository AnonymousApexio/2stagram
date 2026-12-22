import { it, expect, afterEach, beforeEach } from 'vitest';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
} from './database-helpers.ts';
import { createCommentRepository } from '../../src/repositories/comments.ts';
import { purgeExpiredReservations } from '../../src/repositories/reservation-cleanup.ts';
const actor = { id: '2', role: 'user' } as const;
let db: ReturnType<typeof createTestDatabase>;
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'posts');
  insertValid(db, 'media');
});
afterEach(() => db.close());
const start = new Date('2026-12-01T12:00:00.000Z');
const end = new Date('2026-12-02T12:00:00.000Z');
function at(time: Date) {
  return createCommentRepository(db, () => time);
}
it('should_replace_an_expired_key_when_cleanup_has_not_run', () => {
  const first = at(start).create(actor, 1, { content: 'un' }, 'k');
  const before = at(new Date(end.getTime() - 1));
  expect(before.create(actor, 1, { content: 'un' }, 'k').status).toBe(200);
  expect(() => before.create(actor, 1, { content: 'deux' }, 'k')).toThrowError(
    expect.objectContaining({ status: 409 }),
  );
  const second = at(end).create(actor, 1, { content: 'deux' }, 'k');
  expect(second.status).toBe(201);
  expect(first.body.commentId).not.toBe(second.body.commentId);
  expect(
    db
      .prepare(
        'select key,created_at,expires_at from comment_idempotency_reservations',
      )
      .all(),
  ).toEqual([
    {
      key: 'k',
      created_at: end.toISOString(),
      expires_at: '2026-12-03T12:00:00.000Z',
    },
  ]);
});
it('should_keep_users_and_operations_separate_when_keys_match', () => {
  const store = at(start);
  store.create(actor, 1, { content: 'clé' }, 'k');
  store.create({ ...actor, id: '1' }, 1, { content: 'clé' }, 'k');
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(2);
  expect(
    db.prepare('select count(*) from idempotency_reservations').pluck().get(),
  ).toBe(0);
  db.exec('delete from comments');
  expect(
    db
      .prepare('select count(*) from comment_idempotency_reservations')
      .pluck()
      .get(),
  ).toBe(0);
});
it('should_purge_only_expired_rows_and_preserve_live_uploads', () => {
  at(start).create(actor, 1, { content: 'un' }, 'k');
  at(end).create(actor, 1, { content: 'deux' }, 'k2');
  const insert = db.prepare(
    'insert into idempotency_reservations(user_id,key,request_hash,post_id,created_at,heartbeat_at,expires_at) values(2,?, ?, ?, ?, ?, ?)',
  );
  for (const key of ['live', 'abandoned', 'completed']) {
    insert.run(
      key,
      'f'.repeat(64),
      key === 'completed' ? 1 : null,
      start.toISOString(),
      key === 'abandoned' ? start.toISOString() : end.toISOString(),
      end.toISOString(),
    );
  }
  purgeExpiredReservations(db, end);
  expect(
    db
      .prepare('select count(*) from comment_idempotency_reservations')
      .pluck()
      .get(),
  ).toBe(2);
  purgeExpiredReservations(db, new Date(end.getTime() + 1));
  expect(
    db
      .prepare('select key from comment_idempotency_reservations')
      .pluck()
      .all(),
  ).toEqual(['k2']);
  expect(
    db.prepare('select key from idempotency_reservations').pluck().all(),
  ).toEqual(['live']);
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(2);
});
it('should_rollback_when_a_concurrent_live_claim_prevents_the_upsert', () => {
  const store = at(start);
  store.create(actor, 1, { content: 'un' }, 'k');
  db.exec(`CREATE TEMP TRIGGER revive BEFORE INSERT ON comments
 BEGIN UPDATE comment_idempotency_reservations SET expires_at='2026-12-03T12:00:00.000Z',created_at='2026-12-02T12:00:00.000Z'; END`);
  expect(() => at(end).create(actor, 1, { content: 'deux' }, 'k')).toThrow();
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(1);
  expect(
    db
      .prepare('select expires_at from comment_idempotency_reservations')
      .pluck()
      .get(),
  ).toBe(end.toISOString());
});

it('should_recheck_access_when_a_successful_key_is_replayed_after_a_block', () => {
  const store = at(start);
  store.create(actor, 1, { content: 'ok' }, 'first');
  insertValid(db, 'blocks', { blocker_id: 1, blocked_id: 2 });
  expect(() => store.create(actor, 1, { content: 'ok' }, 'first')).toThrowError(
    expect.objectContaining({ status: 404 }),
  );
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(1);
});
