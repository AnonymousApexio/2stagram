import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

/** Shape enforced on every `_at` column: ISO 8601 UTC with milliseconds. */
const ISO_DATE_GLOB = sql.raw(
  `'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`,
);

/**
 * Returns the current date in the format required by the date checks.
 *
 * @returns The current UTC date, for example `2026-11-24T10:00:00.000Z`.
 */
export function nowIso(): string {
  return new Date().toISOString();
}

function requiredDate(name: string, column: AnySQLiteColumn) {
  return check(name, sql`${column} GLOB ${ISO_DATE_GLOB}`);
}

function optionalDate(name: string, column: AnySQLiteColumn) {
  return check(name, sql`${column} IS NULL OR ${column} GLOB ${ISO_DATE_GLOB}`);
}

function optionalLength(column: AnySQLiteColumn, maxLength: number): SQL {
  return sql`${column} IS NULL OR length(${column}) BETWEEN 1 AND ${sql.raw(String(maxLength))}`;
}

/** Account roles (docs/db §4.3). */
export const USER_ROLES = ['user', 'moderator', 'admin'] as const;
/** Visibility applied to everything an account publishes [D20]. */
export const POST_VISIBILITIES = ['public', 'friends'] as const;
/** Who may add an account to a group conversation. */
export const GROUP_INVITE_POLICIES = ['public', 'friends'] as const;
/** Sanction kinds (docs/db §4.4). */
export const SANCTION_TYPES = ['warning', 'ban'] as const;
/** Media kinds (docs/db §4.7). */
export const MEDIA_TYPES = ['photo', 'video'] as const;
/** Accepted file formats: SVG and WebM removed by the decisions of #61. */
export const PHOTO_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'gif'] as const;
/** Accepted video formats. */
export const VIDEO_FORMATS = ['mp4'] as const;
/** Every accepted file format. */
export const FILE_FORMATS = [...PHOTO_FORMATS, ...VIDEO_FORMATS] as const;
/** Largest accepted file: 25 MiB [D28]. */
export const MAX_FILE_SIZE_BYTES = 26_214_400;
/** Reactions to a post or a comment. */
export const REACTION_TYPES = ['like', 'dislike'] as const;
/** States of a staged file [D22]. */
export const STAGING_STATES = ['staged', 'orphaned'] as const;
/** Trend windows. */
export const TREND_PERIODS = ['7d'] as const;
/** States of a friendship [D49]. */
export const FRIENDSHIP_STATUSES = ['pending', 'accepted'] as const;
/** What a report targets (docs/db §4.15). */
export const REPORT_TARGET_TYPES = ['post', 'comment', 'user'] as const;
/** Closed list of report reasons; `other` requires details, checked by the app. */
export const REPORT_REASONS = [
  'spam',
  'harassment',
  'offensive_content',
  'other',
] as const;
/** Processing states of a report. */
export const REPORT_STATUSES = ['pending', 'resolved', 'dismissed'] as const;
/** The eight notification types (docs/db §4.16, D21). */
export const NOTIFICATION_TYPES = [
  'like',
  'comment',
  'reply',
  'reshare',
  'friend_request',
  'friend_accepted',
  'message',
  'moderation',
] as const;

function sqlList(values: readonly string[]): SQL {
  return sql.raw(values.map((value) => `'${value}'`).join(', '));
}

function requiredLength(column: AnySQLiteColumn, maxLength: number): SQL {
  return sql`length(${column}) BETWEEN 1 AND ${sql.raw(String(maxLength))}`;
}

/** Columns shared by `media` and `message_attachments`. */
interface FileColumns {
  mediaType: AnySQLiteColumn;
  fileFormat: AnySQLiteColumn;
  sizeBytes: AnySQLiteColumn;
  width: AnySQLiteColumn;
  height: AnySQLiteColumn;
  durationSeconds: AnySQLiteColumn;
}

/**
 * Checks identical on both file tables (docs/db §10.3).
 *
 * @param tableName Prefix of the constraint names.
 * @param table Columns of the table.
 * @returns The type, format, size, duration and dimension checks.
 */
