import type Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  VALID_AT,
  createTestDatabase,
  expectCheck,
  insertModerationFixtures,
  insertValid,
} from './database-helpers.ts';

type Overrides = Record<string, string | number | null>;

const LATER = '2026-11-24T12:00:00.000Z';

let database: Database.Database;
const insertReport = (overrides: Overrides) =>
  insertValid(database, 'reports', overrides);
const insertNotification = (overrides: Overrides) =>
  insertValid(database, 'notifications', overrides);

beforeEach(() => {
  database = createTestDatabase();
  insertModerationFixtures(database);
});

function planOf(query: string): string {
  const plan = database.prepare(`EXPLAIN QUERY PLAN ${query}`).all() as {
    detail: string;
  }[];
  return plan.map((row) => row.detail).join(' ');
}

describe('reports', () => {
  const resolved = { status: 'resolved', moderator_id: 2, resolved_at: LATER };

  it.each([
    ['target_type_is_message', { target_type: 'message' }, 'target_type'],
    ['reason_is_rude', { reason: 'rude' }, 'reason'],
    ['status_is_closed', { status: 'closed' }, 'status'],
    ['two_targets', { comment_id: 1 }, 'target'],
    ['post_with_type_comment', { target_type: 'comment' }, 'target'],
    ['user_with_type_post', { post_id: null, reported_user_id: 1 }, 'target'],
    [
      'account_reports_itself',
      { target_type: 'user', post_id: null, reported_user_id: 2 },
      'self',
    ],
    ['pending_with_resolution_date', { resolved_at: LATER }, 'resolution'],
    ['pending_with_moderator', { moderator_id: 2 }, 'resolution'],
    [
      'resolved_without_moderator',
      { ...resolved, moderator_id: null },
      'resolution',
    ],
    [
      'dismissed_without_date',
      { ...resolved, status: 'dismissed', resolved_at: null },
      'resolution',
    ],
    ['details_are_empty', { details: '' }, 'details'],
    ['details_exceed_2000', { details: 'é'.repeat(2001) }, 'details'],
  ])('should_reject_report_when_%s', (_case, overrides, constraint) => {
    expectCheck(() => insertReport(overrides), `ck_reports_${constraint}`);
  });

  it.each([
    ['resolved_by_moderator', resolved],
    ['dismissed_by_moderator', { ...resolved, status: 'dismissed' }],
    [
      'account_is_reported',
      { target_type: 'user', post_id: null, reported_user_id: 1 },
    ],
    [
      'comment_is_reported',
      { target_type: 'comment', post_id: null, comment_id: 1 },
    ],
    [
      'details_have_2000_characters',
      { reason: 'other', details: 'é'.repeat(2000) },
    ],
    // §8: details required for `other` is a business rule, checked by the app.
    ['other_without_details', { reason: 'other' }],
    ['snapshot_is_frozen_json', { target_snapshot: '{"caption":"Mon chat"}' }],
  ])('should_accept_report_when_%s', (_case, overrides) => {
    expect(() => insertReport(overrides)).not.toThrow();
  });

  it('should_keep_target_type_when_link_is_emptied', () => {
    insertReport({});
    database
      .prepare('UPDATE reports SET post_id = NULL WHERE post_id = 1')
      .run();
    const row = database
      .prepare('SELECT target_type, post_id FROM reports')
      .get();
    expect(row).toEqual({ target_type: 'post', post_id: null });
  });

  it('should_refuse_post_deletion_when_report_still_links_it', () => {
    insertReport({});
    const deletePost = database.prepare('DELETE FROM posts WHERE id = 1');
    expect(() => deletePost.run()).toThrow('FOREIGN KEY constraint failed');
    database
      .prepare('UPDATE reports SET post_id = NULL WHERE post_id = 1')
      .run();
    expect(() => deletePost.run()).not.toThrow();
  });

  it('should_reject_second_report_when_same_reporter_and_target', () => {
    insertReport({});
    expect(() => insertReport({ id: 2 })).toThrow('UNIQUE constraint failed');
  });

  it('should_accept_report_when_other_account_reports_same_target', () => {
    insertReport({});
    expect(() => insertReport({ id: 2, reporter_id: 3 })).not.toThrow();
  });

  it('should_read_pending_queue_from_index_when_sorted_by_date', () => {
    const plan = planOf(
      `SELECT id FROM reports WHERE status = 'pending' ORDER BY reported_at LIMIT 20`,
    );
    expect(plan).toContain('idx_reports_status_reported_at');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it.each(['post_id', 'comment_id', 'reported_user_id'])(
    'should_use_partial_index_when_emptying_%s',
    (column) => {
      expect(planOf(`SELECT id FROM reports WHERE ${column} = 1`)).toContain(
        `idx_reports_${column}`,
      );
    },
  );
});

describe('notifications', () => {
  const noTarget = { post_id: null };

  it.each([
    [
      'type_is_follow',
      { ...noTarget, notification_type: 'follow' },
      'notification_type',
    ],
    ['is_read_is_two', { is_read: 2 }, 'is_read'],
    ['actor_is_recipient', { actor_id: 1 }, 'self'],
    ['two_targets', { comment_id: 1 }, 'target'],
    ['post_with_type_comment', { notification_type: 'comment' }, 'target'],
    [
      'comment_with_type_reshare',
      { ...noTarget, notification_type: 'reshare', comment_id: 1 },
      'target',
    ],
    ['message_with_type_like', { ...noTarget, message_id: 1 }, 'target'],
    ['report_with_type_like', { ...noTarget, report_id: 1 }, 'target'],
    [
      'sanction_with_type_message',
      { ...noTarget, notification_type: 'message', sanction_id: 1 },
      'target',
    ],
  ])('should_reject_notification_when_%s', (_case, overrides, constraint) => {
    if (constraint === 'target') insertReport({});
    expectCheck(
      () => insertNotification(overrides),
      `ck_notifications_${constraint}`,
    );
  });

  it.each([
    ['like', 'post', { post_id: 1 }],
    ['like', 'comment', { ...noTarget, comment_id: 1 }],
    ['reshare', 'post', { post_id: 1 }],
    ['comment', 'comment', { ...noTarget, comment_id: 1 }],
    ['reply', 'comment', { ...noTarget, comment_id: 1 }],
    ['message', 'message', { ...noTarget, message_id: 1 }],
    ['moderation', 'report', { ...noTarget, actor_id: null, report_id: 1 }],
    ['moderation', 'sanction', { ...noTarget, actor_id: null, sanction_id: 1 }],
    ['friend_request', 'none', noTarget],
    ['friend_accepted', 'none', noTarget],
  ])(
    'should_accept_%s_notification_when_target_is_%s',
    (type, _target, overrides: Overrides) => {
      insertReport({});
      expect(() =>
        insertNotification({ notification_type: type, ...overrides }),
      ).not.toThrow();
    },
  );

  it.each([
    [
      'report_id',
      {
        ...noTarget,
        notification_type: 'moderation',
        actor_id: null,
        report_id: 1,
      },
      'DELETE FROM reports',
    ],
    [
      'message_id',
      { ...noTarget, notification_type: 'message', message_id: 1 },
      'DELETE FROM messages',
    ],
    [
      'sanction_id',
      {
        ...noTarget,
        notification_type: 'moderation',
        actor_id: null,
        sanction_id: 1,
      },
      'DELETE FROM user_sanctions',
    ],
    ['actor_id', { actor_id: 3 }, 'DELETE FROM users WHERE id = 3'],
  ])(
    'should_keep_notification_when_%s_target_is_deleted',
    (column, overrides: Overrides, statement) => {
      insertReport({});
      insertNotification(overrides);
      database.prepare(statement).run();
      const row = database
        .prepare(`SELECT ${column} AS target FROM notifications WHERE id = 1`)
        .get();
      expect(row).toEqual({ target: null });
    },
  );

  it('should_remove_notification_when_recipient_is_deleted', () => {
    insertNotification({ recipient_id: 3, actor_id: 1 });
    database.prepare('DELETE FROM users WHERE id = 3').run();
    expect(
      database.prepare('SELECT COUNT(*) FROM notifications').pluck().get(),
    ).toBe(0);
  });

  it.each([
    [
      'counting_unread',
      'SELECT COUNT(*) FROM notifications WHERE recipient_id = 1 AND is_read = 0',
      'idx_notifications_recipient_id_is_read_created_at',
    ],
    [
      'reading_page',
      'SELECT id FROM notifications WHERE recipient_id = 1 ORDER BY created_at DESC LIMIT 20',
      'idx_notifications_recipient_id_created_at',
    ],
    [
      'purging_report',
      'SELECT id FROM notifications WHERE report_id = 1',
      'idx_notifications_report_id',
    ],
  ])('should_use_index_when_%s', (_case, query, indexName) => {
    const plan = planOf(query);
    expect(plan).toContain(indexName);
    expect(plan).not.toContain('TEMP B-TREE');
  });
});

describe('idempotency_reservations', () => {
  const insertReservation = (overrides: Overrides) =>
    insertValid(database, 'idempotency_reservations', overrides);

  it.each([
    ['key_is_empty', ''],
    ['key_exceeds_128', 'k'.repeat(129)],
  ])('should_reject_reservation_when_%s', (_case, key) => {
    expectCheck(
      () => insertReservation({ key }),
      'ck_idempotency_reservations_key',
    );
  });

  it('should_reject_second_reservation_when_same_account_and_key', () => {
    insertReservation({ key: 'k'.repeat(128) });
    expect(() => insertReservation({ key: 'k'.repeat(128) })).toThrow(
      'UNIQUE constraint failed',
    );
    expect(() =>
      insertReservation({ user_id: 2, key: 'k'.repeat(128) }),
    ).not.toThrow();
  });

  it('should_skip_heartbeat_when_reservation_was_taken_over', () => {
    insertReservation({});
    const heartbeat = database.prepare(
      `UPDATE idempotency_reservations SET heartbeat_at = :now
       WHERE user_id = 1 AND key = 'cle-1' AND post_id IS NULL
         AND heartbeat_at = :previous`,
    );
    expect(heartbeat.run({ now: LATER, previous: VALID_AT }).changes).toBe(1);
    expect(heartbeat.run({ now: LATER, previous: VALID_AT }).changes).toBe(0);
  });

  it('should_purge_only_finished_or_abandoned_reservations', () => {
    insertReservation({ key: 'vivante', heartbeat_at: LATER });
    insertReservation({ key: 'abandonnee' });
    insertReservation({ key: 'terminee', post_id: 1, heartbeat_at: LATER });
    database
      .prepare(
        `DELETE FROM idempotency_reservations
         WHERE expires_at < :now
           AND (post_id IS NOT NULL OR heartbeat_at < :thirtySecondsAgo)`,
      )
      .run({
        now: '2026-11-26T00:00:00.000Z',
        thirtySecondsAgo: '2026-11-24T11:59:30.000Z',
      });
    const keys = database
      .prepare('SELECT key FROM idempotency_reservations')
      .pluck()
      .all();
    expect(keys).toEqual(['vivante']);
  });

  it('should_refuse_post_deletion_when_reservation_points_to_it', () => {
    insertReservation({ post_id: 1 });
    expect(() =>
      database.prepare('DELETE FROM posts WHERE id = 1').run(),
    ).toThrow('FOREIGN KEY constraint failed');
  });
});

describe('date format', () => {
  it.each([
    ['reports', 'reported_at', {}],
    ['reports', 'resolved_at', { status: 'resolved', moderator_id: 2 }],
    ['notifications', 'created_at', {}],
    ['idempotency_reservations', 'created_at', {}],
    ['idempotency_reservations', 'heartbeat_at', {}],
    ['idempotency_reservations', 'expires_at', {}],
  ])(
    'should_reject_date_when_milliseconds_missing_on_%s_%s',
    (table, column, overrides: Overrides) => {
      expectCheck(
        () =>
          insertValid(database, table, {
            ...overrides,
            [column]: '2026-12-14T10:00:00Z',
          }),
        `ck_${table}_${column}_format`,
      );
    },
  );
});
