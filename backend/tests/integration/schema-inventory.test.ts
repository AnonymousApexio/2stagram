import { describe, expect, it } from 'vitest';
import { createTestDatabase } from './database-helpers.ts';

/**
 * Expected content of the database, from docs/db §4 and §10 (v4.8).
 * Each pull request of the schema ticket adds its tables here.
 * Columns map to their NOT NULL flag.
 */
const EXPECTED_TABLES = {
  sessions: {
    columns: { sid: true, data: true, expires_at: true },
    checks: ['ck_sessions_expires_at_format'],
    indexes: ['idx_sessions_expires_at', 'idx_sessions_user_id'],
    foreignKeys: [],
  },
  users: {
    columns: {
      id: true,
      username: true,
      email: false,
      phone: false,
      password_hash: true,
      bio: false,
      avatar_path: false,
      role: true,
      post_visibility: true,
      group_invite_policy: true,
      deleted_at: false,
      created_at: true,
    },
    checks: [
      'ck_users_username',
      'ck_users_email',
      'ck_users_phone',
      'ck_users_contact',
      'ck_users_bio',
      'ck_users_avatar_path',
      'ck_users_role',
      'ck_users_post_visibility',
      'ck_users_group_invite_policy',
      'ck_users_deleted_at_format',
      'ck_users_created_at_format',
    ],
    indexes: ['uq_users_username', 'uq_users_email', 'uq_users_phone'],
    foreignKeys: [],
  },
  password_reset_tokens: {
    columns: {
      id: true,
      user_id: true,
      token_hash: true,
      expires_at: true,
      used_at: false,
      created_at: true,
    },
    checks: [
      'ck_password_reset_tokens_expires_at_format',
      'ck_password_reset_tokens_used_at_format',
      'ck_password_reset_tokens_created_at_format',
    ],
    indexes: [
      'uq_password_reset_tokens_token_hash',
      'idx_password_reset_tokens_user_id',
      'idx_password_reset_tokens_expires_at',
    ],
    foreignKeys: ['user_id -> users CASCADE'],
  },
  user_sanctions: {
    columns: {
      id: true,
      user_id: true,
      moderator_id: true,
      sanction_type: true,
      reason: true,
      details: false,
      lifted_at: false,
      lifted_by_id: false,
      created_at: true,
    },
    checks: [
      'ck_user_sanctions_sanction_type',
      'ck_user_sanctions_self',
      'ck_user_sanctions_lifted',
      'ck_user_sanctions_reason',
      'ck_user_sanctions_details',
      'ck_user_sanctions_lifted_at_format',
      'ck_user_sanctions_created_at_format',
    ],
    indexes: ['idx_user_sanctions_user_id'],
    foreignKeys: [
      'user_id -> users NO ACTION',
      'moderator_id -> users NO ACTION',
      'lifted_by_id -> users NO ACTION',
    ],
  },
  posts: {
    columns: {
      id: true,
      user_id: true,
      caption: false,
      source_post_id: false,
      root_post_id: false,
      version: true,
      published_at: true,
      updated_at: false,
      deleted_at: false,
      deleted_by_id: false,
    },
    checks: [
      'ck_posts_source_post_id',
      'ck_posts_root',
      'ck_posts_deleted_by',
      'ck_posts_caption',
      'ck_posts_version',
      'ck_posts_published_at_format',
      'ck_posts_updated_at_format',
      'ck_posts_deleted_at_format',
    ],
    indexes: [
      'idx_posts_published_at_id',
      'idx_posts_root_post_id',
      'idx_posts_source_post_id',
      'idx_posts_user_id_published_at_id',
      'uq_posts_user_id_source_post_id',
    ],
    foreignKeys: [
      'deleted_by_id -> users NO ACTION',
      'root_post_id -> posts NO ACTION',
      'source_post_id -> posts NO ACTION',
      'user_id -> users CASCADE',
    ],
  },
  media: {
    columns: {
      id: true,
      post_id: true,
      media_type: true,
      file_format: true,
      sanitized_path: true,
      display_path: true,
      transform_params: false,
      size_bytes: true,
      width: false,
      height: false,
      duration_seconds: false,
      created_at: true,
    },
    checks: [
      'ck_media_media_type',
      'ck_media_file_format',
      'ck_media_type_format',
      'ck_media_size_bytes',
      'ck_media_duration_seconds',
      'ck_media_dimensions',
      'ck_media_sanitized_path',
      'ck_media_display_path',
      'ck_media_transform_params',
      'ck_media_created_at_format',
    ],
    indexes: ['uq_media_post_id'],
    foreignKeys: ['post_id -> posts CASCADE'],
  },
  media_staging: {
    columns: { id: true, file_path: true, state: true, created_at: true },
    checks: [
      'ck_media_staging_state',
      'ck_media_staging_file_path',
      'ck_media_staging_created_at_format',
    ],
    indexes: ['uq_media_staging_file_path'],
    foreignKeys: [],
  },
  saved_posts: {
    columns: { user_id: true, post_id: true, saved_at: true },
    checks: ['ck_saved_posts_saved_at_format'],
    indexes: ['idx_saved_posts_user_id_saved_at'],
    foreignKeys: ['post_id -> posts CASCADE', 'user_id -> users CASCADE'],
  },
  comments: {
    columns: {
      id: true,
      post_id: true,
      user_id: true,
      parent_comment_id: false,
      body: false,
      created_at: true,
      updated_at: false,
      deleted_at: false,
      deleted_by_id: false,
    },
    checks: [
      'ck_comments_body',
      'ck_comments_parent_comment_id',
      'ck_comments_deleted_by',
      'ck_comments_created_at_format',
      'ck_comments_updated_at_format',
      'ck_comments_deleted_at_format',
    ],
    indexes: [
      'idx_comments_parent_comment_id',
      'idx_comments_post_id_created_at',
      'idx_comments_user_id',
    ],
    foreignKeys: [
      'deleted_by_id -> users NO ACTION',
      'parent_comment_id -> comments NO ACTION',
      'post_id -> posts CASCADE',
      'user_id -> users CASCADE',
    ],
  },
  post_reactions: {
    columns: {
      user_id: true,
      post_id: true,
      reaction_type: true,
      created_at: true,
    },
    checks: [
      'ck_post_reactions_reaction_type',
      'ck_post_reactions_created_at_format',
    ],
    indexes: ['idx_post_reactions_post_id'],
    foreignKeys: ['post_id -> posts CASCADE', 'user_id -> users CASCADE'],
  },
  comment_reactions: {
    columns: {
      user_id: true,
      comment_id: true,
      reaction_type: true,
      created_at: true,
    },
    checks: [
      'ck_comment_reactions_reaction_type',
      'ck_comment_reactions_created_at_format',
    ],
    indexes: ['idx_comment_reactions_comment_id'],
    foreignKeys: ['comment_id -> comments CASCADE', 'user_id -> users CASCADE'],
  },
  hashtags: {
    columns: { id: true, name: true, created_at: true },
    checks: ['ck_hashtags_name', 'ck_hashtags_created_at_format'],
    indexes: ['uq_hashtags_name'],
    foreignKeys: [],
  },
  post_hashtags: {
    columns: { post_id: true, hashtag_id: true },
    checks: [],
    indexes: ['idx_post_hashtags_hashtag_id'],
    foreignKeys: ['hashtag_id -> hashtags CASCADE', 'post_id -> posts CASCADE'],
  },
  hashtag_trends: {
    columns: {
      hashtag_id: true,
      period: true,
      post_count: true,
      computed_at: true,
    },
    checks: [
      'ck_hashtag_trends_period',
      'ck_hashtag_trends_post_count',
      'ck_hashtag_trends_computed_at_format',
    ],
    indexes: [],
    foreignKeys: ['hashtag_id -> hashtags CASCADE'],
  },
  blocks: {
    columns: { blocker_id: true, blocked_id: true, created_at: true },
    checks: ['ck_blocks_self', 'ck_blocks_created_at_format'],
    indexes: ['idx_blocks_blocked_id'],
    foreignKeys: ['blocked_id -> users CASCADE', 'blocker_id -> users CASCADE'],
  },
  friendships: {
    columns: {
      low_user_id: true,
      high_user_id: true,
      requester_id: true,
      status: true,
      requested_at: true,
    },
    checks: [
      'ck_friendships_order',
      'ck_friendships_requester',
      'ck_friendships_status',
      'ck_friendships_requested_at_format',
    ],
    indexes: ['idx_friendships_high_user_id'],
    foreignKeys: [
      'high_user_id -> users CASCADE',
      'low_user_id -> users CASCADE',
      'requester_id -> users CASCADE',
    ],
  },
  conversations: {
    columns: {
      id: true,
      name: false,
      is_group: true,
      created_by_id: true,
      created_at: true,
    },
    checks: [
      'ck_conversations_is_group',
      'ck_conversations_name',
      'ck_conversations_created_at_format',
    ],
    indexes: [],
    foreignKeys: ['created_by_id -> users NO ACTION'],
  },
  conversation_members: {
    columns: {
      conversation_id: true,
      user_id: true,
      added_by_id: true,
      added_at: true,
      last_read_at: false,
    },
    checks: [
      'ck_conversation_members_added_at_format',
      'ck_conversation_members_last_read_at_format',
    ],
    indexes: ['idx_conversation_members_user_id'],
    foreignKeys: [
      'added_by_id -> users NO ACTION',
      'conversation_id -> conversations CASCADE',
      'user_id -> users CASCADE',
    ],
  },
  messages: {
    columns: {
      id: true,
      conversation_id: true,
      author_id: true,
      body: false,
      sent_at: true,
      deleted_at: false,
    },
    checks: [
      'ck_messages_body',
      'ck_messages_sent_at_format',
      'ck_messages_deleted_at_format',
    ],
    indexes: ['idx_messages_conversation_id_sent_at_id'],
    foreignKeys: [
      'author_id -> users CASCADE',
      'conversation_id -> conversations CASCADE',
    ],
  },
  message_attachments: {
    columns: {
      id: true,
      message_id: true,
      media_type: true,
      file_format: true,
      file_path: true,
      size_bytes: true,
      width: false,
      height: false,
      duration_seconds: false,
      created_at: true,
    },
    checks: [
      'ck_message_attachments_media_type',
      'ck_message_attachments_file_format',
      'ck_message_attachments_type_format',
      'ck_message_attachments_size_bytes',
      'ck_message_attachments_duration_seconds',
      'ck_message_attachments_dimensions',
      'ck_message_attachments_file_path',
      'ck_message_attachments_created_at_format',
    ],
    indexes: ['uq_message_attachments_message_id'],
    foreignKeys: ['message_id -> messages CASCADE'],
  },
  comment_idempotency_reservations: {
    columns: {
      user_id: true,
      key: true,
      request_hash: true,
      comment_id: true,
      created_at: true,
      expires_at: true,
    },
    checks: [
      'ck_comment_idempotency_reservations_key',
      'ck_comment_idempotency_reservations_hash',
      'ck_comment_idempotency_reservations_created_at_format',
      'ck_comment_idempotency_reservations_expires_at_format',
      'ck_comment_idempotency_reservations_lifetime',
    ],
    indexes: [
      'idx_comment_idempotency_reservations_expires_at',
      'idx_comment_idempotency_reservations_comment_id',
    ],
    foreignKeys: ['comment_id -> comments CASCADE', 'user_id -> users CASCADE'],
  },
  idempotency_reservations: {
    columns: {
      user_id: true,
      key: true,
      request_hash: true,
      post_id: false,
      created_at: true,
      heartbeat_at: true,
      expires_at: true,
    },
    checks: [
      'ck_idempotency_reservations_key',
      'ck_idempotency_reservations_created_at_format',
      'ck_idempotency_reservations_heartbeat_at_format',
      'ck_idempotency_reservations_expires_at_format',
    ],
    indexes: [],
    foreignKeys: ['post_id -> posts NO ACTION', 'user_id -> users CASCADE'],
  },
  reports: {
    columns: {
      id: true,
      reporter_id: true,
      target_type: true,
      post_id: false,
      comment_id: false,
      reported_user_id: false,
      target_snapshot: false,
      reason: true,
      details: false,
      status: true,
      moderator_id: false,
      reported_at: true,
      resolved_at: false,
    },
    checks: [
      'ck_reports_target_type',
      'ck_reports_reason',
      'ck_reports_status',
      'ck_reports_target',
      'ck_reports_resolution',
      'ck_reports_self',
      'ck_reports_details',
      'ck_reports_reported_at_format',
      'ck_reports_resolved_at_format',
    ],
    indexes: [
      'idx_reports_comment_id',
      'idx_reports_post_id',
      'idx_reports_reported_user_id',
      'idx_reports_status_reported_at',
      'uq_reports_reporter_id_comment_id',
      'uq_reports_reporter_id_post_id',
      'uq_reports_reporter_id_reported_user_id',
    ],
    foreignKeys: [
      'comment_id -> comments NO ACTION',
      'moderator_id -> users NO ACTION',
      'post_id -> posts NO ACTION',
      'reported_user_id -> users NO ACTION',
      'reporter_id -> users NO ACTION',
    ],
  },
  notifications: {
    columns: {
      id: true,
      recipient_id: true,
      actor_id: false,
      notification_type: true,
      post_id: false,
      comment_id: false,
      message_id: false,
      report_id: false,
      sanction_id: false,
      is_read: true,
      created_at: true,
    },
    checks: [
      'ck_notifications_self',
      'ck_notifications_target',
      'ck_notifications_notification_type',
      'ck_notifications_is_read',
      'ck_notifications_created_at_format',
    ],
    indexes: [
      'idx_notifications_recipient_id_created_at',
      'idx_notifications_recipient_id_is_read_created_at',
      'idx_notifications_report_id',
    ],
    foreignKeys: [
      'actor_id -> users SET NULL',
      'comment_id -> comments SET NULL',
      'message_id -> messages SET NULL',
      'post_id -> posts SET NULL',
      'recipient_id -> users CASCADE',
      'report_id -> reports SET NULL',
      'sanction_id -> user_sanctions SET NULL',
    ],
  },
} as const;

