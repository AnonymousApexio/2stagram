import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import request from 'supertest';
import {
  postDetailSchema,
  postPageSchema,
  postSchema,
  reshareResultSchema,
} from '@2stagram/shared';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const posts = '/api/v1/posts';
const endpoint = (id: number) => posts + '/' + id + '/reshares';
let db: ReturnType<typeof createTestDatabase>,
  app: ReturnType<typeof createApp>,
  dir: string;
let a: ReturnType<typeof request.agent>, b: typeof a, c: typeof a;
const credentials = new Map<string, string>();
async function member(username: string) {
  const client = request.agent(app),
    password = randomUUID();
  credentials.set(username, password);
  await client
    .post('/api/v1/auth/register')
    .set(headers)
    .send({ username, email: username + '@example.test', password })
    .expect(201);
  await client
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: username, password })
    .expect(200);
  return client;
}
beforeEach(async () => {
  db = createTestDatabase();
  mkdirSync('test-results', { recursive: true });
  dir = mkdtempSync(join(process.cwd(), 'test-results', 'rs-'));
  app = createApp({ database: db, allowedOrigin: origin, mediaDirectory: dir });
  a = await member('alice');
  b = await member('bruno');
  c = await member('carla');
  insertValid(db, 'posts', { caption: 'texte racine' });
  insertValid(db, 'media', { file_format: 'webp' });
});
afterEach(() => {
  vi.restoreAllMocks();
  credentials.clear();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
function send(client: typeof a, id = 1, key = 'first') {
  return client
    .post(endpoint(id))
    .set(headers)
    .set('Idempotency-Key', key)
    .send({});
}
function frames() {
  return db
    .prepare('select id from posts where root_post_id=1 and deleted_at is null')
    .all();
}
it('should_deny_write_when_session_or_csrf_fails', async () => {
  await request(app).post(endpoint(1)).set(headers).send({}).expect(401);
  await send(b).unset('X-CSRF-Protection').expect(403);
  await send(b).set('Origin', 'https://other.example').expect(403);
  await send(b).unset('Idempotency-Key').expect(400);
  await send(b, 0).expect(400);
  await send(b).query({ actor: 1 }).expect(400);
  await b
    .post(endpoint(1))
    .set(headers)
    .set('Idempotency-Key', 'bad')
    .send({ caption: 'x', userId: 1 })
    .expect(400);
  await b
    .post(endpoint(1))
    .set(headers)
    .set('Idempotency-Key', 'bad')
    .attach('file', Buffer.from('x'), 'x.png')
    .expect(400);
  await send(a).expect(403);
  expect(frames()).toEqual([]);
});
it('should_link_root_when_resharing_a_reshare', async () => {
  await send(b).expect(201, { postId: 2 });
  const result = await send(c, 2).expect(201);
  expect(reshareResultSchema.parse(result.body)).toEqual({ postId: 3 });
  await send(c, 2).expect(200, { postId: 3 });
  expect(frames()).toHaveLength(2);
  expect(db.prepare('select post_id from media').all()).toEqual([
    { post_id: 1 },
  ]);
  expect(db.prepare('select id from notifications').all()).toEqual([]);
  await send(a, 3).expect(403);
  await send(b, 3, 'self').expect(403);
  const original = (await a.get(posts + '/1').expect(200)).body.post;
  expect(postSchema.parse(original)).toEqual(original);
  const detail = (await a.get(posts + '/3').expect(200)).body;
  expect(postDetailSchema.parse(detail)).toEqual(detail);
  expect(detail.post).toMatchObject({
    media: null,
    caption: null,
    sourcePostId: 2,
    rootPostId: 1,
    source: { id: 2, author: { id: 2 }, caption: null },
    root: original,
  });
  expect(postSchema.safeParse(detail.post).success).toBe(false);
  await a.get(posts + '/3/media').expect(404);
  db.prepare('update posts set published_at=?').run(VALID_AT);
  let cursor: string | null = null;
  for (const id of [3, 2, 1]) {
    const res = await a
      .get(posts)
      .query({ limit: 1, ...(cursor ? { cursor } : {}) })
      .expect(200);
    const page = postPageSchema.parse(res.body);
    expect(page.items.map((row) => row.id)).toEqual([id]);
    cursor = page.nextCursor;
  }
  expect(cursor).toBeNull();
});
it('should_refuse_reshare_when_any_link_is_private', async () => {
  await send(b).expect(201);
  db.exec("update users set post_visibility='friends' where id=1");
  await send(c, 2).expect(404);
  insertValid(db, 'friendships', { status: 'accepted', high_user_id: 3 });
  await send(c, 2).expect(422);
  db.exec(
    "update users set post_visibility='public' where id=1;update users set post_visibility='friends' where id=2",
  );
  await send(c, 2).expect(404);
  insertValid(db, 'friendships', {
    status: 'accepted',
    low_user_id: 2,
    high_user_id: 3,
    requester_id: 2,
  });
  await send(c, 2).expect(422);
  expect(frames()).toHaveLength(1);
});
it('should_create_once_when_requests_race', async () => {
  const results = await Promise.all([send(b), send(b)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(results[0]?.body).toEqual(results[1]?.body);
  await send(b, 1, 'different').expect(409);
  insertValid(db, 'posts', { id: 3 });
  insertValid(db, 'media', {
    post_id: 3,
    sanitized_path: 'other',
    display_path: 'other',
  });
  await send(b, 3).expect(409);
  const image = await sharp({
    create: { width: 2, height: 2, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
  const publish = (key: string) =>
    b
      .post(posts)
      .set(headers)
      .set('Idempotency-Key', key)
      .attach('file', image, 'photo.png');
  await publish('first').expect(409);
  await publish('original').expect(201);
  await send(b, 3, 'original').expect(409);
  expect(frames()).toHaveLength(1);
  app = createApp({ database: db, allowedOrigin: origin, mediaDirectory: dir });
  const again = request.agent(app);
  await again
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'bruno', password: credentials.get('bruno') })
    .expect(200);
  await send(again).expect(200, { postId: 2 });
  expect(
    db
      .prepare('select post_id from idempotency_reservations where key=?')
      .pluck()
      .get('first'),
  ).toBe(2);
});
it('should_rollback_when_reservation_fails', async () => {
  const prepare = db.prepare.bind(db);
  let inserted = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/insert into .*posts/i.test(query)) inserted = true;
    if (inserted && /update .*idempotency_reservations/i.test(query))
      throw new Error('injected');
    return prepare(query);
  });
  await send(b).expect(500);
  spy.mockRestore();
  expect(inserted).toBe(true);
  expect(frames()).toEqual([]);
  expect(db.prepare('select * from idempotency_reservations').all()).toEqual(
    [],
  );
  await send(b).expect(201);
});
it('should_hide_content_when_link_becomes_unavailable', async () => {
  await send(b).expect(201);
  await send(c, 2).expect(201);
  const before = await c.get(posts + '/2').expect(200);
  expect(before.body.post.root.caption).toBe('texte racine');
  async function masked() {
    const res = await c
      .get(posts + '/2')
      .set('If-None-Match', before.headers.etag ?? '"1"')
      .expect(200);
    expect(res.body.post).toMatchObject({
      id: 2,
      source: null,
      root: null,
      media: null,
    });
    const feed = await c.get(posts).expect(200);
    expect(feed.body.items.map((row: { id: number }) => row.id)).toEqual([
      3, 2,
    ]);
    expect(JSON.stringify(feed.body)).not.toContain('texte racine');
    expect(JSON.stringify(feed.body)).not.toContain('/media');
    await send(c, 2).expect(404);
  }
  insertValid(db, 'blocks', { blocker_id: 1, blocked_id: 3 });
  await masked();
  db.exec(
    "delete from blocks;update users set post_visibility='friends' where id=1",
  );
  await masked();
  db.exec(
    "update users set post_visibility='public';update users set post_visibility='friends' where id=2",
  );
  await c.get(posts + '/2').expect(404);
  expect((await c.get(posts + '/3').expect(200)).body.post.source).toBeNull();
  expect(
    (await c.get(posts).expect(200)).body.items.map(
      (row: { id: number }) => row.id,
    ),
  ).toEqual([3, 1]);
  db.exec("update users set post_visibility='public'");
  db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
    VALID_AT,
  );
  await masked();
});

it('should_reject_stale_replay_when_a_frame_is_deleted', async () => {
  await send(b).expect(201, { postId: 2 });
  db.prepare('update posts set deleted_at=?,deleted_by_id=2 where id=2').run(
    VALID_AT,
  );
  await send(b).expect(404);
  expect(frames()).toHaveLength(0);
  await send(b, 1, 'fresh').expect(201, { postId: 3 });
  await send(b).expect(404);
  expect(frames()).toEqual([{ id: 3 }]);
});
it('should_fail_closed_when_the_chain_is_inconsistent', async () => {
  await send(b).expect(201);
  insertValid(db, 'posts', {
    id: 3,
    source_post_id: 2,
    root_post_id: 1,
    user_id: 2,
  });
  db.exec('update posts set source_post_id=3 where id=2');
  await send(c, 3).expect(404);
  db.exec('update posts set source_post_id=1,root_post_id=3 where id=2');
  await send(c, 3).expect(404);
  db.exec('update posts set root_post_id=1 where id=2;delete from media');
  const hidden = await c.get(posts + '/2').expect(200);
  expect(hidden.body.post).toMatchObject({ root: null, source: null });
  await send(c, 3).expect(404);
});
it('should_recheck_intermediate_links_when_resharing_deep_chains', async () => {
  await send(b).expect(201);
  await send(c, 2).expect(201);
  insertValid(db, 'users', {
    id: 4,
    username: 'david',
    email: 'david@example.test',
  });
  insertValid(db, 'posts', {
    id: 4,
    source_post_id: 3,
    root_post_id: 1,
    user_id: 4,
  });
  await send(b, 4, 'indirect').expect(403);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  await send(a, 4).expect(404);
  await a.get(posts + '/2').expect(404);
  const frame = (await a.get(posts + '/3').expect(200)).body.post;
  expect(frame.source).toBeNull();
  expect(frame.root.id).toBe(1);
  const mine = await a.get(posts + '?userId=2').expect(200);
  expect(mine.body).toEqual({ items: [], nextCursor: null });
});

it('should_refuse_when_pending_reservation_is_lost', async () => {
  const prepare = db.prepare.bind(db);
  let lost = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (
      /select .*from .*idempotency_reservations/i.test(query) &&
      /post_id.*is null/i.test(query)
    ) {
      lost = true;
      db.exec('delete from idempotency_reservations');
    }
    return prepare(query);
  });
  await send(b).expect(409);
  spy.mockRestore();
  expect(lost).toBe(true);
  expect(frames()).toHaveLength(0);
  await send(b).expect(201, { postId: 2 });
});
it('should_restore_only_visible_content_when_a_ban_is_lifted', async () => {
  await send(b).expect(201);
  insertValid(db, 'user_sanctions', { sanction_type: 'ban' });
  const profile = await request(app).get('/api/v1/users/bruno').expect(200);
  expect(profile.body.posts).toEqual([
    expect.objectContaining({ id: 2, source: null, root: null }),
  ]);
  await send(b).expect(404);
  db.prepare('update user_sanctions set lifted_at=?,lifted_by_id=2').run(
    VALID_AT,
  );
  await send(b).expect(200, { postId: 2 });
  expect((await c.get(posts + '/2').expect(200)).body.post.root.id).toBe(1);
  insertValid(db, 'blocks', { blocker_id: 3, blocked_id: 2 });
  await c.get(posts + '/2').expect(404);
  await c.get('/api/v1/users/bruno').expect(404);
  await send(c, 2).expect(404);
});

