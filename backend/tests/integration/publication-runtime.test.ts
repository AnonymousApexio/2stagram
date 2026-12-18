import { MAX_MEDIA_BYTES } from '@2stagram/shared';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

const origin = 'http://localhost:5173';
const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
const password = 'LocalTestPassword42!';
let database: ReturnType<typeof createTestDatabase>;
let directory: string;
let app: ReturnType<typeof createApp>;
let png: Buffer;

beforeEach(async () => {
  database = createTestDatabase();
  directory = await mkdtemp(join(tmpdir(), '2stagram-pub-runtime-'));
  app = createApp({
    database,
    mediaDirectory: directory,
    allowedOrigin: origin,
    cookieSecure: false,
  });
  png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
});
afterEach(async () => {
  database.close();
  if (directory && dirname(directory) === resolve(tmpdir()))
    await rm(directory, { recursive: true, force: true });
});

async function member(username: string) {
  const agent = request.agent(app);
  const response = await agent
    .post('/api/v1/auth/register')
    .set(csrf)
    .send({ username, email: `${username}@example.com`, password });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const login = await agent
    .post('/api/v1/auth/login')
    .set(csrf)
    .send({ identifier: username, password });
  expect(login.status, JSON.stringify(login.body)).toBe(200);
  return agent;
}

it('should_require_real_session_and_csrf_when_publication_is_requested', async () => {
  const anonymous = await request(app)
    .get('/api/v1/posts')
    .set('x-test-user', 'alice');
  expect(anonymous.status).toBe(401);
  const owner = await member('alice');
  const missingCsrf = await owner
    .post('/api/v1/posts')
    .set('Origin', origin)
    .attach('file', png, 'photo.png');
  expect(missingCsrf.status).toBe(403);
  expect(missingCsrf.body.code).toBe('CSRF_REJECTED');
  expect(await readdir(directory)).toEqual([]);
});

it('should_replay_same_post_when_authenticated_creation_is_repeated', async () => {
  const owner = await member('alice');
  const send = () =>
    owner
      .post('/api/v1/posts')
      .set(csrf)
      .set('Idempotency-Key', 'test-1')
      .attach('file', png, 'photo.png');
  const first = await send();
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  expect(first.body).toMatchObject({
    userId: 1,
    caption: null,
    author: { id: 1, username: 'alice', avatarUrl: null },
  });
  expect(first.body).not.toHaveProperty('visibility');
  const repeated = await send();
  expect(repeated.status).toBe(200);
  expect(repeated.body).toEqual(first.body);
  expect(
    database.prepare('SELECT post_id FROM idempotency_reservations').all(),
  ).toEqual([{ post_id: first.body.id }]);
  expect(database.prepare('SELECT id FROM media').all()).toHaveLength(1);
  expect(await readdir(directory)).toHaveLength(1);
});

it('should_commit_only_one_post_when_the_same_key_arrives_in_parallel', async () => {
  const owner = await member('alice');
  const send = () =>
    owner
      .post('/api/v1/posts')
      .set(csrf)
      .set('Idempotency-Key', 'parallel')
      .attach('file', png, 'photo.png');
  const results = await Promise.all([send(), send()]);
  expect(results.filter((result) => result.status === 201)).toHaveLength(1);
  expect(
    results.every((result) => [200, 201, 409].includes(result.status)),
  ).toBe(true);
  expect((await send()).status).toBe(200);
  expect(database.prepare('SELECT id FROM posts').all()).toHaveLength(1);
  expect(await readdir(directory)).toHaveLength(1);
});

it('should_replace_and_clean_the_previous_file_when_owner_changes_media', async () => {
  const owner = await member('alice');
  const created = await owner
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'replace')
    .attach('file', png, 'photo.png');
  expect(created.status).toBe(201);
  const [before] = await readdir(directory);
  const changed = await owner
    .put(`/api/v1/posts/${created.body.id}/media`)
    .set(csrf)
    .set('If-Match', '"1"')
    .attach('file', png, 'replacement.png');
  expect(changed.status).toBe(200);
  expect(changed.headers.etag).toBe('"2"');
  const files = await readdir(directory);
  expect(files).toHaveLength(1);
  expect(files).not.toContain(before);
  const feed = await owner.get('/api/v1/posts').query({ userId: 1, limit: 1 });
  expect(feed.body.items).toEqual([changed.body]);
});

