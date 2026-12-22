import type Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPublicationPersistence } from '../../src/repositories/publication-persistence.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

let db: Database.Database;
const file = {
  fileFormat: 'webp' as const,
  mediaType: 'photo' as const,
  sizeBytes: 123,
  width: 3,
  height: 2,
};
const filePath = '22222222-2222-4222-8222-222222222222.webp';
const input = {
  userId: 1,
  caption: null,
  publishedAt: VALID_AT,
  filePath,
  file,
};

beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'media_staging', { file_path: filePath });
});
afterEach(() => db.close());

it('should_use_the_ordered_index_when_reading_the_global_feed', () => {
  const persistence = createPublicationPersistence(db);
  const prepare = vi.spyOn(db, 'prepare');
  persistence.listVisible({ viewerId: 1, acceptedFriendIds: [], limit: 20 });
  const sql = prepare.mock.calls.find(([query]) =>
    /order by/i.test(query),
  )?.[0];
  prepare.mockRestore();
  if (!sql) throw new Error('Missing feed query');
  // Replay the actual parameterized query with one binding per placeholder.
  const plan = db
    .prepare<unknown[], { detail: string }>('EXPLAIN QUERY PLAN ' + sql)
    .all(...Array.from(sql.matchAll(/\?/g), () => 1))
    .map((row) => row.detail);
  expect(plan).toContainEqual(
    expect.stringContaining('idx_posts_published_at_id'),
  );
  expect(plan.join(' ')).not.toContain('TEMP B-TREE');
});

it('should_only_list_originals_when_a_reshare_has_no_media', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal(input);
  insertValid(db, 'posts', {
    id: postId + 1,
    user_id: 2,
    source_post_id: postId,
    root_post_id: postId,
  });
  const query = { viewerId: 2, acceptedFriendIds: [], limit: 20 };
  expect(persistence.listVisible(query).map((row) => row.post.id)).toEqual([
    postId,
  ]);
  expect(persistence.findForAccess(postId + 1, 2)).toBeUndefined();
});

it('should_mark_an_existing_staging_entry_as_orphaned_when_deleting', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal(input);
  insertValid(db, 'media_staging', { file_path: filePath });
  expect(
    persistence.deleteOriginal({
      postId,
      userId: 1,
      expectedVersion: 1,
      deletedAt: VALID_AT,
    }),
  ).toBe(true);
  expect(
    db.prepare('SELECT file_path, state FROM media_staging').all(),
  ).toEqual([{ file_path: filePath, state: 'orphaned' }]);
  expect(db.prepare('SELECT id FROM media').all()).toEqual([]);
});

it('should_allocate_post_id_and_consume_staging_when_post_and_media_commit', () => {
  const persistence = createPublicationPersistence(db);
  const id = persistence.createOriginal(input);
  expect(id).toBeGreaterThan(0);
  expect(
    persistence.findVisible({ postId: id, viewerId: 2, acceptedFriendIds: [] }),
  ).toMatchObject({
    post: { id, userId: 1, caption: null, publishedAt: VALID_AT, version: 1 },
    author: { id: 1, username: 'kleiton' },
    media: {
      postId: id,
      displayPath: filePath,
      sanitizedPath: filePath,
      ...file,
    },
  });
  expect(db.prepare('SELECT file_path FROM media_staging').all()).toEqual([]);
});

it('should_rollback_post_and_keep_staging_when_media_insert_fails', () => {
  const persistence = createPublicationPersistence(db);
  expect(() =>
    persistence.createOriginal({ ...input, file: { ...file, sizeBytes: 0 } }),
  ).toThrow('ck_media_size_bytes');
  expect(db.prepare('SELECT id FROM posts').all()).toEqual([]);
  expect(db.prepare('SELECT id FROM media').all()).toEqual([]);
  expect(db.prepare('SELECT file_path FROM media_staging').all()).toEqual([
    { file_path: filePath },
  ]);
});

it('should_refuse_creation_when_staging_was_already_consumed', () => {
  const persistence = createPublicationPersistence(db);
  persistence.createOriginal(input);
  expect(() => persistence.createOriginal(input)).toThrow(
    'Media staging is missing',
  );
  expect(db.prepare('SELECT id FROM posts').all()).toHaveLength(1);
});

it('should_recheck_account_visibility_when_a_post_becomes_friends_only', () => {
  const persistence = createPublicationPersistence(db);
  const id = persistence.createOriginal(input);
  const lookup = { postId: id, viewerId: 2, acceptedFriendIds: [] };
  expect(persistence.findVisible(lookup)?.post.version).toBe(1);
  db.prepare("UPDATE users SET post_visibility = 'friends' WHERE id = 1").run();
  expect(persistence.findVisible(lookup)).toBeUndefined();
  expect(
    persistence.findVisible({ ...lookup, acceptedFriendIds: [1] })?.post
      .version,
  ).toBe(1);
  expect(
    persistence.findVisible({ ...lookup, viewerId: 1 })?.post.version,
  ).toBe(1);
});

it('should_hide_the_post_and_its_media_when_post_is_soft_deleted', () => {
  const persistence = createPublicationPersistence(db);
  const id = persistence.createOriginal(input);
  db.prepare(
    'UPDATE posts SET deleted_at = ?, deleted_by_id = ? WHERE id = ?',
  ).run(VALID_AT, 1, id);
  expect(
    persistence.findVisible({ postId: id, viewerId: 1, acceptedFriendIds: [] }),
  ).toBeUndefined();
});