const TABLE_NAMES = Object.keys(EXPECTED_TABLES).sort();
const database = createTestDatabase();

function readTables(): string[] {
  return database
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
       AND name NOT LIKE '\\_\\_drizzle%' ESCAPE '\\' ORDER BY name`,
    )
    .pluck()
    .all() as string[];
}

function readColumns(table: string): Record<string, boolean> {
  const rows = database.pragma(`table_xinfo(${table})`) as {
    name: string;
    notnull: number;
  }[];
  return Object.fromEntries(rows.map((row) => [row.name, row.notnull === 1]));
}

function readChecks(table: string): string[] {
  const ddl = database
    .prepare(`SELECT sql FROM sqlite_master WHERE name = ?`)
    .pluck()
    .get(table) as string;
  return [...ddl.matchAll(/CONSTRAINT "(ck_\w+)" CHECK/g)].map(
    (match) => match[1] ?? '',
  );
}

function readIndexes(table: string): string[] {
  return database
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?
       AND name NOT LIKE 'sqlite\\_autoindex%' ESCAPE '\\'`,
    )
    .pluck()
    .all(table) as string[];
}

function readForeignKeys(table: string): string[] {
  const rows = database.pragma(`foreign_key_list(${table})`) as {
    from: string;
    table: string;
    on_delete: string;
  }[];
  return rows.map((row) => `${row.from} -> ${row.table} ${row.on_delete}`);
}