function fileChecks(tableName: string, table: FileColumns) {
  return [
    check(
      `ck_${tableName}_media_type`,
      sql`${table.mediaType} IN (${sqlList(MEDIA_TYPES)})`,
    ),
    check(
      `ck_${tableName}_file_format`,
      sql`${table.fileFormat} IN (${sqlList(FILE_FORMATS)})`,
    ),
    check(
      `ck_${tableName}_type_format`,
      sql`(${table.mediaType} = 'photo' AND ${table.fileFormat} IN (${sqlList(PHOTO_FORMATS)}))
        OR (${table.mediaType} = 'video' AND ${table.fileFormat} IN (${sqlList(VIDEO_FORMATS)}))`,
    ),
    check(
      `ck_${tableName}_size_bytes`,
      sql`${table.sizeBytes} BETWEEN 1 AND ${sql.raw(String(MAX_FILE_SIZE_BYTES))}`,
    ),
    check(
      `ck_${tableName}_duration_seconds`,
      sql`${table.durationSeconds} IS NULL
        OR (${table.mediaType} = 'video' AND ${table.durationSeconds} > 0)`,
    ),
    // The IS NOT NULL are required: width = 800 with height NULL would make
    // "true AND NULL", that is NULL, and a CHECK that yields NULL passes.
    check(
      `ck_${tableName}_dimensions`,
      sql`(${table.width} IS NULL AND ${table.height} IS NULL)
        OR (${table.width} IS NOT NULL AND ${table.height} IS NOT NULL
          AND ${table.width} > 0 AND ${table.height} > 0)`,
    ),
  ];
}

/** Server-side sessions read by the express-session store (docs/db §4.1). */
export const sessions = sqliteTable(
  'sessions',
  {
    sid: text('sid').primaryKey(),
    data: text('data').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (table) => [
    index('idx_sessions_expires_at').on(table.expiresAt),
    // drizzle-kit 0.31 splits this expression on its comma: in every migration
    // that creates or rebuilds `sessions`, replace the generated line with the
    // SQL of docs/db §10.5.
    index('idx_sessions_user_id').on(
      sql`json_extract(${table.data}, '$.userId')`,
    ),
    requiredDate('ck_sessions_expires_at_format', table.expiresAt),
  ],
);

/** Accounts (docs/db §4.3). */
export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey(),
    username: text('username').notNull(),
    email: text('email'),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    bio: text('bio'),
    avatarPath: text('avatar_path'),
    role: text('role', { enum: USER_ROLES }).notNull(),
    postVisibility: text('post_visibility', { enum: POST_VISIBILITIES })
      .notNull()
      .default('public'),
    groupInvitePolicy: text('group_invite_policy', {
      enum: GROUP_INVITE_POLICIES,
    }).notNull(),
    deletedAt: text('deleted_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_users_username').on(sql`${table.username} COLLATE NOCASE`),
    uniqueIndex('uq_users_email')
      .on(table.email)
      .where(sql`${table.email} IS NOT NULL`),
    uniqueIndex('uq_users_phone')
      .on(table.phone)
      .where(sql`${table.phone} IS NOT NULL`),
    check(
      'ck_users_username',
      sql`length(${table.username}) BETWEEN 3 AND 30
        AND lower(${table.username}) NOT GLOB '*[^a-z0-9_]*'
        AND ${table.username} GLOB '*[a-zA-Z]*'
        AND (${table.deletedAt} IS NOT NULL
          OR lower(${table.username}) NOT GLOB 'deleted_user_*')`,
    ),
    check(
      'ck_users_email',
      sql`${table.email} IS NULL OR (${table.email} = lower(${table.email})
        AND length(${table.email}) BETWEEN 6 AND 254
        AND ${table.email} LIKE '%_@_%._%'
        AND NOT ${table.email} GLOB '*@*@*'
        AND NOT ${table.email} GLOB '* *')`,
    ),
    check(
      'ck_users_phone',
      sql`${table.phone} IS NULL OR (${table.phone} GLOB '+[0-9]*'
        AND NOT substr(${table.phone}, 2) GLOB '*[^0-9]*'
        AND length(${table.phone}) BETWEEN 8 AND 16)`,
    ),
    // Email is mandatory except for an anonymised account (D52, revised).
    check(
      'ck_users_contact',
      sql`${table.deletedAt} IS NOT NULL OR ${table.email} IS NOT NULL`,
    ),
    check('ck_users_bio', optionalLength(table.bio, 500)),
    check('ck_users_avatar_path', optionalLength(table.avatarPath, 512)),
    check(
      'ck_users_role',
      sql`${table.role} IN ('user', 'moderator', 'admin')`,
    ),
    check(
      'ck_users_post_visibility',
      sql`${table.postVisibility} IN ('public', 'friends')`,
    ),
    check(
      'ck_users_group_invite_policy',
      sql`${table.groupInvitePolicy} IN ('public', 'friends')`,
    ),
    optionalDate('ck_users_deleted_at_format', table.deletedAt),
    requiredDate('ck_users_created_at_format', table.createdAt),
  ],
);