it('should_filter_before_paginating_when_feed_contains_hidden_posts', () => {
  const persistence = createPublicationPersistence(db);
  const first = persistence.createOriginal(input);
  const laterPath = '33333333-3333-4333-8333-333333333333.webp';
  insertValid(db, 'media_staging', { file_path: laterPath });
  const later = persistence.createOriginal({ ...input, filePath: laterPath });
  const hiddenPath = '44444444-4444-4444-8444-444444444444.webp';
  insertValid(db, 'media_staging', { file_path: hiddenPath });
  const hidden = persistence.createOriginal({
    ...input,
    userId: 2,
    filePath: hiddenPath,
  });
  db.prepare("UPDATE users SET post_visibility = 'friends' WHERE id = 2").run();
  const query = { viewerId: 1, acceptedFriendIds: [], limit: 1 };
  expect(persistence.listVisible(query).map(({ post }) => post.id)).toEqual([
    later,
  ]);
  expect(
    persistence
      .listVisible({ ...query, after: { id: later, publishedAt: VALID_AT } })
      .map(({ post }) => post.id),
  ).toEqual([first]);
  expect(persistence.listVisible({ ...query, authorId: 2 })).toEqual([]);
  expect(
    persistence
      .listVisible({ ...query, authorId: 2, acceptedFriendIds: [2] })
      .map(({ post }) => post.id),
  ).toEqual([hidden]);
});

it('should_update_caption_once_when_owner_and_expected_version_match', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal(input);
  const patch = {
    postId,
    userId: 1,
    expectedVersion: 1,
    caption: 'Été 📷',
    updatedAt: VALID_AT,
  };
  expect(persistence.updateCaption({ ...patch, userId: 2 })).toBe(false);
  expect(persistence.updateCaption(patch)).toBe(true);
  expect(persistence.updateCaption({ ...patch, caption: null })).toBe(false);
  expect(
    persistence.findVisible({ postId, viewerId: 1, acceptedFriendIds: [] })
      ?.post,
  ).toMatchObject({ version: 2, caption: 'Été 📷' });
});

it('should_swap_media_and_mark_old_file_when_replacement_commits', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal(input);
  const nextPath = '33333333-3333-4333-8333-333333333333.webp';
  insertValid(db, 'media_staging', { file_path: nextPath });
  const replacement = {
    postId,
    userId: 1,
    expectedVersion: 1,
    updatedAt: VALID_AT,
    filePath: nextPath,
    file,
  };
  expect(persistence.replaceMedia({ ...replacement, expectedVersion: 2 })).toBe(
    false,
  );
  expect(() =>
    persistence.replaceMedia({
      ...replacement,
      file: { ...file, sizeBytes: 0 },
    }),
  ).toThrow('ck_media_size_bytes');
  const lookup = { postId, viewerId: 1, acceptedFriendIds: [] };
  expect(persistence.findVisible(lookup)).toMatchObject({
    post: { version: 1 },
    media: { displayPath: filePath },
  });
  expect(persistence.replaceMedia(replacement)).toBe(true);
  expect(persistence.findVisible(lookup)).toMatchObject({
    post: { version: 2 },
    media: { displayPath: nextPath },
  });
  expect(
    db.prepare('SELECT file_path, state FROM media_staging').all(),
  ).toEqual([{ file_path: filePath, state: 'orphaned' }]);
});

it('should_delete_logically_and_queue_media_when_owner_version_matches', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal({
    ...input,
    caption: 'À supprimer',
  });
  const deletion = {
    postId,
    userId: 1,
    expectedVersion: 1,
    deletedAt: VALID_AT,
  };
  expect(persistence.deleteOriginal({ ...deletion, userId: 2 })).toBe(false);
  expect(persistence.deleteOriginal(deletion)).toBe(true);
  expect(persistence.deleteOriginal(deletion)).toBe(false);
  expect(
    db.prepare('SELECT caption, deleted_at, deleted_by_id FROM posts').get(),
  ).toEqual({ caption: null, deleted_at: VALID_AT, deleted_by_id: 1 });
  expect(db.prepare('SELECT id FROM media').all()).toEqual([]);
  expect(
    db.prepare('SELECT file_path, state FROM media_staging').all(),
  ).toEqual([{ file_path: filePath, state: 'orphaned' }]);
});

it('should_reject_media_commits_when_author_is_deleted_or_banned', () => {
  const persistence = createPublicationPersistence(db);
  const postId = persistence.createOriginal(input);
  const nextPath = '22222222-2222-4222-8222-222222222222.webp';
  insertValid(db, 'media_staging', { file_path: nextPath, state: 'staged' });
  const replacement = {
    postId,
    userId: 1,
    expectedVersion: 1,
    filePath: nextPath,
    file,
    updatedAt: VALID_AT,
  };
  insertValid(db, 'user_sanctions', {
    user_id: 1,
    moderator_id: 2,
    sanction_type: 'ban',
    reason: 'Spam',
  });
  expect(() =>
    persistence.createOriginal({ ...input, filePath: nextPath }),
  ).toThrow('Session requise.');
  expect(() => persistence.replaceMedia(replacement)).toThrow(
    'Session requise.',
  );
  db.exec('DELETE FROM user_sanctions');
  db.prepare('UPDATE users SET deleted_at = ? WHERE id = 1').run(VALID_AT);
  expect(() =>
    persistence.createOriginal({ ...input, filePath: nextPath }),
  ).toThrow('Session requise.');
  expect(() => persistence.replaceMedia(replacement)).toThrow(
    'Session requise.',
  );
});
