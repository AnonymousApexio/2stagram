import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import request from 'supertest';
import { postPageSchema } from '@2stagram/shared';
import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';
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

const saved = '/api/v1/users/me/saved-posts',
  mine = '/api/v1/users/me/reposts',
  save = posts + '/1/saved';
const share = (key: string, caption?: string) =>
  b
    .post(endpoint(1))
    .set(headers)
    .set('Idempotency-Key', key)
    .send({ caption });
it('should_scope_saved_posts_and_preserve_the_first_timestamp_when_repeated', async () => {
  await request(app).get(saved).expect(401);
  await b.put(save).expect(403);
  await b.put(save).set(headers).expect(204);
  const read = () => db.prepare('select * from saved_posts').all();
  const first = read();
  expect(first).toHaveLength(1);
  await b.put(save).set(headers).expect(204);
  expect(read()).toEqual(first);
  expect((await b.get(posts + '/1')).body.post.saved).toBe(true);
  expect((await b.get(posts)).body.items[0].saved).toBe(true);
  expect((await a.get(posts + '/1')).body.post.saved).toBeFalsy();
  await a.get(saved).expect(200, { items: [], nextCursor: null });
  await b.get(saved + '?userId=1').expect(400);
  await b.get(saved + '?limit=51').expect(400);
  await b.get(mine + '?cursor=bogus').expect(400);
  await b.delete(save).set(headers).expect(204);
  await b.delete(save).set(headers).expect(204);
  expect(read()).toEqual([]);
});
it('should_paginate_visible_saves_and_hide_sources_after_block', async () => {
  await share('r', 'cadre').expect(201);
  for (const id of [1, 2])
    await c
      .put(posts + '/' + id + '/saved')
      .set(headers)
      .expect(204);
  db.exec("update saved_posts set saved_at='2026-12-20T14:00:00.000Z'");
  const first = postPageSchema.parse(
    (await c.get(saved + '?limit=1').expect(200)).body,
  );
  expect(first.items.map((p) => p.id)).toEqual([2]);
  expect(first.nextCursor).toBeTruthy();
  const next = await c
    .get(saved)
    .query({ cursor: first.nextCursor })
    .expect(200);
  expect(next.body.items.map((p: { id: number }) => p.id)).toEqual([1]);
  insertValid(db, 'blocks', { blocker_id: 1, blocked_id: 3 });
  const denied = await c.get(saved).expect(200);
  expect(denied.body.items).toMatchObject([
    { caption: 'cadre', root: null, source: null },
  ]);
  expect(denied.text).not.toContain('texte racine');
  await c.put(save).set(headers).expect(404);
  await c.delete(save).set(headers).expect(404);
  await c
    .get(saved)
    .query({ cursor: first.nextCursor })
    .expect(200, { items: [], nextCursor: null });
  db.exec(
    "delete from blocks;update users set post_visibility='friends' where id=1",
  );
  await c.put(save).set(headers).expect(404);
  expect((await c.get(saved)).text).not.toContain('texte racine');
});
it('should_replay_normalized_captions_and_only_allow_the_owner_to_edit', async () => {
  await share('same', '  bonjour ').expect(201, { postId: 2 });
  await share('same', 'bonjour').expect(200, { postId: 2 });
  await share('same', 'autre').expect(409);
  await share('bad', 'x'.repeat(2201)).expect(400);
  await a.get(mine).expect(200, { items: [], nextCursor: null });
  const patch = (client: typeof a, version: number, caption: string | null) =>
    client
      .patch(posts + '/2')
      .set(headers)
      .set('If-Match', '"' + version + '"')
      .send({ caption });
  await patch(a, 1, 'tiers').expect(403);
  await patch(b, 1, 'modifié').expect(200);
  await patch(b, 1, null).expect(412);
  await share('same', 'bonjour').expect(200);
  expect((await b.get(mine)).body.items[0].caption).toBe('modifié');
  await patch(b, 2, null).expect(200);
  await c
    .put(posts + '/2/saved')
    .set(headers)
    .expect(204);
  await b
    .delete(posts + '/2')
    .set(headers)
    .set('If-Match', '"3"')
    .expect(204);
  await c.get(saved).expect(200, { items: [], nextCursor: null });
  await b.get(mine).expect(200, { items: [], nextCursor: null });
  await share('same', 'bonjour').expect(404);
});
it('should_page_only_own_frames_and_redact_a_lost_root', async () => {
  await share('first').expect(201);
  insertValid(db, 'posts', { id: 3, user_id: 3 });
  insertValid(db, 'media', {
    id: 3,
    post_id: 3,
    file_format: 'webp',
    display_path: 'another.webp',
    sanitized_path: 'another.webp',
  });
  await b
    .post(endpoint(3))
    .set(headers)
    .set('Idempotency-Key', 'second')
    .send({})
    .expect(201);
  db.exec("update posts set published_at='2026-12-20T14:00:00.000Z'");
  const first = await b.get(mine + '?limit=1').expect(200);
  expect(first.body.items).toMatchObject([{ id: 4 }]);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  const second = await b
    .get(mine)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(second.body.items).toMatchObject([
    { id: 2, source: null, root: null },
  ]);
  expect(second.body.nextCursor).toBeNull();
  await share('first').expect(404);
});

it('should_not_mutate_foreign_saves_or_accept_an_actor_in_the_request', async () => {
  await request(app).get(mine).expect(401);
  await b.put(save).set(headers).send({ userId: 1 }).expect(400);
  await b
    .put(save + '?actor=1')
    .set(headers)
    .expect(400);
  await b.put(save).set(headers).expect(204);
  await c.delete(save).set(headers).expect(204);
  await b.delete(save).set(headers).unset('X-CSRF-Protection').expect(403);
  expect((await b.get(saved)).body.items).toHaveLength(1);
  await b.get(mine + '?userId=1').expect(400);
  await b.get(saved + '?limit=0').expect(400);
  await b
    .put(posts + '/99/saved')
    .set(headers)
    .expect(404);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  await b.get(saved).expect(200, { items: [], nextCursor: null });
});
it('should_preserve_an_owned_frame_without_leaking_a_deleted_source', async () => {
  await share('frame', 'reste').expect(201);
  await b.put(save).set(headers).expect(204);
  await a
    .delete(posts + '/1')
    .set(headers)
    .set('If-Match', '"1"')
    .expect(204);
  await b.get(saved).expect(200, { items: [], nextCursor: null });
  const result = await b.get(mine).expect(200);
  expect(result.body.items).toMatchObject([
    { caption: 'reste', source: null, root: null },
  ]);
  expect(result.text).not.toContain('texte racine');
  await share('frame', 'reste').expect(404);
});

it('should_not_reuse_the_same_detail_validator_after_a_private_save', async () => {
  const first = await b.get(posts + '/1').expect(200);
  await b.put(save).set(headers).expect(204);
  const result = await b
    .get(posts + '/1')
    .set('If-None-Match', String(first.headers.etag))
    .expect(200);
  expect(result.body.post.saved).toBe(true);
  const other = await a
    .get(posts + '/1')
    .set('If-None-Match', String(result.headers.etag))
    .expect(200);
  expect(other.body.post.saved).toBeFalsy();
});
it('should_replay_an_empty_caption_when_retried_without_a_caption', async () => {
  await share('blank', '  ').expect(201, { postId: 2 });
  await share('blank').expect(200, { postId: 2 });
  expect((await b.get(mine)).body.items[0].caption).toBeNull();
});