/** Password reset links, stored as SHA-256 hashes (docs/db §4.2). */
export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    id: integer('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_password_reset_tokens_token_hash').on(table.tokenHash),
    index('idx_password_reset_tokens_user_id').on(table.userId),
    index('idx_password_reset_tokens_expires_at').on(table.expiresAt),
    requiredDate('ck_password_reset_tokens_expires_at_format', table.expiresAt),
    optionalDate('ck_password_reset_tokens_used_at_format', table.usedAt),
    requiredDate('ck_password_reset_tokens_created_at_format', table.createdAt),
  ],
);

/** Warnings and reversible bans (docs/db §4.4, D24). */
export const userSanctions = sqliteTable(
  'user_sanctions',
  {
    id: integer('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'no action' }),
    moderatorId: integer('moderator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'no action' }),
    sanctionType: text('sanction_type', { enum: SANCTION_TYPES }).notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    liftedAt: text('lifted_at'),
    liftedById: integer('lifted_by_id').references(() => users.id, {
      onDelete: 'no action',
    }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_user_sanctions_user_id').on(table.userId),
    check(
      'ck_user_sanctions_sanction_type',
      sql`${table.sanctionType} IN ('warning', 'ban')`,
    ),
    check(
      'ck_user_sanctions_self',
      sql`${table.userId} <> ${table.moderatorId}`,
    ),
    check(
      'ck_user_sanctions_lifted',
      sql`(${table.liftedAt} IS NULL) = (${table.liftedById} IS NULL)`,
    ),
    check(
      'ck_user_sanctions_reason',
      sql`length(${table.reason}) BETWEEN 1 AND 200`,
    ),
    check('ck_user_sanctions_details', optionalLength(table.details, 2000)),
    optionalDate('ck_user_sanctions_lifted_at_format', table.liftedAt),
    requiredDate('ck_user_sanctions_created_at_format', table.createdAt),
  ],
);

/** Publications and reshares (docs/db §4.6, D18). */
export const posts = sqliteTable(
  'posts',
  {
    id: integer('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    caption: text('caption'),
    sourcePostId: integer('source_post_id').references(
      (): AnySQLiteColumn => posts.id,
      { onDelete: 'no action' },
    ),
    rootPostId: integer('root_post_id').references(
      (): AnySQLiteColumn => posts.id,
      { onDelete: 'no action' },
    ),
    version: integer('version').notNull().default(1),
    publishedAt: text('published_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at'),
    deletedAt: text('deleted_at'),
    deletedById: integer('deleted_by_id').references(() => users.id, {
      onDelete: 'no action',
    }),
  },
  (table) => [
    index('idx_posts_published_at_id')
      .on(table.publishedAt, table.id)
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_posts_user_id_published_at_id')
      .on(table.userId, table.publishedAt, table.id)
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_posts_root_post_id').on(table.rootPostId),
    index('idx_posts_source_post_id').on(table.sourcePostId),
    uniqueIndex('uq_posts_user_id_source_post_id')
      .on(table.userId, table.sourcePostId)
      .where(
        sql`${table.sourcePostId} IS NOT NULL AND ${table.deletedAt} IS NULL`,
      ),
    check(
      'ck_posts_source_post_id',
      sql`${table.sourcePostId} IS NULL OR ${table.sourcePostId} <> ${table.id}`,
    ),
    check(
      'ck_posts_root',
      sql`(${table.sourcePostId} IS NULL) = (${table.rootPostId} IS NULL)`,
    ),
    check(
      'ck_posts_deleted_by',
      sql`(${table.deletedAt} IS NULL) = (${table.deletedById} IS NULL)`,
    ),
    check('ck_posts_caption', optionalLength(table.caption, 2200)),
    check('ck_posts_version', sql`${table.version} > 0`),
    requiredDate('ck_posts_published_at_format', table.publishedAt),
    optionalDate('ck_posts_updated_at_format', table.updatedAt),
    optionalDate('ck_posts_deleted_at_format', table.deletedAt),
  ],
);

/** The single file of an original post (docs/db §4.7, D19). */
export const media = sqliteTable(
  'media',
  {
    id: integer('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    mediaType: text('media_type', { enum: MEDIA_TYPES }).notNull(),
    fileFormat: text('file_format', { enum: FILE_FORMATS }).notNull(),
    sanitizedPath: text('sanitized_path').notNull(),
    displayPath: text('display_path').notNull(),
    transformParams: text('transform_params'),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    durationSeconds: integer('duration_seconds'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_media_post_id').on(table.postId),
    ...fileChecks('media', table),
    check('ck_media_sanitized_path', requiredLength(table.sanitizedPath, 512)),
    check('ck_media_display_path', requiredLength(table.displayPath, 512)),
    check(
      'ck_media_transform_params',
      sql`${table.transformParams} IS NULL OR length(${table.transformParams}) <= 2000`,
    ),
    requiredDate('ck_media_created_at_format', table.createdAt),
  ],
);

/** Files written before their post exists, and renders to erase (D22, D44). */
export const mediaStaging = sqliteTable(
  'media_staging',
  {
    id: integer('id').primaryKey(),
    filePath: text('file_path').notNull(),
    state: text('state', { enum: STAGING_STATES }).notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_media_staging_file_path').on(table.filePath),
    check(
      'ck_media_staging_state',
      sql`${table.state} IN (${sqlList(STAGING_STATES)})`,
    ),
    check('ck_media_staging_file_path', requiredLength(table.filePath, 512)),
    requiredDate('ck_media_staging_created_at_format', table.createdAt),
  ],
);

/** Posts saved by an account (docs/db §4.8). */
export const savedPosts = sqliteTable(
  'saved_posts',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    savedAt: text('saved_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_saved_posts',
      columns: [table.userId, table.postId],
    }),
    index('idx_saved_posts_user_id_saved_at').on(table.userId, table.savedAt),
    requiredDate('ck_saved_posts_saved_at_format', table.savedAt),
  ],
);

/** Comments, on two levels without nesting (docs/db §4.9, D42). */
export const comments = sqliteTable(
  'comments',
  {
    id: integer('id').primaryKey(),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentCommentId: integer('parent_comment_id').references(
      (): AnySQLiteColumn => comments.id,
      { onDelete: 'no action' },
    ),
    body: text('body'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at'),
    deletedAt: text('deleted_at'),
    deletedById: integer('deleted_by_id').references(() => users.id, {
      onDelete: 'no action',
    }),
  },
  (table) => [
    index('idx_comments_post_id_created_at').on(table.postId, table.createdAt),
    index('idx_comments_user_id').on(table.userId),
    index('idx_comments_parent_comment_id').on(table.parentCommentId),
    check('ck_comments_body', optionalLength(table.body, 2200)),
    check(
      'ck_comments_parent_comment_id',
      sql`${table.parentCommentId} IS NULL OR ${table.parentCommentId} <> ${table.id}`,
    ),
    check(
      'ck_comments_deleted_by',
      sql`(${table.deletedAt} IS NULL) = (${table.deletedById} IS NULL)`,
    ),
    requiredDate('ck_comments_created_at_format', table.createdAt),
    optionalDate('ck_comments_updated_at_format', table.updatedAt),
    optionalDate('ck_comments_deleted_at_format', table.deletedAt),
  ],
);

/** One reaction per account and post (docs/db §4.11, D63). */
export const postReactions = sqliteTable(
  'post_reactions',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    reactionType: text('reaction_type', { enum: REACTION_TYPES }).notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_post_reactions',
      columns: [table.userId, table.postId],
    }),
    index('idx_post_reactions_post_id').on(table.postId),
    check(
      'ck_post_reactions_reaction_type',
      sql`${table.reactionType} IN (${sqlList(REACTION_TYPES)})`,
    ),
    requiredDate('ck_post_reactions_created_at_format', table.createdAt),
  ],
);

/** One reaction per account and comment (docs/db §4.11, D57, D63). */
export const commentReactions = sqliteTable(
  'comment_reactions',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    commentId: integer('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    reactionType: text('reaction_type', { enum: REACTION_TYPES }).notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_comment_reactions',
      columns: [table.userId, table.commentId],
    }),
    // Added in #61: counting the likes of a comment must not scan the table.
    index('idx_comment_reactions_comment_id').on(table.commentId),
    check(
      'ck_comment_reactions_reaction_type',
      sql`${table.reactionType} IN (${sqlList(REACTION_TYPES)})`,
    ),
    requiredDate('ck_comment_reactions_created_at_format', table.createdAt),
  ],
);

