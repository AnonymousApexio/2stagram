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
const insertPost = (overrides: Overrides) =>
  insertValid(database, 'posts', { id: 2, ...overrides });
const insertMedia = (overrides: Overrides) =>
  insertValid(database, 'media', overrides);

beforeEach(() => {
  database = createTestDatabase();
  insertPublicationFixtures(database);
});

describe('posts', () => {
  it.each([
    [
      'source_is_itself',
      { source_post_id: 2, root_post_id: 2 },
      'ck_posts_source_post_id',
    ],
    ['source_without_root', { source_post_id: 1 }, 'ck_posts_root'],
    ['root_without_source', { root_post_id: 1 }, 'ck_posts_root'],
    ['deleted_without_author', { deleted_at: VALID_AT }, 'ck_posts_deleted_by'],
    ['author_without_deletion', { deleted_by_id: 1 }, 'ck_posts_deleted_by'],
    ['version_is_zero', { version: 0 }, 'ck_posts_version'],
  ])('should_reject_post_when_%s', (_case, overrides, constraint) => {
    expectCheck(() => insertPost(overrides), constraint);
  });

  it('should_bound_caption_when_length_is_checked', () => {
    expect(() => insertPost({ caption: 'é'.repeat(2200) })).not.toThrow();
    expectCheck(
      () => insertPost({ id: 3, caption: 'é'.repeat(2201) }),
      'ck_posts_caption',
    );
    expectCheck(() => insertPost({ id: 3, caption: '' }), 'ck_posts_caption');
  });

  it('should_default_version_to_one_when_omitted', () => {
    const row = database
      .prepare('SELECT version FROM posts WHERE id = 1')
      .get();
    expect(row).toEqual({ version: 1 });
  });

  it('should_reject_second_active_reshare_when_same_source', () => {
    insertPost({
      user_id: 2,
      caption: null,
      source_post_id: 1,
      root_post_id: 1,
    });
    expect(() =>
      insertPost({ id: 3, user_id: 2, source_post_id: 1, root_post_id: 1 }),
    ).toThrow('UNIQUE constraint failed');
  });

  it('should_accept_reshare_again_when_previous_one_is_deleted', () => {
    insertPost({ user_id: 2, source_post_id: 1, root_post_id: 1 });
    database
      .prepare(
        'UPDATE posts SET deleted_at = ?, deleted_by_id = 2 WHERE id = 2',
      )
      .run(VALID_AT);
    expect(() =>
      insertPost({ id: 3, user_id: 2, source_post_id: 1, root_post_id: 1 }),
    ).not.toThrow();
  });

  it.each([
    'SELECT id FROM posts WHERE deleted_at IS NULL ORDER BY published_at DESC, id DESC LIMIT 20',
    'SELECT id FROM posts WHERE user_id = 1 AND deleted_at IS NULL ORDER BY published_at DESC, id DESC LIMIT 20',
  ])('should_use_partial_feed_index_when_reading_%s', (query) => {
    const plan = database.prepare(`EXPLAIN QUERY PLAN ${query}`).all() as {
      detail: string;
    }[];
    expect(plan.map((row) => row.detail).join(' ')).toMatch(
      /idx_posts_(user_id_)?published_at_id/,
    );
  });
});

describe('media', () => {
  it.each([
    ['photo', 'jpg'],
    ['photo', 'jpeg'],
    ['photo', 'png'],
    ['photo', 'webp'],
    ['photo', 'gif'],
    ['video', 'mp4'],
  ])('should_accept_media_when_type_is_%s_and_format_%s', (type, format) => {
    expect(() =>
      insertMedia({
        media_type: type,
        file_format: format,
        duration_seconds: type === 'video' ? 12 : null,
      }),
    ).not.toThrow();
  });

  it.each(['svg', 'webm'])(
    'should_reject_file_format_when_%s',
    (fileFormat) => {
      expectCheck(
        () => insertMedia({ file_format: fileFormat }),
        'ck_media_file_format',
      );
    },
  );

  it.each([
    ['media_type_is_audio', { media_type: 'audio' }, 'ck_media_media_type'],
    ['photo_is_mp4', { file_format: 'mp4' }, 'ck_media_type_format'],
    [
      'video_is_gif',
      { media_type: 'video', file_format: 'gif' },
      'ck_media_type_format',
    ],
    [
      'photo_has_duration',
      { duration_seconds: 12 },
      'ck_media_duration_seconds',
    ],
    [
      'video_duration_is_zero',
      { media_type: 'video', file_format: 'mp4', duration_seconds: 0 },
      'ck_media_duration_seconds',
    ],
    ['size_is_zero', { size_bytes: 0 }, 'ck_media_size_bytes'],
    ['size_exceeds_25_mib', { size_bytes: 26_214_401 }, 'ck_media_size_bytes'],
    ['width_is_zero', { width: 0 }, 'ck_media_dimensions'],
    ['height_is_missing', { height: null }, 'ck_media_dimensions'],
    ['width_is_missing', { width: null }, 'ck_media_dimensions'],
    [
      'sanitized_path_is_empty',
      { sanitized_path: '' },
      'ck_media_sanitized_path',
    ],
    [
      'display_path_exceeds_512',
      { display_path: 'x'.repeat(513) },
      'ck_media_display_path',
    ],
    [
      'transform_params_exceed_2000',
      { transform_params: 'x'.repeat(2001) },
      'ck_media_transform_params',
    ],
  ])('should_reject_media_when_%s', (_case, overrides, constraint) => {
    expectCheck(() => insertMedia(overrides), constraint);
  });

  it('should_accept_media_when_size_is_exactly_25_mib', () => {
    expect(() => insertMedia({ size_bytes: 26_214_400 })).not.toThrow();
  });

  it('should_reject_second_media_when_post_already_has_one', () => {
    insertMedia({});
    expect(() => insertMedia({})).toThrow('UNIQUE constraint failed');
  });
});

describe('media_staging and saved_posts', () => {
  it.each([
    ['state_is_deleted', { state: 'deleted' }, 'ck_media_staging_state'],
    ['file_path_is_empty', { file_path: '' }, 'ck_media_staging_file_path'],
    [
      'file_path_exceeds_512',
      { file_path: 'x'.repeat(513) },
      'ck_media_staging_file_path',
    ],
  ])('should_reject_staged_file_when_%s', (_case, overrides, constraint) => {
    expectCheck(
      () => insertValid(database, 'media_staging', overrides),
      constraint,
    );
  });

  it('should_mark_file_orphaned_when_path_already_staged', () => {
    insertValid(database, 'media_staging');
    database
      .prepare(
        `INSERT INTO media_staging (file_path, state, created_at) VALUES (?, 'orphaned', ?)
         ON CONFLICT (file_path) DO UPDATE SET state = 'orphaned'`,
      )
      .run('staging/1.jpg', VALID_AT);
    const rows = database.prepare('SELECT state FROM media_staging').all();
    expect(rows).toEqual([{ state: 'orphaned' }]);
  });

  it('should_reject_save_when_post_is_already_saved', () => {
    insertValid(database, 'saved_posts');
    expect(() => insertValid(database, 'saved_posts')).toThrow(
      'UNIQUE constraint failed',
    );
  });
});