it('should_resume_expired_staging_and_orphan_cleanup_when_server_starts', async () => {
  const aged = '11111111-1111-4111-8111-111111111111.webp';
  const orphan = '22222222-2222-4222-8222-222222222222.webp';
  const fresh = '33333333-3333-4333-8333-333333333333.webp';
  for (const [file, state, createdAt] of [
    [aged, 'staged', VALID_AT],
    [orphan, 'orphaned', VALID_AT],
    [fresh, 'staged', new Date().toISOString()],
  ] as const) {
    insertValid(database, 'media_staging', {
      file_path: file,
      state,
      created_at: createdAt,
    });
    await writeFile(join(directory, file), 'test fixture');
  }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    createApp({
      database,
      mediaDirectory: directory,
      allowedOrigin: origin,
      startPublicationCleanup: true,
    });
    await vi.waitFor(async () => {
      expect(await readdir(directory)).toEqual([fresh]);
      expect(
        database.prepare('SELECT file_path FROM media_staging').all(),
      ).toEqual([{ file_path: fresh }]);
    });
  } finally {
    vi.useRealTimers();
  }
});

it('should_roll_back_reservation_post_and_media_when_the_final_write_fails', async () => {
  const owner = await member('alice');
  database.exec(
    "CREATE TRIGGER reject_test_media BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT, 'fixture failure'); END",
  );
  const response = await owner
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'failed')
    .attach('file', png, 'photo.png');
  expect(response.status).toBe(500);
  expect(database.prepare('SELECT id FROM posts').all()).toEqual([]);
  expect(database.prepare('SELECT id FROM media').all()).toEqual([]);
  expect(
    database.prepare('SELECT key FROM idempotency_reservations').all(),
  ).toEqual([]);
  expect(database.prepare('SELECT id FROM media_staging').all()).toEqual([]);
  expect(await readdir(directory)).toEqual([]);
});

it('should_allow_accepted_friend_but_hide_post_after_a_block', async () => {
  const owner = await member('alice');
  const viewer = await member('bobby');
  const created = await owner
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'friend')
    .attach('file', png, 'photo.png');
  expect(created.status).toBe(201);
  const path = `/api/v1/posts/${created.body.id}`;
  expect(
    (
      await owner
        .patch('/api/v1/users/me/publication-settings')
        .set(csrf)
        .send({ postVisibility: 'friends' })
    ).status,
  ).toBe(200);
  database
    .prepare(
      "INSERT INTO friendships (low_user_id, high_user_id, requester_id, status, requested_at) VALUES (1, 2, 1, 'accepted', ?)",
    )
    .run(new Date().toISOString());
  expect((await viewer.get(path)).status).toBe(200);
  expect((await viewer.get('/api/v1/posts')).body.items).toHaveLength(1);
  database
    .prepare(
      'INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (2, 1, ?)',
    )
    .run(new Date().toISOString());
  expect((await viewer.get(path)).status).toBe(404);
  expect((await viewer.get(path + '/media')).status).toBe(404);
  expect((await viewer.get('/api/v1/posts')).body.items).toEqual([]);
});

it('should_hide_media_and_preserve_version_when_account_turns_friends_only', async () => {
  const owner = await member('alice');
  const viewer = await member('bobby');
  const created = await owner
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'test-2')
    .attach('file', png, 'photo.png');
  expect(created.status).toBe(201);
  const path = `/api/v1/posts/${created.body.id}`;
  expect((await viewer.get(path + '/media')).status).toBe(200);
  const setting = await owner
    .patch('/api/v1/users/me/publication-settings')
    .set(csrf)
    .send({ postVisibility: 'friends' });
  expect(setting.status).toBe(200);
  expect(setting.body).toEqual({ postVisibility: 'friends' });
  expect((await viewer.get(path).set('If-None-Match', '"1"')).status).toBe(404);
  expect((await viewer.get(path + '/media')).status).toBe(404);
  expect((await owner.get(path)).headers.etag).toBe('"1"');
  expect(
    (
      await owner
        .patch(path)
        .set(csrf)
        .set('If-Match', '"1"')
        .send({ caption: 'Été 📷' })
    ).status,
  ).toBe(200);
  expect(
    (
      await owner
        .patch(path)
        .set(csrf)
        .set('If-Match', '"1"')
        .send({ caption: null })
    ).status,
  ).toBe(412);
  expect(
    (await owner.delete(path).set(csrf).set('If-Match', '"2"')).status,
  ).toBe(204);
  expect((await owner.get(path)).status).toBe(404);
  const replay = await owner
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'test-2')
    .attach('file', png, 'photo.png');
  expect(replay.status).toBe(404);
  expect(database.prepare('SELECT id FROM posts').all()).toHaveLength(1);
});