/** Hashtags, stored lowercase, NFC, without the # (docs/db §4.12, D47, D56). */
export const hashtags = sqliteTable(
  'hashtags',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_hashtags_name').on(table.name),
    // lower() only folds ASCII: Zod lowercases the rest (D56).
    check(
      'ck_hashtags_name',
      sql`${table.name} = lower(${table.name}) AND ${requiredLength(table.name, 100)}`,
    ),
    requiredDate('ck_hashtags_created_at_format', table.createdAt),
  ],
);

/** Hashtags of an original post [D38]. */
export const postHashtags = sqliteTable(
  'post_hashtags',
  {
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    hashtagId: integer('hashtag_id')
      .notNull()
      .references(() => hashtags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      name: 'pk_post_hashtags',
      columns: [table.postId, table.hashtagId],
    }),
    index('idx_post_hashtags_hashtag_id').on(table.hashtagId),
  ],
);

/** Trending hashtags, recomputed in one transaction (docs/db §4.12, D50). */
export const hashtagTrends = sqliteTable(
  'hashtag_trends',
  {
    hashtagId: integer('hashtag_id')
      .notNull()
      .references(() => hashtags.id, { onDelete: 'cascade' }),
    period: text('period', { enum: TREND_PERIODS }).notNull(),
    postCount: integer('post_count').notNull(),
    computedAt: text('computed_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_hashtag_trends',
      columns: [table.hashtagId, table.period],
    }),
    check(
      'ck_hashtag_trends_period',
      sql`${table.period} IN (${sqlList(TREND_PERIODS)})`,
    ),
    check('ck_hashtag_trends_post_count', sql`${table.postCount} >= 0`),
    requiredDate('ck_hashtag_trends_computed_at_format', table.computedAt),
  ],
);