describe('schema inventory', () => {
  it('should_declare_exactly_the_documented_tables', () => {
    expect(readTables()).toEqual(TABLE_NAMES);
  });

  it.each(TABLE_NAMES)('should_match_documented_columns_for_%s', (table) => {
    const expected = EXPECTED_TABLES[table as keyof typeof EXPECTED_TABLES];
    expect(readColumns(table)).toEqual(expected.columns);
  });

  it.each(TABLE_NAMES)(
    'should_declare_every_documented_check_on_%s',
    (table) => {
      const expected = EXPECTED_TABLES[table as keyof typeof EXPECTED_TABLES];
      expect(readChecks(table).sort()).toEqual([...expected.checks].sort());
    },
  );

  it.each(TABLE_NAMES)(
    'should_declare_every_documented_index_on_%s',
    (table) => {
      const expected = EXPECTED_TABLES[table as keyof typeof EXPECTED_TABLES];
      expect(readIndexes(table).sort()).toEqual([...expected.indexes].sort());
    },
  );

  it.each(TABLE_NAMES)(
    'should_match_documented_on_delete_for_foreign_keys_of_%s',
    (table) => {
      const expected = EXPECTED_TABLES[table as keyof typeof EXPECTED_TABLES];
      expect(readForeignKeys(table).sort()).toEqual(
        [...expected.foreignKeys].sort(),
      );
    },
  );
});