it.each([
  [MAX_MEDIA_BYTES, 201],
  [MAX_MEDIA_BYTES + 1, 413],
] as const)(
  'should_enforce_inclusive_file_limit_when_uploading_%i_bytes',
  async (size, status) => {
    const agent = await member('alice');
    const bytes = Buffer.alloc(size);
    png.copy(bytes);
    const response = await agent
      .post('/api/v1/posts')
      .set(csrf)
      .set('Idempotency-Key', 'size-limit')
      .attach('file', bytes, 'photo.png');
    expect(response.status, JSON.stringify(response.body)).toBe(status);
    expect(await readdir(directory)).toHaveLength(status === 201 ? 1 : 0);
  },
);

it('should_stop_reading_posts_when_a_signed_in_member_is_banned', async () => {
  const agent = await member('alice');
  await member('bobby');
  insertValid(database, 'user_sanctions', {
    user_id: 1,
    moderator_id: 2,
    sanction_type: 'ban',
    reason: 'test',
  });
  await agent.get('/api/v1/posts').expect(401);
  await agent.get('/api/v1/users/me/publication-settings').expect(401);
});

it('should_resume_cleanup_when_staging_was_temporarily_unavailable', async () => {
  const file = '44444444-4444-4444-8444-444444444444.webp';
  insertValid(database, 'media_staging', {
    file_path: file,
    state: 'orphaned',
    created_at: VALID_AT,
  });
  await writeFile(join(directory, file), 'orphan');
  database.exec('ALTER TABLE media_staging RENAME TO staging_offline');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    createApp({
      database,
      mediaDirectory: directory,
      allowedOrigin: origin,
      startPublicationCleanup: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(await readdir(directory)).toEqual([file]);
    database.exec('ALTER TABLE staging_offline RENAME TO media_staging');
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() =>
      expect(
        database.prepare('SELECT file_path FROM media_staging').all(),
      ).toEqual([]),
    );
    expect(await readdir(directory)).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it('should_page_visible_posts_of_the_requested_author_without_duplicates', async () => {
  const owner = await member('alice');
  const other = await member('bobby');
  for (const [key, agent] of [
    ['one', owner],
    ['two', other],
    ['three', owner],
  ] as const) {
    await agent
      .post('/api/v1/posts')
      .set(csrf)
      .set('Idempotency-Key', key)
      .attach('file', png, 'photo.png')
      .expect(201);
  }
  const page = (cursor?: string) =>
    other
      .get('/api/v1/posts')
      .query({ userId: 1, limit: 1, cursor })
      .expect(200);
  const first = await page();
  expect(first.body.items.map((p: { id: number }) => p.id)).toEqual([3]);
  expect(first.body.nextCursor).toBeTruthy();
  const second = await page(first.body.nextCursor);
  expect(second.body.items.map((p: { id: number }) => p.id)).toEqual([1]);
  expect(second.body.nextCursor).toBeNull();
});

it('should_show_friends_only_media_to_the_friend_with_the_lower_id', async () => {
  const reader = await member('alice');
  const author = await member('bobby');
  await author
    .patch('/api/v1/users/me/publication-settings')
    .set(csrf)
    .send({ postVisibility: 'friends' })
    .expect(200);
  const post = await author
    .post('/api/v1/posts')
    .set(csrf)
    .set('Idempotency-Key', 'reverse')
    .attach('file', png, 'friend.png')
    .expect(201);
  const path = '/api/v1/posts/' + post.body.id + '/media';
  await reader.get(path).expect(404);
  database
    .prepare(
      "INSERT INTO friendships (low_user_id, high_user_id, requester_id, status, requested_at) VALUES (1, 2, 1, 'accepted', ?)",
    )
    .run(VALID_AT);
  await reader.get(path).expect(200);
});
