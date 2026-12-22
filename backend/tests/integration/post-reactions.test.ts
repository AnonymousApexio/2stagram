import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
let owner: ReturnType<typeof request.agent>;
let reader: typeof owner;
const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const path = '/api/v1/posts/1/reaction';
const like = { reactionType: 'like' },
  dislike = { reactionType: 'dislike' };
const empty = { likeCount: 0, dislikeCount: 0, myReaction: null };
const liked = { ...empty, likeCount: 1, myReaction: 'like' };
const disliked = { ...empty, dislikeCount: 1, myReaction: 'dislike' };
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
beforeEach(async () => {
  db = createTestDatabase();
  app = createApp({ database: db, allowedOrigin: origin });
  owner = await member('owner');
  reader = await member('reader');
  insertValid(db, 'posts');
  insertValid(db, 'media');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  db.close();
});
function vote(value = like, agent = reader) {
  return agent.put(path).set(headers).send(value);
}
function stored(id = 1) {
  return db.prepare('select * from post_reactions where post_id=?').all(id);
}
it('should_reject_when_post_reaction_request_is_invalid', async () => {
  for (const method of ['get', 'put', 'delete'] as const) {
    await request(app)[method](path).set(headers).expect(401);
    await reader[method](path + '?userId=1')
      .set(headers)
      .expect(400);
    await reader[method]('/api/v1/posts/0/reaction').set(headers).expect(400);
    if (method === 'get') continue;
    await reader[method](path).set('Origin', origin).expect(403);
    await reader[method](path)
      .set(headers)
      .set('Origin', 'https://other.example')
      .expect(403);
  }
  for (const body of [{}, { reactionType: 'x' }, { ...like, userId: 1 }])
    await reader.put(path).set(headers).send(body).expect(400);
  await reader.delete(path).set(headers).send(like).expect(400);
  await reader
    .delete(path)
    .set(headers)
    .type('text')
    .send('invalid')
    .expect(400);
  expect(stored()).toEqual([]);
});
it('should_scope_when_two_members_vote', async () => {
  const third = await member('third');
  await reader.get(path).expect(200, empty);
  await vote(like, owner).expect(200, liked);
  const totals = { likeCount: 1, dislikeCount: 1 };
  await vote(dislike).expect(200, { ...totals, myReaction: 'dislike' });
  await owner.get(path).expect(200, { ...totals, myReaction: 'like' });
  await third.get(path).expect(200, { ...totals, myReaction: null });
  insertValid(db, 'blocks', { blocker_id: 3, blocked_id: 2 });
  await third.get(path).expect(200, { ...totals, myReaction: null });
  expect(db.prepare('select id from notifications').all()).toEqual([]);
});
it('should_preserve_first_vote_time_when_replacing', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const time = Date.now();
  vi.setSystemTime(time);
  const first = {
    post_id: 1,
    user_id: 2,
    created_at: new Date(time).toISOString(),
  };
  await vote().expect(200, liked);
  vi.setSystemTime(time + 60000);
  await vote().expect(200, liked);
  await reader.get(path).expect(200, liked);
  expect(stored()).toEqual([{ ...first, reaction_type: 'like' }]);
  vi.setSystemTime(time + 120000);
  await vote(dislike).expect(200, disliked);
  expect(stored()).toEqual([{ ...first, reaction_type: 'dislike' }]);
});
it('should_keep_one_vote_when_writes_compete', async () => {
  insertValid(db, 'posts', { id: 2 });
  insertValid(db, 'post_reactions', { post_id: 2, user_id: 2 });
  const before = stored(2);
  await Promise.all([vote().expect(200), vote(dislike).expect(200)]);
  expect(stored()).toHaveLength(1);
  const result = await reader.get(path).expect(200);
  expect(result.body.likeCount + result.body.dislikeCount).toBe(1);
  expect(stored()[0]).toMatchObject({ reaction_type: result.body.myReaction });
  expect(stored(2)).toEqual(before);
});
it('should_preserve_other_votes_when_removing_twice', async () => {
  await vote(like, owner).expect(200);
  await vote().expect(200);
  for (let i = 0; i < 2; i++)
    await reader
      .delete(path)
      .set(headers)
      .expect(200, { ...empty, likeCount: 1 });
  await owner.get(path).expect(200, liked);
  expect(stored()).toHaveLength(1);
});
it('should_hide_when_post_access_changes', async () => {
  await vote().expect(200);
  const before = stored();
  const absent = (await reader.get('/api/v1/posts/999/reaction').expect(404))
    .body;
  expect(absent.code).toBe('POST_NOT_FOUND');
  async function denied(target = path) {
    await reader.get(target).expect(404, absent);
    await reader.put(target).set(headers).send(dislike).expect(404, absent);
    await reader.delete(target).set(headers).expect(404, absent);
    expect(stored()).toEqual(before);
  }
  insertValid(db, 'posts', { id: 2, source_post_id: 1, root_post_id: 1 });
  await denied('/api/v1/posts/2/reaction');
  db.exec("update users set post_visibility='friends' where id=1");
  insertValid(db, 'friendships', { status: 'accepted' });
  await reader.get(path).expect(200);
  db.exec('delete from friendships');
  await denied();
  db.exec("update users set post_visibility='public' where id=1");
  for (const blocker of [1, 2]) {
    insertValid(db, 'blocks', { blocker_id: blocker, blocked_id: 3 - blocker });
    await denied();
    db.exec('delete from blocks');
  }
  insertValid(db, 'user_sanctions', { sanction_type: 'ban' });
  await denied();
  db.prepare('update user_sanctions set lifted_at=?,lifted_by_id=2').run(
    VALID_AT,
  );
  await reader.get(path).expect(200, liked);
  db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
    VALID_AT,
  );
  await denied();
});
it('should_rollback_when_vote_write_fails', async () => {
  await vote().expect(200);
  const before = stored();
  const prepare = db.prepare.bind(db);
  let changed = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (changed && /select.*post_reactions/i.test(query))
      throw new Error('test read after write');
    if (/insert into .*post_reactions/i.test(query)) changed = true;
    return prepare(query);
  });
  await vote(dislike).expect(500);
  spy.mockRestore();
  expect(changed).toBe(true);
  expect(stored()).toEqual(before);
  await reader.get(path).expect(200, liked);
  await vote(dislike).expect(200, disliked);
});
