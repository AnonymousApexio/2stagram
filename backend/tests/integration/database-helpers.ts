import type Database from 'better-sqlite3';
import { expect } from 'vitest';
import { migrateDatabase, openDatabase } from '../../src/lib/database.ts';

/** Name rule of the media storage of the publications (#65). */
export const STORAGE_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|mp4)$/;

export const VALID_AT = '2026-11-24T10:00:00.000Z';

type Row = Record<string, string | number | null>;

const VALID_ROWS: Record<string, Row> = {
  users: {
    id: 1,
    username: 'kleiton',
    email: 'kleiton@example.com',
    password_hash: 'hash',
    role: 'user',
    group_invite_policy: 'friends',
    created_at: VALID_AT,
  },
  sessions: {
    sid: 'session-1',
    data: '{"cookie":{},"userId":1}',
    expires_at: VALID_AT,
  },
  password_reset_tokens: {
    user_id: 1,
    token_hash: 'a'.repeat(64),
    expires_at: VALID_AT,
    created_at: VALID_AT,
  },
  user_sanctions: {
    user_id: 1,
    moderator_id: 2,
    sanction_type: 'warning',
    reason: 'spam',
    created_at: VALID_AT,
  },
  posts: {
    id: 1,
    user_id: 1,
    caption: 'Mon chat au soleil',
    published_at: VALID_AT,
  },
  media: {
    post_id: 1,
    media_type: 'photo',
    file_format: 'jpg',
    sanitized_path: 'media/1.jpg',
    display_path: 'media/1.jpg',
    size_bytes: 1024,
    width: 1080,
    height: 1080,
    created_at: VALID_AT,
  },
  media_staging: {
    file_path: 'staging/1.jpg',
    state: 'staged',
    created_at: VALID_AT,
  },
  saved_posts: { user_id: 2, post_id: 1, saved_at: VALID_AT },
  comments: {
    id: 1,
    post_id: 1,
    user_id: 2,
    body: 'Trop mignon !',
    created_at: VALID_AT,
  },
  post_reactions: {
    user_id: 2,
    post_id: 1,
    reaction_type: 'like',
    created_at: VALID_AT,
  },
  comment_reactions: {
    user_id: 1,
    comment_id: 1,
    reaction_type: 'like',
    created_at: VALID_AT,
  },
  hashtags: { id: 1, name: 'chat', created_at: VALID_AT },
  post_hashtags: { post_id: 1, hashtag_id: 1 },
  hashtag_trends: {
    hashtag_id: 1,
    period: '7d',
    post_count: 3,
    computed_at: VALID_AT,
  },
  blocks: { blocker_id: 1, blocked_id: 2, created_at: VALID_AT },
  friendships: {
    low_user_id: 1,
    high_user_id: 2,
    requester_id: 1,
    status: 'pending',
    requested_at: VALID_AT,
  },
  conversations: {
    id: 1,
    name: null,
    is_group: 0,
    created_by_id: 1,
    created_at: VALID_AT,
  },
  conversation_members: {
    conversation_id: 1,
    user_id: 2,
    added_by_id: 1,
    added_at: VALID_AT,
  },
  messages: {
    id: 1,
    conversation_id: 1,
    author_id: 1,
    body: 'Salut !',
    sent_at: VALID_AT,
  },
  message_attachments: {
    message_id: 1,
    media_type: 'photo',
    file_format: 'jpg',
    file_path: 'attachments/1.jpg',
    size_bytes: 1024,
    width: 1080,
    height: 1080,
    created_at: VALID_AT,
  },
  idempotency_reservations: {
    user_id: 1,
    key: 'cle-1',
    request_hash: 'a'.repeat(64),
    created_at: VALID_AT,
    heartbeat_at: VALID_AT,
    expires_at: '2026-11-25T10:00:00.000Z',
  },
  reports: {
    id: 1,
    reporter_id: 2,
    target_type: 'post',
    post_id: 1,
    reason: 'spam',
    status: 'pending',
    reported_at: VALID_AT,
  },
  notifications: {
    id: 1,
    recipient_id: 1,
    actor_id: 2,
    notification_type: 'like',
    post_id: 1,
    is_read: 0,
    created_at: VALID_AT,
  },
};

/** Opens an isolated in-memory database with every migration applied. */
export function createTestDatabase(): Database.Database {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  return database;
}

/** Inserts the reference row of a table, with some columns replaced. */
export function insertValid(
  database: Database.Database,
  table: string,
  overrides: Row = {},
): void {
  const row = { ...VALID_ROWS[table], ...overrides };
  const columns = Object.keys(row);
  const placeholders = columns.map((column) => `@${column}`).join(', ');
  database
    .prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
    )
    .run(row);
}

/** Asserts that an action is refused by the named CHECK constraint. */
export function expectCheck(action: () => unknown, constraint: string): void {
  expect(action).toThrow(`CHECK constraint failed: ${constraint}`);
}

/** Inserts the two accounts most tests rely on: ids 1 and 2. */
export function insertTwoUsers(database: Database.Database): void {
  insertValid(database, 'users');
  insertValid(database, 'users', {
    id: 2,
    username: 'moderator',
    email: 'moderator@example.com',
    role: 'moderator',
  });
}

/** Inserts two accounts, post 1 by account 1, comment 1 and hashtag 1. */
export function insertPublicationFixtures(database: Database.Database): void {
  insertTwoUsers(database);
  insertValid(database, 'posts');
  insertValid(database, 'comments');
  insertValid(database, 'hashtags');
}

/** Inserts three accounts, private conversation 1 and its message 1. */
export function insertSocialFixtures(database: Database.Database): void {
  insertTwoUsers(database);
  insertValid(database, 'users', {
    id: 3,
    username: 'camille',
    email: 'camille@example.com',
  });
  insertValid(database, 'conversations');
  insertValid(database, 'messages');
}

/**
 * Inserts the social fixtures, then post 1 by account 1, comment 1 by
 * account 2 and sanction 1 against account 1.
 */
export function insertModerationFixtures(database: Database.Database): void {
  insertSocialFixtures(database);
  insertValid(database, 'posts');
  insertValid(database, 'comments');
  insertValid(database, 'user_sanctions');
}