/** Blocks, stored one way and read both ways (docs/db §4.5, D48). */
export const blocks = sqliteTable(
  'blocks',
  {
    blockerId: integer('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: integer('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_blocks',
      columns: [table.blockerId, table.blockedId],
    }),
    index('idx_blocks_blocked_id').on(table.blockedId),
    check('ck_blocks_self', sql`${table.blockerId} <> ${table.blockedId}`),
    requiredDate('ck_blocks_created_at_format', table.createdAt),
  ],
);

/**
 * One row per pair, smallest id first (docs/db §4.13, D37, D49).
 * Callers order the pair with Math.min and Math.max.
 */
export const friendships = sqliteTable(
  'friendships',
  {
    lowUserId: integer('low_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    highUserId: integer('high_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requesterId: integer('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status', { enum: FRIENDSHIP_STATUSES }).notNull(),
    requestedAt: text('requested_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({
      name: 'pk_friendships',
      columns: [table.lowUserId, table.highUserId],
    }),
    index('idx_friendships_high_user_id').on(table.highUserId),
    check(
      'ck_friendships_order',
      sql`${table.lowUserId} < ${table.highUserId}`,
    ),
    check(
      'ck_friendships_requester',
      sql`${table.requesterId} IN (${table.lowUserId}, ${table.highUserId})`,
    ),
    check(
      'ck_friendships_status',
      sql`${table.status} IN (${sqlList(FRIENDSHIP_STATUSES)})`,
    ),
    requiredDate('ck_friendships_requested_at_format', table.requestedAt),
  ],
);

