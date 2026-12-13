import type Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  VALID_AT,
  createTestDatabase,
  expectCheck,
  insertSocialFixtures,
  insertValid,
} from './database-helpers.ts';

let database: Database.Database;

beforeEach(() => {
  database = createTestDatabase();
  insertSocialFixtures(database);
});

function planOf(query: string): string {
  const plan = database.prepare(`EXPLAIN QUERY PLAN ${query}`).all() as {
    detail: string;
  }[];
  return plan.map((row) => row.detail).join(' ');
}

describe('blocks', () => {
  it('should_reject_block_when_account_blocks_itself', () => {
    expectCheck(
      () => insertValid(database, 'blocks', { blocked_id: 1 }),
      'ck_blocks_self',
    );
  });

  it('should_reject_block_when_pair_already_blocked_in_same_direction', () => {
    insertValid(database, 'blocks');
    expect(() => insertValid(database, 'blocks')).toThrow(
      'UNIQUE constraint failed',
    );
  });

  it('should_accept_block_when_other_account_blocks_back', () => {
    insertValid(database, 'blocks');
    expect(() =>
      insertValid(database, 'blocks', { blocker_id: 2, blocked_id: 1 }),
    ).not.toThrow();
  });

  it.each([
    [1, 2],
    [2, 1],
  ])('should_find_block_when_reading_pair_%i_%i', (a, b) => {
    insertValid(database, 'blocks');
    const found = database
      .prepare(
        `SELECT 1 FROM blocks
         WHERE (blocker_id = :a AND blocked_id = :b)
            OR (blocker_id = :b AND blocked_id = :a) LIMIT 1`,
      )
      .pluck()
      .get({ a, b });
    expect(found).toBe(1);
  });

  it('should_use_indexes_when_reading_blocks_both_ways', () => {
    expect(
      planOf(
        `SELECT 1 FROM blocks WHERE (blocker_id = 1 AND blocked_id = 2)
           OR (blocker_id = 2 AND blocked_id = 1) LIMIT 1`,
      ),
    ).not.toContain('SCAN');
    expect(
      planOf('SELECT blocker_id FROM blocks WHERE blocked_id = 1'),
    ).toContain('idx_blocks_blocked_id');
  });
});

describe('friendships', () => {
  const insertFriendship = (overrides: Record<string, string | number>) =>
    insertValid(database, 'friendships', overrides);

  it.each([
    [
      'pair_is_reversed',
      { low_user_id: 2, high_user_id: 1 },
      'ck_friendships_order',
    ],
    ['pair_is_one_account', { high_user_id: 1 }, 'ck_friendships_order'],
    ['requester_outside_pair', { requester_id: 3 }, 'ck_friendships_requester'],
    ['status_is_refused', { status: 'refused' }, 'ck_friendships_status'],
  ])('should_reject_friendship_when_%s', (_case, overrides, constraint) => {
    expectCheck(() => insertFriendship(overrides), constraint);
  });

  it('should_reject_request_when_pair_already_has_a_row', () => {
    insertFriendship({});
    expect(() => insertFriendship({ requester_id: 2 })).toThrow(
      'UNIQUE constraint failed',
    );
  });

  it('should_accept_new_request_when_previous_one_was_refused', () => {
    insertFriendship({});
    database
      .prepare(
        'DELETE FROM friendships WHERE low_user_id = 1 AND high_user_id = 2',
      )
      .run();
    expect(() => insertFriendship({ requester_id: 2 })).not.toThrow();
  });

  it('should_list_friends_from_both_columns_when_accepted', () => {
    insertFriendship({ status: 'accepted' });
    insertFriendship({
      low_user_id: 2,
      high_user_id: 3,
      requester_id: 3,
      status: 'accepted',
    });
    insertFriendship({ high_user_id: 3, requester_id: 3 });
    const friends = database
      .prepare(
        `SELECT CASE WHEN low_user_id = :id THEN high_user_id ELSE low_user_id END
         FROM friendships
         WHERE (low_user_id = :id OR high_user_id = :id) AND status = 'accepted'
         ORDER BY 1`,
      )
      .pluck()
      .all({ id: 2 });
    expect(friends).toEqual([1, 3]);
  });

  it('should_use_both_indexes_when_listing_friends', () => {
    const plan = planOf(
      `SELECT low_user_id FROM friendships
       WHERE (low_user_id = 2 OR high_user_id = 2) AND status = 'accepted'`,
    );
    expect(plan).toContain('idx_friendships_high_user_id');
    expect(plan).not.toContain('SCAN');
  });

  it('should_reject_date_when_milliseconds_missing', () => {
    expectCheck(
      () => insertFriendship({ requested_at: '2026-12-13T10:00:00Z' }),
      'ck_friendships_requested_at_format',
    );
    expectCheck(
      () =>
        insertValid(database, 'blocks', { created_at: '2026-12-13T10:00:00Z' }),
      'ck_blocks_created_at_format',
    );
  });

  it('should_store_request_date_when_valid', () => {
    insertFriendship({});
    const row = database.prepare('SELECT requested_at FROM friendships').get();
    expect(row).toEqual({ requested_at: VALID_AT });
  });
});