it('should_delete_only_the_owned_frame_when_a_member_withdraws_a_reshare', async () => {
  const frame = (await send(b).expect(201)).body.postId;
  const path = posts + '/' + frame;
  const remove = (client: typeof a, version = '1') =>
    client
      .delete(path)
      .set(headers)
      .set('If-Match', '"' + version + '"');
  await remove(a).expect(403);
  await remove(b, '2').expect(412);
  await b.delete(path).set(headers).expect(428);
  await remove(b).expect(204);
  await remove(b).expect(404);
  await send(b).expect(404);
  expect(frames()).toHaveLength(0);
  await a.get(posts + '/1').expect(200);
  expect(db.prepare('select count(*) from media').pluck().get()).toBe(1);
  expect(db.prepare('select count(*) from media_staging').pluck().get()).toBe(
    0,
  );
  await send(b, 1, 'again').expect(201);
});

it('should_project_author_avatars_on_posts_reshares_and_sources', async () => {
  db.exec("update users set avatar_path='a.webp' where id=1");
  db.exec("update users set avatar_path='b.webp' where id=2");
  db.exec("update users set avatar_path='c.webp' where id=3");
  const f1 = (await send(b).expect(201)).body.postId;
  const f2 = (await send(c, f1).expect(201)).body.postId;
  const detail = (await a.get(posts + '/' + f2).expect(200)).body.post;
  expect(detail.author.avatarUrl).toBe('/api/v1/users/carla/avatar');
  expect(detail.source.author.avatarUrl).toBe('/api/v1/users/bruno/avatar');
  expect(detail.root.author.avatarUrl).toBe('/api/v1/users/alice/avatar');
});
