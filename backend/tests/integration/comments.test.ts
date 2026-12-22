import { beforeEach, afterEach, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const thread = '/api/v1/posts/1/comments';
const item = '/api/v1/comments/1';
const vote = item + '/reaction';
let db: ReturnType<typeof createTestDatabase>;
let client: ReturnType<typeof request.agent>;
let app: ReturnType<typeof createApp>;
const comment = (id = 1, userId = 2) =>
  insertValid(db, 'comments', { id, user_id: userId, body: 'texte' });
function create(key: string, content = 'hello', parentId?: number) {
  return client
    .post(thread)
    .set(headers)
    .set('Idempotency-Key', key)
    .send({ content, parentId });
}
beforeEach(async () => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'posts');
  insertValid(db, 'media');
  app = createApp({ database: db, allowedOrigin: origin });
  client = request.agent(app);
  const password = 'test-only-password-456';
  await client
    .post('/api/v1/auth/register')
    .set(headers)
    .send({ username: 'alice', email: 'alice@example.test', password })
    .expect(201);
  await client
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'alice', password })
    .expect(200);
});
afterEach(() => db.close());
it('should_leave_no_row_when_durable_reservations_are_unavailable', async () => {
  // Simulate deployment against a database that has not been upgraded.
  db.exec('DROP TABLE IF EXISTS comment_idempotency_reservations');
  const plain = request.agent(
    createApp({ database: db, allowedOrigin: origin }),
  );
  await plain
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'alice', password: 'test-only-password-456' })
    .expect(200);
  await plain
    .post(thread)
    .set(headers)
    .set('Idempotency-Key', 'missing')
    .send({ content: 'test' })
    .expect(503);
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(0);
});
it('should_reject_invalid_payloads_before_writing', async () => {
  await client.post(thread).set(headers).send({ content: 'test' }).expect(400);
  await create('blank', '  ').expect(400);
  await create('long', 'a'.repeat(2201)).expect(400);
  comment(1, 3);
  await client.patch(item).set(headers).send({ content: null }).expect(400);
  await client
    .put(vote)
    .set(headers)
    .send({ reactionType: 'invalid' })
    .expect(400);
  await client.get('/api/v1/posts/0/comments').expect(400);
});
it('should_hide_a_reply_when_its_root_is_blocked', async () => {
  comment();
  await create('reply', 'ok', 1).expect(201);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 3 });
  await client.get(thread).expect(200, { items: [], nextCursor: null });
  await client
    .patch('/api/v1/comments/2')
    .set(headers)
    .send({ content: 'edit' })
    .expect(404);
});
it('should_keep_global_totals_when_a_voter_is_blocked', async () => {
  comment(1, 3);
  insertValid(db, 'comment_reactions', { user_id: 2 });
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 3 });
  await client
    .put(vote)
    .set(headers)
    .send({ reactionType: 'dislike' })
    .expect(200, { likeCount: 1, dislikeCount: 1, myReaction: 'dislike' });
  const result = await client.get(thread).expect(200);
  expect(result.body.items[0]).toMatchObject({
    likeCount: 1,
    dislikeCount: 1,
    myReaction: 'dislike',
  });
});
it('should_paginate_roots_when_dates_match', async () => {
  await client.get(thread).expect(200, { items: [], nextCursor: null });
  for (let i = 1; i <= 51; i++) comment(i);
  const first = await client.get(thread).query({ limit: 50 }).expect(200);
  expect(first.body.items).toHaveLength(50);
  const last = await client
    .get(thread)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(
    last.body.items.map((row: { commentId: number }) => row.commentId),
  ).toEqual([51]);
  expect(last.body.nextCursor).toBeNull();
  for (const query of [
    { limit: 51 },
    { cursor: 'wrong' },
    { cursor: VALID_AT + '|abc' },
  ])
    await client.get(thread).query(query).expect(400);
});
it('should_reject_mutations_when_session_origin_or_csrf_is_invalid', async () => {
  comment(1, 3);
  await request(app).get(thread).expect(401);
  for (const [method, path] of [
    ['post', thread],
    ['patch', item],
    ['delete', item],
    ['put', vote],
    ['delete', vote],
  ] as const) {
    await request(app)[method](path).set(headers).expect(401);
    await client[method](path).set({ Origin: origin }).expect(403);
    await client[method](path)
      .set({ ...headers, Origin: 'https://other.example' })
      .expect(403);
  }
  expect(db.prepare('select body from comments').pluck().all()).toEqual([
    'texte',
  ]);
});
it('should_hide_thread_when_post_is_inaccessible', async () => {
  comment();
  db.exec("update users set post_visibility='friends' where id=1");
  await client.get(thread).expect(404);
  insertValid(db, 'friendships', {
    low_user_id: 1,
    high_user_id: 3,
    status: 'accepted',
  });
  await client.get(thread).expect(200);
  db.exec('delete from friendships');
  await client
    .put(vote)
    .set(headers)
    .send({ reactionType: 'like' })
    .expect(404);
  db.prepare('update posts set deleted_at=?,deleted_by_id=2').run(VALID_AT);
  await client.get(thread).expect(404);
});
it('should_hide_comments_when_block_or_ban_applies', async () => {
  comment();
  for (const [a, b] of [
    [2, 3],
    [3, 2],
  ] as const) {
    insertValid(db, 'blocks', { blocker_id: a, blocked_id: b });
    await client.get(thread).expect(200, { items: [], nextCursor: null });
    await create('reply', 'ok', 1).expect(404);
    await client
      .put(vote)
      .set(headers)
      .send({ reactionType: 'like' })
      .expect(404);
    db.exec('delete from blocks');
  }
  insertValid(db, 'user_sanctions', {
    user_id: 2,
    moderator_id: 1,
    sanction_type: 'ban',
  });
  await client.get(thread).expect(200, { items: [], nextCursor: null });
  db.exec('delete from user_sanctions');
  expect((await client.get(thread)).body.items).toHaveLength(1);
});
it('should_reject_parent_when_post_differs', async () => {
  insertValid(db, 'posts', { id: 2 });
  insertValid(db, 'media', {
    post_id: 2,
    sanitized_path: 'two',
    display_path: 'two',
  });
  insertValid(db, 'comments', { post_id: 2 });
  await create('cross', 'ok', 1).expect(422);
  await create('absent', 'ok', 900).expect(404);
});
it('should_create_once_when_requests_are_replayed', async () => {
  const results = await Promise.all([create('repeat'), create('repeat')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(results[0]?.body.commentId).toBe(results[1]?.body.commentId);
  await create('repeat', 'different').expect(409);
  await create('another').expect(201);
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(2);
  await client.patch(item).set(headers).send({ content: 'edited' }).expect(200);
  expect((await create('repeat').expect(200)).body.content).toBe('edited');
  await client.delete(item).set(headers).expect(204);
  await create('repeat').expect(404);
});
it('should_rollback_when_reservation_fails', async () => {
  db.exec(`CREATE TEMP TRIGGER fail_reservation
    AFTER INSERT ON comment_idempotency_reservations
    BEGIN SELECT RAISE(ABORT,'storage failure'); END`);
  await create('retry').expect(500);
  expect(db.prepare('select count(*) from comments').pluck().get()).toBe(0);
  expect(
    db
      .prepare('select count(*) from comment_idempotency_reservations')
      .pluck()
      .get(),
  ).toBe(0);
  db.exec('DROP TRIGGER fail_reservation');
  await create('retry').expect(201);
});
it('should_preserve_replies_when_author_or_moderator_deletes', async () => {
  comment();
  db.exec('update posts set user_id=3');
  await client.delete(item).set(headers).expect(403);
  await client.patch(item).set(headers).send({ content: 'bad' }).expect(403);
  await create('reply', 'a', 1).expect(201);
  expect((await create('nested', 'b', 2).expect(201)).body.parentId).toBe(1);
  insertValid(db, 'comment_reactions');
  insertValid(db, 'reports', {
    post_id: null,
    comment_id: 1,
    target_type: 'comment',
    target_snapshot: 'texte',
    reporter_id: 1,
  });
  db.exec("update users set role='moderator' where id=3");
  await client.delete(item).set(headers).expect(204);
  const page = await client.get(thread).expect(200);
  expect(page.body.items[0]).toMatchObject({
    deleted: true,
    content: null,
    likeCount: 0,
  });
  expect(page.body.items[0].replies).toHaveLength(2);
  expect(
    db.prepare('select comment_id,target_snapshot from reports').get(),
  ).toEqual({ comment_id: null, target_snapshot: 'texte' });
  expect(
    db.prepare('select count(*) from comment_reactions').pluck().get(),
  ).toBe(0);
});
it('should_keep_one_reaction_when_votes_compete', async () => {
  comment();
  comment(2);
  await Promise.all(
    ['like', 'dislike'].map((reactionType) =>
      client.put(vote).set(headers).send({ reactionType }).expect(200),
    ),
  );
  expect(
    db.prepare('select comment_id from comment_reactions').pluck().all(),
  ).toEqual([1]);
  await client
    .put(vote)
    .set(headers)
    .send({ reactionType: 'dislike' })
    .expect(200, { likeCount: 0, dislikeCount: 1, myReaction: 'dislike' });
  for (let i = 0; i < 2; i++)
    await client
      .delete(vote)
      .set(headers)
      .expect(200, { likeCount: 0, dislikeCount: 0, myReaction: null });
});
it('should_project_comment_author_avatar_when_present', async () => {
  db.exec("update users set avatar_path='av.webp' where id=1");
  comment(1, 1);
  const page = await client.get(thread).expect(200);
  expect(page.body.items[0].author.avatarUrl).toBe(
    '/api/v1/users/kleiton/avatar',
  );
});
