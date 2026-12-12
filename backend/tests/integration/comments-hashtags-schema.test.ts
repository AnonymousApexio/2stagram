import type Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  VALID_AT,
  createTestDatabase,
  expectCheck,
  insertPublicationFixtures,
  insertValid,
} from './database-helpers.ts';

type Overrides = Record<string, string | number | null>;

let database: Database.Database;

beforeEach(() => {
  database = createTestDatabase();
  insertPublicationFixtures(database);
});

/** The 13 date columns of this pull request. */
const DATE_COLUMNS: [string, string, Overrides][] = [
  ['posts', 'published_at', { id: 2 }],
  ['posts', 'updated_at', { id: 2 }],
  ['posts', 'deleted_at', { id: 2, deleted_by_id: 1 }],
  ['media', 'created_at', {}],
  ['media_staging', 'created_at', {}],
  ['saved_posts', 'saved_at', {}],
  ['comments', 'created_at', { id: 2 }],
  ['comments', 'updated_at', { id: 2 }],
  ['comments', 'deleted_at', { id: 2, deleted_by_id: 2 }],
  ['post_reactions', 'created_at', {}],
  ['comment_reactions', 'created_at', {}],
  ['hashtags', 'created_at', { id: 2, name: 'chien' }],
  ['hashtag_trends', 'computed_at', {}],
];

describe('date format', () => {
  it.each(DATE_COLUMNS)(
    'should_reject_date_when_milliseconds_missing_on_%s_%s',
    (table, column, overrides) => {
      expectCheck(
        () =>
          insertValid(database, table, {
            ...overrides,
            [column]: '2026-12-09T10:00:00Z',
          }),
        `ck_${table}_${column}_format`,
      );
    },
  );
});

describe('comments', () => {
  const insertComment = (overrides: Overrides) =>
    insertValid(database, 'comments', { id: 2, ...overrides });

  it.each([
    [
      'parent_is_itself',
      { parent_comment_id: 2 },
      'ck_comments_parent_comment_id',
    ],
    [
      'deleted_without_author',
      { deleted_at: VALID_AT },
      'ck_comments_deleted_by',
    ],
    ['author_without_deletion', { deleted_by_id: 2 }, 'ck_comments_deleted_by'],
    ['body_is_empty', { body: '' }, 'ck_comments_body'],
    ['body_exceeds_2200', { body: 'é'.repeat(2201) }, 'ck_comments_body'],
  ])('should_reject_comment_when_%s', (_case, overrides, constraint) => {
    expectCheck(() => insertComment(overrides), constraint);
  });

  it('should_accept_reply_and_erased_body_when_valid', () => {
    expect(() =>
      insertComment({ parent_comment_id: 1, body: 'é'.repeat(2200) }),
    ).not.toThrow();
    expect(() =>
      database
        .prepare(
          'UPDATE comments SET body = NULL, deleted_at = ?, deleted_by_id = 2 WHERE id = 1',
        )
        .run(VALID_AT),
    ).not.toThrow();
  });
});

describe('reactions', () => {
  it.each(['post_reactions', 'comment_reactions'])(
    'should_reject_reaction_type_when_value_is_love_on_%s',
    (table) => {
      expectCheck(
        () => insertValid(database, table, { reaction_type: 'love' }),
        `ck_${table}_reaction_type`,
      );
    },
  );

  it('should_update_reaction_when_composite_key_conflicts', () => {
    insertValid(database, 'post_reactions');
    database
      .prepare(
        `INSERT INTO post_reactions (user_id, post_id, reaction_type, created_at)
         VALUES (2, 1, 'dislike', '2026-12-31T00:00:00.000Z')
         ON CONFLICT (user_id, post_id) DO UPDATE SET reaction_type = excluded.reaction_type`,
      )
      .run();
    const row = database
      .prepare('SELECT reaction_type, created_at FROM post_reactions')
      .get();
    expect(row).toEqual({ reaction_type: 'dislike', created_at: VALID_AT });
  });

  it('should_use_comment_index_when_counting_comment_likes', () => {
    const plan = database
      .prepare(
        'EXPLAIN QUERY PLAN SELECT COUNT(*) FROM comment_reactions WHERE comment_id = ?',
      )
      .all(1) as { detail: string }[];
    expect(plan.map((row) => row.detail).join(' ')).toContain(
      'idx_comment_reactions_comment_id',
    );
  });
});

describe('hashtags', () => {
  const insertHashtag = (name: string) =>
    insertValid(database, 'hashtags', { id: 2, name });

  it.each(['Paris', 'ÉTÉ', '', 'a'.repeat(101)])(
    'should_reject_hashtag_name_when_value_is_%s',
    (name) => {
      expectCheck(() => insertHashtag(name), 'ck_hashtags_name');
    },
  );

  it.each(['été', 'Été', 'École'])(
    'should_accept_hashtag_name_when_value_is_%s',
    (name) => {
      // Known limit (D56): lower() only folds ASCII, Zod lowercases the rest.
      expect(() => insertHashtag(name)).not.toThrow();
    },
  );

  it('should_reject_hashtag_when_name_already_exists', () => {
    expect(() => insertHashtag('chat')).toThrow('UNIQUE constraint failed');
  });

  it.each([
    ['period_is_30d', { period: '30d' }, 'ck_hashtag_trends_period'],
    [
      'post_count_is_negative',
      { post_count: -1 },
      'ck_hashtag_trends_post_count',
    ],
  ])('should_reject_trend_when_%s', (_case, overrides, constraint) => {
    expectCheck(
      () => insertValid(database, 'hashtag_trends', overrides),
      constraint,
    );
  });

  it('should_remove_links_and_trends_when_post_and_hashtag_are_deleted', () => {
    insertValid(database, 'post_hashtags');
    insertValid(database, 'hashtag_trends');
    database.prepare('DELETE FROM posts WHERE id = 1').run();
    database.prepare('DELETE FROM hashtags WHERE id = 1').run();
    const remaining = database
      .prepare(
        'SELECT (SELECT COUNT(*) FROM post_hashtags) + (SELECT COUNT(*) FROM hashtag_trends)',
      )
      .pluck()
      .get();
    expect(remaining).toBe(0);
  });
});
