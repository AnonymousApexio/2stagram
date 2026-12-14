import type Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  VALID_AT,
  createTestDatabase,
  expectCheck,
  insertSocialFixtures,
  insertValid,
} from './database-helpers.ts';

type Overrides = Record<string, string | number | null>;

let database: Database.Database;
const insertAttachment = (overrides: Overrides) =>
  insertValid(database, 'message_attachments', overrides);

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

describe('conversations and members', () => {
  it.each([
    ['is_group_is_two', { is_group: 2 }, 'ck_conversations_is_group'],
    ['name_is_empty', { name: '' }, 'ck_conversations_name'],
    ['name_exceeds_100', { name: 'é'.repeat(101) }, 'ck_conversations_name'],
  ])('should_reject_conversation_when_%s', (_case, overrides, constraint) => {
    expectCheck(
      () => insertValid(database, 'conversations', { id: 2, ...overrides }),
      constraint,
    );
  });

  it('should_accept_group_when_name_has_100_characters', () => {
    expect(() =>
      insertValid(database, 'conversations', {
        id: 2,
        is_group: 1,
        name: 'é'.repeat(100),
      }),
    ).not.toThrow();
  });

  it('should_reject_member_when_already_in_conversation', () => {
    insertValid(database, 'conversation_members');
    expect(() => insertValid(database, 'conversation_members')).toThrow(
      'UNIQUE constraint failed',
    );
  });

  it('should_use_member_index_when_listing_conversations_of_account', () => {
    expect(
      planOf(
        'SELECT conversation_id FROM conversation_members WHERE user_id = 2',
      ),
    ).toContain('idx_conversation_members_user_id');
  });

  it('should_remove_members_messages_and_files_when_conversation_is_deleted', () => {
    insertValid(database, 'conversation_members');
    insertAttachment({});
    database.prepare('DELETE FROM conversations WHERE id = 1').run();
    const remaining = database
      .prepare(
        `SELECT (SELECT COUNT(*) FROM conversation_members)
              + (SELECT COUNT(*) FROM messages)
              + (SELECT COUNT(*) FROM message_attachments)`,
      )
      .pluck()
      .get();
    expect(remaining).toBe(0);
  });
});

describe('messages', () => {
  const insertMessage = (overrides: Overrides) =>
    insertValid(database, 'messages', { id: 2, ...overrides });

  it.each([
    ['body_is_empty', { body: '' }],
    ['body_exceeds_5000', { body: 'é'.repeat(5001) }],
  ])('should_reject_message_when_%s', (_case, overrides) => {
    expectCheck(() => insertMessage(overrides), 'ck_messages_body');
  });

  it.each([
    ['body_has_5000_characters', { body: 'é'.repeat(5000) }],
    ['body_is_null', { body: null }],
  ])('should_accept_message_when_%s', (_case, overrides) => {
    expect(() => insertMessage(overrides)).not.toThrow();
  });

  it('should_read_conversation_page_from_index_when_sorted_by_date', () => {
    const plan = planOf(
      `SELECT id FROM messages WHERE conversation_id = 1
       ORDER BY sent_at DESC, id DESC LIMIT 30`,
    );
    expect(plan).toContain('idx_messages_conversation_id_sent_at_id');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it('should_count_unread_messages_when_member_has_read_part', () => {
    insertValid(database, 'conversation_members', {
      last_read_at: '2026-11-24T12:00:00.000Z',
    });
    const at = (hour: number) => `2026-11-24T${hour}:00:00.000Z`;
    insertMessage({ sent_at: at(11) });
    insertMessage({ id: 3, sent_at: at(13) });
    insertMessage({ id: 4, sent_at: at(14), deleted_at: at(15) });
    insertMessage({ id: 5, author_id: 2, sent_at: at(16) });
    insertMessage({ id: 6, sent_at: at(17) });
    const unread = database
      .prepare(
        `SELECT COUNT(*) FROM messages m
         JOIN conversation_members cm
           ON cm.conversation_id = m.conversation_id AND cm.user_id = :user
         WHERE m.conversation_id = 1 AND m.author_id <> :user AND m.deleted_at IS NULL
           AND m.sent_at > COALESCE(cm.last_read_at, cm.added_at)`,
      )
      .pluck()
      .get({ user: 2 });
    expect(unread).toBe(2);
  });
});

describe('message_attachments', () => {
  it.each([
    ['photo', 'jpg'],
    ['photo', 'jpeg'],
    ['photo', 'png'],
    ['photo', 'webp'],
    ['photo', 'gif'],
    ['video', 'mp4'],
  ])(
    'should_accept_attachment_when_type_is_%s_and_format_%s',
    (type, format) => {
      expect(() =>
        insertAttachment({
          media_type: type,
          file_format: format,
          duration_seconds: type === 'video' ? 12 : null,
        }),
      ).not.toThrow();
    },
  );

  it.each(['svg', 'webm'])(
    'should_reject_file_format_when_%s',
    (fileFormat) => {
      expectCheck(
        () => insertAttachment({ file_format: fileFormat }),
        'ck_message_attachments_file_format',
      );
    },
  );

  it.each([
    ['media_type_is_audio', { media_type: 'audio' }, 'media_type'],
    ['photo_is_mp4', { file_format: 'mp4' }, 'type_format'],
    [
      'video_is_gif',
      { media_type: 'video', file_format: 'gif' },
      'type_format',
    ],
    ['photo_has_duration', { duration_seconds: 12 }, 'duration_seconds'],
    ['size_is_zero', { size_bytes: 0 }, 'size_bytes'],
    ['size_exceeds_25_mib', { size_bytes: 26_214_401 }, 'size_bytes'],
    ['height_is_missing', { height: null }, 'dimensions'],
    ['width_is_zero', { width: 0 }, 'dimensions'],
    ['file_path_is_empty', { file_path: '' }, 'file_path'],
    ['file_path_exceeds_512', { file_path: 'x'.repeat(513) }, 'file_path'],
  ])('should_reject_attachment_when_%s', (_case, overrides, constraint) => {
    expectCheck(
      () => insertAttachment(overrides),
      `ck_message_attachments_${constraint}`,
    );
  });

  it('should_reject_second_attachment_when_message_already_has_one', () => {
    insertAttachment({});
    expect(() => insertAttachment({})).toThrow('UNIQUE constraint failed');
  });
});

describe('date format', () => {
  const LATE = '2026-12-13T10:00:00Z';

  it.each([
    ['conversations', 'created_at', { id: 2 }],
    ['conversation_members', 'added_at', {}],
    ['conversation_members', 'last_read_at', {}],
    ['messages', 'sent_at', { id: 2 }],
    ['messages', 'deleted_at', { id: 2 }],
    ['message_attachments', 'created_at', {}],
  ])(
    'should_reject_date_when_milliseconds_missing_on_%s_%s',
    (table, column, overrides: Overrides) => {
      expectCheck(
        () => insertValid(database, table, { ...overrides, [column]: LATE }),
        `ck_${table}_${column}_format`,
      );
    },
  );

  it('should_accept_deleted_message_when_date_is_valid', () => {
    expect(() =>
      insertValid(database, 'messages', { id: 2, deleted_at: VALID_AT }),
    ).not.toThrow();
  });
});
