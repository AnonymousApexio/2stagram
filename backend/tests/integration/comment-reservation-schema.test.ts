import { expect, it } from 'vitest';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
} from './database-helpers.ts';

it('should_reject_invalid_claims_when_storage_is_written_directly', () => {
  const db = createTestDatabase();
  try {
    insertTwoUsers(db);
    insertValid(db, 'posts');
    insertValid(db, 'comments');
    const start = new Date('2026-12-01T12:00:00.000Z');
    const end = new Date('2026-12-02T12:00:00.000Z');
    const insert = db.prepare(
      'insert into comment_idempotency_reservations(user_id,key,request_hash,comment_id,created_at,expires_at) values(2,?,?,?,?,?)',
    );
    const hash = 'a'.repeat(64);
    const issue = (
      key: string,
      digest = hash,
      id = 1,
      expiry = end.toISOString(),
    ) => insert.run(key, digest, id, start.toISOString(), expiry);
    expect(() => issue('')).toThrow(/CHECK/);
    expect(() => issue('a'.repeat(129))).toThrow(/CHECK/);
    expect(() => issue('k', 'x'.repeat(64))).toThrow(/CHECK/);
    expect(() => issue('k', hash, 2)).toThrow(/FOREIGN KEY/);
    expect(() => issue('k', hash, 1, start.toISOString())).toThrow(/CHECK/);
    expect(issue('k'.repeat(128)).changes).toBe(1);
    expect(() => issue('k'.repeat(128))).toThrow(/UNIQUE/);
    db.exec('delete from comments');
    expect(
      db
        .prepare('select count(*) from comment_idempotency_reservations')
        .pluck()
        .get(),
    ).toBe(0);
  } finally {
    db.close();
  }
});
