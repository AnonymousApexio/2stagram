import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { it, beforeEach, afterEach, expect } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const inbox = '/api/v1/notifications',
  count = inbox + '/unread-count';
const mark = (id: number) => inbox + '/' + id + '/read';
let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
let owner: ReturnType<typeof request.agent>;
let other: typeof owner;
async function session(username: string) {
  const client = request.agent(app),
    password = randomUUID();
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
  app = createApp({ database: db, allowedOrigin: origin });
  owner = await session('owner');
  other = await session('other');
});
afterEach(() => db.close());
function add(
  id: number,
  overrides: Record<string, string | number | null> = {},
) {
  insertValid(db, 'notifications', {
    id,
    post_id: null,
    notification_type: 'friend_request',
    ...overrides,
  });
}
it('should_guard_when_session_or_mutation_is_invalid', async () => {
  add(1);
  for (const path of [inbox, count]) await request(app).get(path).expect(401);
  await request(app).patch(mark(1)).set(headers).expect(401);
  await owner.patch(mark(1)).set('Origin', origin).expect(403);
  await owner
    .patch(mark(1))
    .set(headers)
    .set('Origin', 'https://other.example')
    .expect(403);
  for (const query of [
    'limit=0',
    'limit=51',
    'cursor=bad',
    'recipientId=2',
    'limit=1&limit=2',
  ])
    await owner.get(inbox + '?' + query).expect(400);
  await owner.get(count + '?limit=1').expect(400);
  await owner
    .patch(mark(1))
    .set(headers)
    .type('text')
    .send('non vide')
    .expect(400);
  await owner.patch(mark(0)).set(headers).expect(400);
  await owner
    .patch(mark(1) + '?all=1')
    .set(headers)
    .expect(400);
  await owner.patch(mark(1)).set(headers).send({ isRead: true }).expect(400);
  await owner.get(count).expect(200, { unreadCount: 1 });
  insertValid(db, 'user_sanctions', { user_id: 1, sanction_type: 'ban' });
  for (const path of [inbox, count]) await owner.get(path).expect(401);
  await owner.patch(mark(1)).set(headers).expect(401);
});
it('should_page_when_dates_tie_and_other_recipients_interleave', async () => {
  await owner.get(inbox).expect(200, { items: [], nextCursor: null });
  for (let i = 1; i <= 51; i++) add(i);
  add(52, { recipient_id: 2, actor_id: 1 });
  add(53, { created_at: '2025-01-01T00:00:00.000Z', is_read: 1 });
  expect((await owner.get(inbox).expect(200)).body.items).toHaveLength(20);
  const first = await owner.get(inbox + '?limit=50').expect(200);
  expect(first.headers['cache-control']).toContain('no-store');
  expect(first.body.items.map((row: { id: number }) => row.id)).toEqual(
    Array.from({ length: 50 }, (_, i) => 51 - i),
  );
  expect(first.body.nextCursor).toEqual(expect.any(String));
  add(54);
  const last = await owner
    .get(inbox)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(last.body.items.map((row: { id: number }) => row.id)).toEqual([1, 53]);
  expect(last.body.nextCursor).toBeNull();
  await owner.get(count).expect(200, { unreadCount: 52 });
});
it('should_mark_only_one_when_clicks_race', async () => {
  add(1);
  add(2);
  await other.get(inbox).expect(200, { items: [], nextCursor: null });
  const missing = await owner.patch(mark(99)).set(headers).expect(404);
  await other.patch(mark(1)).set(headers).expect(404, missing.body);
  await Promise.all([
    owner.patch(mark(1)).set(headers).expect(204),
    owner.patch(mark(1)).set(headers).send({}).expect(204),
  ]);
  await owner.patch(mark(1)).set(headers).expect(204);
  await owner.get(count).expect(200, { unreadCount: 1 });
  const page = await owner.get(inbox).expect(200);
  expect(page.body.items.map((row: { isRead: boolean }) => row.isRead)).toEqual(
    [false, true],
  );
});
it('should_apply_the_same_scope_when_blocked_in_either_direction', async () => {
  add(1, { actor_id: null, notification_type: 'message' });
  add(2);
  const missing = await owner.patch(mark(999)).set(headers).expect(404);
  for (const [actor, target] of [
    [1, 2],
    [2, 1],
  ] as const) {
    insertValid(db, 'blocks', { blocker_id: actor, blocked_id: target });
    await owner.get(inbox + '?limit=1').expect(200, {
      items: [
        {
          id: 1,
          actor: null,
          type: 'message',
          postId: null,
          createdAt: VALID_AT,
          isRead: false,
        },
      ],
      nextCursor: null,
    });
    await owner.get(count).expect(200, { unreadCount: 1 });
    await owner.patch(mark(2)).set(headers).expect(404, missing.body);
    db.exec('delete from blocks');
    await owner.get(count).expect(200, { unreadCount: 2 });
  }
});
it('should_project_only_authorized_links_when_visibility_changes', async () => {
  insertValid(db, 'posts', { user_id: 2 });
  insertValid(db, 'media');
  insertValid(db, 'comments');
  add(1, { notification_type: 'like', post_id: 1 });
  add(2, { notification_type: 'reply', comment_id: 1 });
  add(3, { notification_type: 'moderation' });
  const actor = { id: 2, username: 'other' };
  const page = (postId: number | null) => ({
    items: [
      { id: 3, type: 'moderation', actor: null, postId: null },
      { id: 2, type: 'reply', actor, postId },
      { id: 1, type: 'like', actor, postId },
    ].map((row) => ({ ...row, createdAt: VALID_AT, isRead: false })),
    nextCursor: null,
  });
  await owner.get(inbox).expect(200, page(1));
  await other
    .patch('/api/v1/users/me/publication-settings')
    .set(headers)
    .send({ postVisibility: 'friends' })
    .expect(200);
  await owner.get(inbox).expect(200, page(null));
  insertValid(db, 'friendships', { status: 'accepted' });
  await owner.get(inbox).expect(200, page(1));
  db.prepare('update posts set deleted_at=?,deleted_by_id=2').run(VALID_AT);
  await owner.get(inbox).expect(200, page(null));
  await owner.get(count).expect(200, { unreadCount: 3 });
});