/** Private and group conversations (docs/db §4.14). */
export const conversations = sqliteTable(
  'conversations',
  {
    id: integer('id').primaryKey(),
    name: text('name'),
    isGroup: integer('is_group', { mode: 'boolean' }).notNull(),
    createdById: integer('created_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'no action' }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    check('ck_conversations_is_group', sql`${table.isGroup} IN (0, 1)`),
    check('ck_conversations_name', optionalLength(table.name, 100)),
    requiredDate('ck_conversations_created_at_format', table.createdAt),
  ],
);

/** Members of a conversation; unread counts are computed, never stored [D16]. */
export const conversationMembers = sqliteTable(
  'conversation_members',
  {
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addedById: integer('added_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'no action' }),
    addedAt: text('added_at').notNull().$defaultFn(nowIso),
    lastReadAt: text('last_read_at'),
  },
  (table) => [
    primaryKey({
      name: 'pk_conversation_members',
      columns: [table.conversationId, table.userId],
    }),
    index('idx_conversation_members_user_id').on(table.userId),
    requiredDate('ck_conversation_members_added_at_format', table.addedAt),
    optionalDate(
      'ck_conversation_members_last_read_at_format',
      table.lastReadAt,
    ),
  ],
);

/** Messages; only their author deletes them, hence no deleted_by_id. */
export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey(),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    authorId: integer('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body'),
    sentAt: text('sent_at').notNull().$defaultFn(nowIso),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('idx_messages_conversation_id_sent_at_id').on(
      table.conversationId,
      table.sentAt,
      table.id,
    ),
    check('ck_messages_body', optionalLength(table.body, 5000)),
    requiredDate('ck_messages_sent_at_format', table.sentAt),
    optionalDate('ck_messages_deleted_at_format', table.deletedAt),
  ],
);

/** Sanitised file attached to a message (docs/db §4.14, D10, D36, D43). */
export const messageAttachments = sqliteTable(
  'message_attachments',
  {
    id: integer('id').primaryKey(),
    messageId: integer('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    mediaType: text('media_type', { enum: MEDIA_TYPES }).notNull(),
    fileFormat: text('file_format', { enum: FILE_FORMATS }).notNull(),
    filePath: text('file_path').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    durationSeconds: integer('duration_seconds'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('uq_message_attachments_message_id').on(table.messageId),
    ...fileChecks('message_attachments', table),
    check(
      'ck_message_attachments_file_path',
      requiredLength(table.filePath, 512),
    ),
    requiredDate('ck_message_attachments_created_at_format', table.createdAt),
  ],
);

/**
 * Idempotent post creation (docs/db §4.10, D23). The four conditional
 * writes of §10.6 live in the backend; the base keeps one row per key.
 */
export const idempotencyReservations = sqliteTable(
  'idempotency_reservations',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    // NO ACTION: a replay must answer 404 by an explicit test (§5.2).
    postId: integer('post_id').references(() => posts.id, {
      onDelete: 'no action',
    }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    heartbeatAt: text('heartbeat_at').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'pk_idempotency_reservations',
      columns: [table.userId, table.key],
    }),
    check('ck_idempotency_reservations_key', requiredLength(table.key, 128)),
    requiredDate(
      'ck_idempotency_reservations_created_at_format',
      table.createdAt,
    ),
    requiredDate(
      'ck_idempotency_reservations_heartbeat_at_format',
      table.heartbeatAt,
    ),
    requiredDate(
      'ck_idempotency_reservations_expires_at_format',
      table.expiresAt,
    ),
  ],
);

