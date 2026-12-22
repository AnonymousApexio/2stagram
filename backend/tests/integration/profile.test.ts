import request from 'supertest';
import { afterEach, beforeEach, it, expect } from 'vitest';
import { postSchema } from '@2stagram/shared';
import { createApp } from '../../src/app.ts';
import { createPublicationRepository } from '../../src/repositories/publication-repository.ts';
import { fixture, OWNER, VIEWER } from '../support/publication-fixture.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
const me = '/api/v1/profile/me';
const users = '/api/v1/users';
const settings = users + '/me/publication-settings';
const origin = 'https://app.example';
const headers = { Origin: origin, 'X-CSRF-Protection': '1', 'x-test': '1' };
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  const { dependencies } = fixture();
  const { repository, acceptedFriendIds } = createPublicationRepository(
    db,
    dependencies.now,
  );
  app = createApp({
    database: db,
    publications: {
      dependencies: {
        ...dependencies,
        repository,
        acceptedFriendIds: async (id) => acceptedFriendIds(id),
      },
      resolveIdentity: async (req) => {
        if (req.get('x-test') === '-1') throw new Error('test session failure');
        return req.get('x-test') === '1'
          ? OWNER
          : req.get('x-test') === '2'
            ? VIEWER
            : null;
      },
      verifyCsrf: async (req) => req.get('X-CSRF-Protection') === '1',
      allowedOrigins: [origin],
    },
  });
});
afterEach(() => db.close());
function add(id: number, username: string) {
  insertValid(db, 'users', {
    id,
    username,
    email: 'member' + id + '@example.com',
  });
}
function read(path: string, id = 1) {
  return request(app).get(path).set('x-test', String(id));
}
function patch(body: object, path = me) {
  return request(app).patch(path).set(headers).send(body);
}
it('should_guard_when_editing_profile', async () => {
  await request(app).get(me).expect(401);
  await read(users + '/kleiton', -1).expect(503);
  await request(app)
    .get(users + '?q=a')
    .expect(401);
  await request(app).patch(me).send({ bio: 'x' }).expect(401);
  await request(app)
    .patch(me)
    .set(headers)
    .set('Origin', 'https://evil.example')
    .send({ bio: 'x' })
    .expect(403);
  await request(app)
    .patch(me)
    .set({ 'x-test': '1', Origin: origin })
    .send({ bio: 'x' })
    .expect(403);
  await patch({ id: 2, bio: 'x' }).expect(400);
  await patch({ bio: 'x'.repeat(501) }).expect(400);
  await read(me + '?id=2').expect(400);
  expect(db.prepare('SELECT bio FROM users').pluck().all()).toEqual([
    null,
    null,
  ]);
});
function prepareProfile() {
  add(3, 'banned');
  add(4, 'pending');
  add(5, 'removed');
  db.prepare('UPDATE users SET deleted_at=? WHERE id=5').run(VALID_AT);
  insertValid(db, 'friendships', { status: 'accepted', requester_id: 2 });
  insertValid(db, 'friendships', { status: 'accepted', high_user_id: 3 });
  insertValid(db, 'friendships', { high_user_id: 4 });
  insertValid(db, 'user_sanctions', { user_id: 3, sanction_type: 'ban' });
  for (const id of [1, 2, 3]) {
    insertValid(db, 'posts', { id, user_id: id === 3 ? 2 : 1 });
    insertValid(db, 'media', {
      post_id: id,
      display_path: id + '.webp',
      sanitized_path: id + '.webp',
      file_format: 'webp',
    });
  }
}
it('should_project_when_reading_profiles', async () => {
  prepareProfile();
  const path = users + '/KLeiTon';
  const first = await request(app)
    .get(path + '?limit=1')
    .expect(200);
  expect(first.body).toEqual({
    id: 1,
    username: 'kleiton',
    avatarUrl: null,
    bio: null,
    createdAt: VALID_AT,
    friendsCount: 1,
    posts: [expect.objectContaining({ id: 2 })],
    nextCursor: expect.any(String),
  });
  expect(postSchema.parse(first.body.posts[0])).toEqual(first.body.posts[0]);
  const last = await request(app)
    .get(path)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(last.body.posts).toEqual([expect.objectContaining({ id: 1 })]);
  expect(last.body.nextCursor).toBeNull();
  await patch({ postVisibility: 'friends' }).expect(200);
  expect((await request(app).get(path).expect(200)).body.posts).toEqual([]);
  expect((await read(path, 2).expect(200)).body.posts).toHaveLength(2);
  expect((await read(path).expect(200)).body.posts).toHaveLength(2);
  db.exec('DELETE FROM friendships WHERE high_user_id=2');
  expect((await read(path + '?limit=1', 2).expect(200)).body).toMatchObject({
    posts: [],
    nextCursor: null,
  });
  const missing = {
    code: 'USER_NOT_FOUND',
    message: 'Compte inexistant',
    details: null,
  };
  for (const name of ['unknown', 'banned', 'removed', 'deleted_user_5'])
    await read(users + '/' + name, 2).expect(404, missing);
  for (const blocker of [1, 2]) {
    insertValid(db, 'blocks', { blocker_id: blocker, blocked_id: 3 - blocker });
    await read(path, 2).expect(404, missing);
    await read(users + '/moderator').expect(404, missing);
    db.exec('DELETE FROM blocks');
  }
});
it('should_filter_when_searching_members', async () => {
  for (let id = 3; id <= 53; id++)
    add(id, (id % 2 ? 'Key_' : 'key_') + String(id).padStart(2, '0'));
  for (let id = 54; id <= 57; id++) add(id, 'key_00' + id);
  add(58, 'keyOther');
  insertValid(db, 'blocks', { blocked_id: 54 });
  insertValid(db, 'blocks', { blocker_id: 55, blocked_id: 1 });
  insertValid(db, 'user_sanctions', { user_id: 56, sanction_type: 'ban' });
  db.prepare('UPDATE users SET deleted_at=? WHERE id=57').run(VALID_AT);
  const first = await read(users).query({ q: 'kEy_', limit: 50 }).expect(200);
  expect(first.body.items).toEqual(
    Array.from({ length: 50 }, (_, i) => ({
      id: i + 3,
      username: (i % 2 ? 'key_' : 'Key_') + String(i + 3).padStart(2, '0'),
      avatarUrl: null,
    })),
  );
  expect(first.body.nextCursor).toEqual(expect.any(String));
  await read(users)
    .query({ q: 'key_', cursor: first.body.nextCursor })
    .expect(200, {
      items: [{ id: 53, username: 'Key_53', avatarUrl: null }],
      nextCursor: null,
    });
  for (const q of ['%', 'kleiton'])
    await read(users).query({ q }).expect(200, { items: [], nextCursor: null });
  for (const q of [
    '',
    'q=',
    'q=' + 'a'.repeat(31),
    'q=k&limit=0',
    'q=k&limit=51',
    'q=k&cursor=x',
    'q=k&id=1',
  ])
    await read(users + '?' + q).expect(400);
});
it('should_update_when_replaying_patch', async () => {
  const initial = (await read(me).expect(200)).body;
  expect(initial).toEqual({
    id: 1,
    username: 'kleiton',
    email: 'kleiton@example.com',
    phone: null,
    role: 'user',
    avatarUrl: null,
    bio: null,
    createdAt: VALID_AT,
    postVisibility: 'public',
    groupInvitePolicy: 'friends',
  });
  const other = (await read(me, 2).expect(200)).body;
  const update = {
    bio: 'été',
    groupInvitePolicy: 'public',
    postVisibility: 'friends',
  };
  for (let i = 0; i < 2; i++)
    await patch(update).expect(200, { ...initial, ...update });
  await read(settings).expect(200, { postVisibility: 'friends' });
  await patch({ bio: '  bonjour  ' }).expect(200, {
    ...initial,
    ...update,
    bio: 'bonjour',
  });
  await patch({ postVisibility: 'public' }, settings).expect(200);
  const saved = { ...initial, bio: 'bonjour', groupInvitePolicy: 'public' };
  await read(me).expect(200, saved);
  db.exec(
    "CREATE TEMP TRIGGER fail_profile BEFORE UPDATE OF bio ON users BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await patch({ postVisibility: 'friends', bio: null }).expect(500);
  await read(me).expect(200, saved);
  await read(me, 2).expect(200, other);
  insertValid(db, 'user_sanctions', { user_id: 1, sanction_type: 'ban' });
  await read(me).expect(404);
  await patch({ postVisibility: 'friends' }).expect(404);
  expect(
    db.prepare('SELECT post_visibility FROM users WHERE id=1').pluck().get(),
  ).toBe('public');
});
