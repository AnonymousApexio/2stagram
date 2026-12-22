import request from 'supertest';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createPublicationRepository } from '../../src/repositories/publication-repository.ts';
import { fixture, OWNER, NOW } from '../support/publication-fixture.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';
let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
let f: ReturnType<typeof fixture>;
const root = '/api/v1';
const friends = '/friends',
  requests = friends + '/requests',
  blocks = '/blocks';
const headers = { Origin: 'https://app.example', 'X-CSRF-Protection': '1' };
function setup(friendRequestLimitPerMinute?: number) {
  const { repository, acceptedFriendIds } = createPublicationRepository(
    db,
    f.dependencies.now,
  );
  return createApp({
    database: db,
    friendRequestLimitPerMinute,
    publications: {
      dependencies: {
        ...f.dependencies,
        repository,
        acceptedFriendIds: async (id) => acceptedFriendIds(id),
      },
      resolveIdentity: async (req) => {
        const id = req.get('x-test');
        if (id === '0') throw new Error('test');
        return id ? { ...OWNER, id } : null;
      },
      verifyCsrf: async (req) => req.get('X-CSRF-Protection') === '1',
      allowedOrigins: [headers.Origin],
    },
  });
}
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  f = fixture();
  f.setNow(NOW);
  app = setup();
});
afterEach(() => db.close());
function add(id: number) {
  insertValid(db, 'users', {
    id,
    username: 'test' + String(id).padStart(2, '0'),
    email: 'test' + id + '@example.com',
  });
}
function call(
  path: string,
  actor = 1,
  method: 'get' | 'post' | 'delete' = 'get',
) {
  const client = request(app);
  return client[method](root + path)
    .set(headers)
    .set('x-test', String(actor));
}
function send(recipientId = 2, actor = 1) {
  return call(requests, actor, 'post').send({ recipientId });
}
function rows() {
  return db.prepare('select * from friendships').all();
}
function notices() {
  return db
    .prepare(
      'select recipient_id,actor_id,notification_type from notifications order by id',
    )
    .all();
}
it('should_guard_when_request_is_invalid', async () => {
  await request(app)
    .get(root + friends)
    .expect(401);
  await call(friends, 0).expect(503);
  await request(app)
    .post(root + requests)
    .set('x-test', '1')
    .send({ recipientId: 2 })
    .expect(403);
  await send().unset('X-CSRF-Protection').expect(403);
  for (const id of [1, 0, -1]) await send(id).expect(400);
  await call(blocks + '/1', 1, 'post').expect(400);

  await call(friends + '/2', 1, 'delete').expect(404);
  await send(999).expect(404);
  insertValid(db, 'user_sanctions', { user_id: 1, sanction_type: 'ban' });
  await send().expect(401);
  db.prepare('update user_sanctions set lifted_at=?,lifted_by_id=2').run(
    VALID_AT,
  );
  await call(blocks + '/1', 1, 'delete').expect(400);
  await call(requests, 1, 'post')
    .send({ recipientId: 2, actor: 1 })
    .expect(400);
  for (const url of [
    requests + '?type=all',
    friends + '?limit=0',
    blocks + '?limit=51',
    requests + '?cursor=x',
    friends + '?cursor=x',
  ])
    await call(url).expect(400);
  for (let id = 3; id <= 13; id++) add(id);
  for (let id = 2; id <= 11; id++) await send(id).expect(201);
  expect((await send(12).expect(429)).body.code).toBe('RATE_LIMITED');
  expect(rows()).toHaveLength(10);
  expect(notices()).toHaveLength(10);
  await send(12, 2).expect(201);
  f.setNow(new Date(NOW.getTime() + 60000));
  await send(12).expect(201);
  app = setup(1);
  await send(13).expect(429);
});
it('should_deduplicate_when_requests_race', async () => {
  add(3);
  for (const id of [2, 3]) {
    const results = await Promise.all([
      send(id),
      id === 2 ? send() : send(1, id),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe(
      'RELATION_ALREADY_EXISTS',
    );
    const recipient = Number(
      results.find((r) => r.status === 201)?.body.recipientId,
    );
    const sender = recipient === 1 ? id : 1;
    expect(rows()).toHaveLength(1);
    expect(notices()).toEqual([
      {
        recipient_id: recipient,
        actor_id: sender,
        notification_type: 'friend_request',
      },
    ]);
    await call(requests + '/' + recipient + '/accept', sender, 'post').expect(
      404,
    );
    await call(requests + '/' + sender, recipient, 'delete').expect(404);
    await call(requests + '/' + sender + '/accept', recipient, 'post').expect(
      200,
      { friendId: sender, status: 'accepted' },
    );
    await call(requests + '/' + sender + '/accept', recipient, 'post').expect(
      404,
    );
    await send(id).expect(409);
    expect(rows()).toEqual([
      expect.objectContaining({
        low_user_id: 1,
        high_user_id: id,
        status: 'accepted',
        requester_id: sender,
      }),
    ]);
    expect(notices()).toHaveLength(2);
    expect(notices()[1]).toEqual({
      recipient_id: sender,
      actor_id: recipient,
      notification_type: 'friend_accepted',
    });
    db.exec('delete from friendships; delete from notifications');
  }
});
function post(id: number) {
  const path = id + '.webp';
  insertValid(db, 'posts', { id, user_id: id });
  insertValid(db, 'media', {
    post_id: id,
    display_path: path,
    sanitized_path: path,
    file_format: 'webp',
    size_bytes: 3,
  });
  f.files.set(path, Buffer.from('abc'));
}
async function checkPost(id: number, viewer: number, visible: boolean) {
  const feed = await call('/posts?userId=' + id, viewer).expect(200);
  expect(feed.body.items).toHaveLength(visible ? 1 : 0);
  for (const suffix of ['', '/media'])
    await call('/posts/' + id + suffix, viewer).expect(visible ? 200 : 404);
}
it('should_remove_when_relation_ends', async () => {
  await send().expect(201, {
    recipientId: 2,
    status: 'pending',
    requestedAt: NOW.toISOString(),
  });
  await call(requests + '/1/decline', 2, 'post').expect(204);
  expect(rows()).toEqual([]);
  await send().expect(201);
  await call(requests + '/2', 1, 'delete').expect(204);
  expect(rows()).toEqual([]);
  insertValid(db, 'friendships', { status: 'accepted' });
  db.exec("update users set post_visibility='friends'");
  post(1);
  await checkPost(1, 2, true);
  expect((await call('/users/kleiton', 2)).body.friendsCount).toBe(1);
  await call(friends + '/1', 2, 'delete').expect(204);
  await checkPost(1, 2, false);
  expect((await call('/users/kleiton', 2)).body.friendsCount).toBe(0);
});
it('should_filter_when_paging_relations', async () => {
  for (let id = 3; id <= 55; id++) {
    add(id);
    insertValid(db, 'friendships', { high_user_id: id, requester_id: id });
  }
  insertValid(db, 'friendships');
  insertValid(db, 'user_sanctions', { user_id: 54, sanction_type: 'ban' });
  db.prepare('update users set deleted_at=? where id=55').run(VALID_AT);
  const page = await call(requests + '?limit=50').expect(200);
  expect(page.body.items.map((row: { userId: number }) => row.userId)).toEqual(
    Array.from({ length: 50 }, (_, i) => 53 - i),
  );
  await call(requests)
    .query({ cursor: page.body.nextCursor })
    .expect(200, {
      items: [
        {
          userId: 3,
          username: 'test03',
          avatarUrl: null,
          requestedAt: VALID_AT,
        },
      ],
      nextCursor: null,
    });
  expect((await call(requests + '?type=outgoing')).body.items).toEqual([
    expect.objectContaining({ userId: 2 }),
  ]);
  await call(friends).expect(200, { items: [], nextCursor: null });
  await call(friends + '/2', 1, 'delete').expect(404);
  await call(requests + '/2/decline', 1, 'post').expect(404);
  await call(requests + '/2/accept', 3, 'post').expect(404);
  db.exec("update friendships set status='accepted' where high_user_id>2");
  const list = await call(friends + '?limit=50').expect(200);
  expect(list.body.items).toHaveLength(50);
  await call(friends)
    .query({ cursor: list.body.nextCursor })
    .expect(200, {
      items: [{ id: 53, username: 'test53', avatarUrl: null }],
      nextCursor: null,
    });
  db.prepare('update user_sanctions set lifted_at=?,lifted_by_id=2').run(
    VALID_AT,
  );
  expect(
    (await call(friends).query({ cursor: list.body.nextCursor })).body.items,
  ).toHaveLength(2);
  await call(blocks + '/3', 1, 'post').expect(204);
  await call(blocks + '/4', 1, 'post').expect(204);
  const blocked = await call(blocks + '?limit=1').expect(200);
  expect(blocked.body.items).toEqual([
    { id: 3, username: 'test03', avatarUrl: null },
  ]);
  await call(blocks)
    .query({ cursor: blocked.body.nextCursor })
    .expect(200, {
      items: [{ id: 4, username: 'test04', avatarUrl: null }],
      nextCursor: null,
    });
});
it('should_hide_when_blocked', async () => {
  post(1);
  post(2);
  for (const status of ['pending', 'accepted']) {
    insertValid(db, 'friendships', { status });
    await checkPost(1, 2, true);
    await checkPost(2, 1, true);
    await call(blocks + '/2', 1, 'post').expect(204);
    expect(rows()).toEqual([]);
    for (const id of [1, 2]) {
      await checkPost(id, 3 - id, false);
      await call(
        '/users/' + (id === 1 ? 'kleiton' : 'moderator'),
        3 - id,
      ).expect(404);
      expect((await send(id, 3 - id).expect(404)).body.code).toBe(
        'USER_NOT_FOUND',
      );
    }
    expect(notices()).toEqual([]);
    await call(blocks, 2).expect(200, { items: [], nextCursor: null });
    await call(blocks + '/1', 2, 'delete').expect(404);
    await call(blocks).expect(200, {
      items: [{ id: 2, username: 'moderator', avatarUrl: null }],
      nextCursor: null,
    });
    await call(blocks + '/2', 1, 'delete').expect(204);
    expect(rows()).toEqual([]);
    await checkPost(1, 2, true);
  }
});
it('should_rollback_when_block_write_fails', async () => {
  insertValid(db, 'friendships', { status: 'accepted' });
  db.exec(
    "CREATE TEMP TRIGGER fail_block BEFORE INSERT ON blocks BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await call(blocks + '/2', 1, 'post').expect(500);
  expect(rows()).toEqual([expect.objectContaining({ status: 'accepted' })]);
  expect(db.prepare('select * from blocks').all()).toEqual([]);
  db.exec(
    "delete from friendships; CREATE TEMP TRIGGER fail_notice BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await send().expect(500);
  expect(rows()).toEqual([]);
  insertValid(db, 'friendships');
  await call(requests + '/1/accept', 2, 'post').expect(500);
  expect(rows()).toEqual([expect.objectContaining({ status: 'pending' })]);
  expect(notices()).toEqual([]);
});
it('should_project_friend_avatar_and_set_retry_after_on_rate_limit', async () => {
  db.exec("update users set avatar_path='avatar-2.webp' where id=2");
  insertValid(db, 'friendships', { status: 'accepted' });
  await call(friends).expect(200, {
    items: [
      {
        id: 2,
        username: 'moderator',
        avatarUrl: '/api/v1/users/moderator/avatar',
      },
    ],
    nextCursor: null,
  });
  for (let i = 1; i <= 10; i++) {
    insertValid(db, 'notifications', {
      id: 100 + i,
      recipient_id: 2,
      actor_id: 1,
      notification_type: 'friend_request',
      post_id: null,
      created_at: NOW.toISOString(),
    });
  }
  add(3);
  const limited = await send(3).expect(429);
  expect(limited.headers['retry-after']).toBe('60');
});