/**
 * Reports on a post, a comment or an account (docs/db §4.15). The target
 * link is emptied by an explicit UPDATE when the content goes (D31): never
 * by cascade, and target_snapshot keeps the evidence.
 */
export const reports = sqliteTable(
  'reports',
  {
    id: integer('id').primaryKey(),
    reporterId: integer('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'no action' }),
    targetType: text('target_type', { enum: REPORT_TARGET_TYPES }).notNull(),
    postId: integer('post_id').references(() => posts.id, {
      onDelete: 'no action',
    }),
    commentId: integer('comment_id').references(() => comments.id, {
      onDelete: 'no action',
    }),
    reportedUserId: integer('reported_user_id').references(() => users.id, {
      onDelete: 'no action',
    }),
    targetSnapshot: text('target_snapshot'),
    reason: text('reason', { enum: REPORT_REASONS }).notNull(),
    details: text('details'),
    status: text('status', { enum: REPORT_STATUSES }).notNull(),
    moderatorId: integer('moderator_id').references(() => users.id, {
      onDelete: 'no action',
    }),
    reportedAt: text('reported_at').notNull().$defaultFn(nowIso),
    resolvedAt: text('resolved_at'),
  },
  (table) => [
    index('idx_reports_status_reported_at').on(table.status, table.reportedAt),
    index('idx_reports_post_id')
      .on(table.postId)
      .where(sql`${table.postId} IS NOT NULL`),
    index('idx_reports_comment_id')
      .on(table.commentId)
      .where(sql`${table.commentId} IS NOT NULL`),
    index('idx_reports_reported_user_id')
      .on(table.reportedUserId)
      .where(sql`${table.reportedUserId} IS NOT NULL`),
    uniqueIndex('uq_reports_reporter_id_post_id')
      .on(table.reporterId, table.postId)
      .where(sql`${table.postId} IS NOT NULL`),
    uniqueIndex('uq_reports_reporter_id_comment_id')
      .on(table.reporterId, table.commentId)
      .where(sql`${table.commentId} IS NOT NULL`),
    uniqueIndex('uq_reports_reporter_id_reported_user_id')
      .on(table.reporterId, table.reportedUserId)
      .where(sql`${table.reportedUserId} IS NOT NULL`),
    check(
      'ck_reports_target_type',
      sql`${table.targetType} IN (${sqlList(REPORT_TARGET_TYPES)})`,
    ),
    check(
      'ck_reports_reason',
      sql`${table.reason} IN (${sqlList(REPORT_REASONS)})`,
    ),
    check(
      'ck_reports_status',
      sql`${table.status} IN (${sqlList(REPORT_STATUSES)})`,
    ),
    // At most one target, matching target_type. Zero is allowed on purpose:
    // the link is emptied when the content is deleted (D31).
    check(
      'ck_reports_target',
      sql`(${table.postId} IS NOT NULL) + (${table.commentId} IS NOT NULL)
          + (${table.reportedUserId} IS NOT NULL) <= 1
        AND (${table.postId} IS NULL OR ${table.targetType} = 'post')
        AND (${table.commentId} IS NULL OR ${table.targetType} = 'comment')
        AND (${table.reportedUserId} IS NULL OR ${table.targetType} = 'user')`,
    ),
    check(
      'ck_reports_resolution',
      sql`(${table.status} = 'pending' AND ${table.resolvedAt} IS NULL
          AND ${table.moderatorId} IS NULL)
        OR (${table.status} IN ('resolved', 'dismissed')
          AND ${table.resolvedAt} IS NOT NULL AND ${table.moderatorId} IS NOT NULL)`,
    ),
    check(
      'ck_reports_self',
      sql`${table.reportedUserId} IS NULL OR ${table.reporterId} <> ${table.reportedUserId}`,
    ),
    check('ck_reports_details', optionalLength(table.details, 2000)),
    requiredDate('ck_reports_reported_at_format', table.reportedAt),
    optionalDate('ck_reports_resolved_at_format', table.resolvedAt),
  ],
);

/** Notifications (docs/db §4.16, D21, D57). Targets survive as SET NULL. */
export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey(),
    recipientId: integer('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorId: integer('actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notificationType: text('notification_type', {
      enum: NOTIFICATION_TYPES,
    }).notNull(),
    postId: integer('post_id').references(() => posts.id, {
      onDelete: 'set null',
    }),
    commentId: integer('comment_id').references(() => comments.id, {
      onDelete: 'set null',
    }),
    messageId: integer('message_id').references(() => messages.id, {
      onDelete: 'set null',
    }),
    reportId: integer('report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    sanctionId: integer('sanction_id').references(() => userSanctions.id, {
      onDelete: 'set null',
    }),
    isRead: integer('is_read', { mode: 'boolean' }).notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('idx_notifications_recipient_id_is_read_created_at').on(
      table.recipientId,
      table.isRead,
      table.createdAt,
    ),
    // Added in #61: finds the notifications when a report is purged (D40).
    index('idx_notifications_report_id').on(table.reportId),
    index('idx_notifications_recipient_id_created_at').on(
      table.recipientId,
      table.createdAt,
    ),
    check(
      'ck_notifications_self',
      sql`${table.actorId} IS NULL OR ${table.actorId} <> ${table.recipientId}`,
    ),
    // At most one target, matching the type; `like` may target a comment (D57).
    check(
      'ck_notifications_target',
      sql`(${table.postId} IS NOT NULL) + (${table.commentId} IS NOT NULL)
          + (${table.messageId} IS NOT NULL) + (${table.reportId} IS NOT NULL)
          + (${table.sanctionId} IS NOT NULL) <= 1
        AND (${table.postId} IS NULL OR ${table.notificationType} IN ('like', 'reshare'))
        AND (${table.commentId} IS NULL OR ${table.notificationType} IN ('like', 'comment', 'reply'))
        AND (${table.messageId} IS NULL OR ${table.notificationType} = 'message')
        AND (${table.reportId} IS NULL OR ${table.notificationType} = 'moderation')
        AND (${table.sanctionId} IS NULL OR ${table.notificationType} = 'moderation')`,
    ),
    check(
      'ck_notifications_notification_type',
      sql`${table.notificationType} IN (${sqlList(NOTIFICATION_TYPES)})`,
    ),
    check('ck_notifications_is_read', sql`${table.isRead} IN (0, 1)`),
    requiredDate('ck_notifications_created_at_format', table.createdAt),
  ],
);

/** Completed comment requests only. The row and comment commit together (D65). */
export const commentIdempotencyReservations = sqliteTable(
  'comment_idempotency_reservations',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    commentId: integer('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'pk_comment_idempotency_reservations',
      columns: [t.userId, t.key],
    }),
    check(
      'ck_comment_idempotency_reservations_key',
      requiredLength(t.key, 128),
    ),
    check(
      'ck_comment_idempotency_reservations_hash',
      sql`length(${t.requestHash}) = 64 AND ${t.requestHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    requiredDate(
      'ck_comment_idempotency_reservations_created_at_format',
      t.createdAt,
    ),
    requiredDate(
      'ck_comment_idempotency_reservations_expires_at_format',
      t.expiresAt,
    ),
    check(
      'ck_comment_idempotency_reservations_lifetime',
      sql`${t.expiresAt} IS strftime('%Y-%m-%dT%H:%M:%fZ', ${t.createdAt}, '+1 day')`,
    ),
    index('idx_comment_idempotency_reservations_expires_at').on(t.expiresAt),
    index('idx_comment_idempotency_reservations_comment_id').on(t.commentId),
  ],
);