it('should_redact_when_the_actor_is_a_moderator_or_the_target_is_hidden', async () => {
  await session('writer');
  insertValid(db, 'posts', { user_id: 3 });
  insertValid(db, 'media');
  insertValid(db, 'comments', { user_id: 3 });
  db.exec("update users set role='moderator' where id=2");
  add(1, { notification_type: 'like', comment_id: 1 });
  add(2, { notification_type: 'moderation', actor_id: null });
  insertValid(db, 'blocks', { blocked_id: 3 });
  const page = await owner.get(inbox).expect(200);
  expect(page.body.items).toEqual(
    ['moderation', 'like'].map((type, index) => ({
      id: 2 - index,
      actor: null,
      type,
      postId: null,
      createdAt: VALID_AT,
      isRead: false,
    })),
  );
  await owner.get(count).expect(200, { unreadCount: 2 });
});

it('should_hide_the_link_when_a_reply_root_is_blocked', async () => {
  await session('rootauthor');
  insertValid(db, 'posts');
  insertValid(db, 'media');
  insertValid(db, 'comments', { user_id: 3 });
  insertValid(db, 'comments', { id: 2, parent_comment_id: 1 });
  add(1, { notification_type: 'reply', comment_id: 2 });
  expect((await owner.get(inbox).expect(200)).body.items[0].postId).toBe(1);
  insertValid(db, 'blocks', { blocker_id: 3, blocked_id: 1 });
  expect((await owner.get(inbox).expect(200)).body.items[0].postId).toBeNull();
  await owner.get(count).expect(200, { unreadCount: 1 });
});
