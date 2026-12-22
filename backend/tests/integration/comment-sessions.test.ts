import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { it, expect, afterEach, beforeEach, vi } from 'vitest';
import { commentSchema, commentPageSchema } from '@2stagram/shared';
import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';

const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const thread = '/api/v1/posts/1/comments';
const item = '/api/v1/comments/1';
const vote = item + '/reaction';
const like = { reactionType: 'like' };
let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;

async function member(username: string) {
  const agent = request.agent(app);
  const password = randomUUID();
  await agent
    .post('/api/v1/auth/register')
    .set(headers)
    .send({ username, email: username + '@example.test', password })
    .expect(201);
  await agent
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: username, password })
    .expect(200);
  return agent;
}
beforeEach(() => {
  db = createTestDatabase();
  app = createApp({ database: db, allowedOrigin: origin });
});
afterEach(() => {
  vi.unstubAllEnvs();
  db.close();
});
function seed() {
  insertValid(db, 'posts');
  insertValid(db, 'media');
  insertValid(db, 'comments', { body: 'premier' });
}
it('should_refuse_test_reservations_when_running_in_production', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const save = vi.fn();
  const options = {
    database: db,
    allowedOrigin: origin,
    sessionSecret: randomUUID(),
    cookieSecure: false,
    commentReservations: { find: () => undefined, save },
  };
  app = createApp(options);
  const owner = await member('owner');
  insertValid(db, 'posts');
  insertValid(db, 'media');
  await owner
    .post(thread)
    .set(headers)
    .set('Idempotency-Key', 'prod')
    .send({ content: 'test' })
    .expect(201);
  expect(save).not.toHaveBeenCalled();
  expect(db.prepare('select id from comments').all()).toEqual([{ id: 1 }]);
  expect(
    db.prepare('select comment_id from comment_idempotency_reservations').all(),
  ).toEqual([{ comment_id: 1 }]);
});
it('should_hide_comment_existence_when_post_becomes_private', async () => {
  const owner = await member('owner');
  const author = await member('author');
  seed();
  await author.get(thread).expect(200);
  await owner
    .patch('/api/v1/users/me/publication-settings')
    .set(headers)
    .send({ postVisibility: 'friends' })
    .expect(200);
  await author.get(thread).expect(404);
  const absent = (
    await author
      .put('/api/v1/comments/999/reaction')
      .set(headers)
      .send(like)
      .expect(404)
  ).body;
  await author.put(vote).set(headers).send(like).expect(404, absent);
  await author
    .patch(item)
    .set(headers)
    .send({ content: 'changed' })
    .expect(404, absent);
  await author.delete(item).set(headers).expect(404, absent);
  await author.delete(vote).set(headers).expect(404, absent);
  expect(db.prepare('select body from comments').pluck().get()).toBe('premier');
});
it('should_reject_unknown_fields_when_mutating', async () => {
  await member('owner');
  const author = await member('author');
  seed();
  await author
    .patch(item + '?userId=1')
    .set(headers)
    .send({ content: 'changed' })
    .expect(400);
  await author
    .post(thread + '?parentId=1')
    .set(headers)
    .set('Idempotency-Key', 'query')
    .send({ content: 'x' })
    .expect(400);
  await author
    .put(vote + '?userId=1')
    .set(headers)
    .send(like)
    .expect(400);
  for (const path of [item, vote])
    await author.delete(path).set(headers).send({ userId: 1 }).expect(400);
  expect(db.prepare('select body from comments').pluck().get()).toBe('premier');
});
it('should_enforce_permissions_when_three_sessions_share_a_thread', async () => {
  const owner = await member('owner');
  const author = await member('author');
  const third = await member('third');
  seed();
  const reply = await third
    .post(thread)
    .set(headers)
    .set('Idempotency-Key', 'third-reply')
    .send({ content: 'réponse', parentId: 1 })
    .expect(201);
  expect(reply.body).toMatchObject({
    commentId: 2,
    parentId: 1,
    author: { id: 3 },
  });
  expect(db.prepare('select id from comments').all()).toHaveLength(2);
  await owner.delete(item).set(headers).expect(403);
  await owner.patch(item).set(headers).send({ content: 'x' }).expect(403);
  const edit = await author
    .patch(item)
    .set(headers)
    .send({ content: ' été 🙂 ' })
    .expect(200);
  expect(commentSchema.parse(edit.body)).toMatchObject({
    commentId: 1,
    content: 'été 🙂',
    author: { id: 2 },
  });
  await owner
    .put(vote)
    .set(headers)
    .send(like)
    .expect(200, { likeCount: 1, dislikeCount: 0, myReaction: 'like' });
  await third
    .put(vote)
    .set(headers)
    .send({ reactionType: 'dislike' })
    .expect(200, { likeCount: 1, dislikeCount: 1, myReaction: 'dislike' });
  const page = await author.get(thread).expect(200);
  expect(commentPageSchema.parse(page.body).items[0]).toMatchObject({
    myReaction: null,
    likeCount: 1,
    dislikeCount: 1,
  });
  await third
    .delete(vote)
    .set(headers)
    .expect(200, { likeCount: 1, dislikeCount: 0, myReaction: null });
  await third.post('/api/v1/blocks/2').set(headers).expect(204);
  await third.get(thread).expect(200, { items: [], nextCursor: null });
  await third
    .patch('/api/v1/comments/2')
    .set(headers)
    .send({ content: 'hidden' })
    .expect(404);
  await third.put(vote).set(headers).send(like).expect(404);
  await third.delete('/api/v1/blocks/2').set(headers).expect(204);
  db.prepare("update users set role='moderator' where id=3").run();
  await third.patch(item).set(headers).send({ content: 'x' }).expect(403);
  await third.delete(item).set(headers).expect(204);
  const result = await owner.get(thread).expect(200);
  expect(commentPageSchema.parse(result.body).items[0]).toMatchObject({
    content: null,
    deleted: true,
    likeCount: 0,
    myReaction: null,
    replies: [{ content: 'réponse' }],
  });
  await owner.put(vote).set(headers).send(like).expect(404);
  await third.delete('/api/v1/comments/2').set(headers).expect(204);
  await third.post('/api/v1/auth/logout').set(headers).expect(204);
  await third.get(thread).expect(401);
});
