import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { it, beforeEach, afterEach, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const base = '/api/v1/conversations',
  one = base + '/1',
  members = one + '/members',
  messages = one + '/messages',
  read = one + '/read';
let db: ReturnType<typeof createTestDatabase>,
  app: ReturnType<typeof createApp>;
let a: ReturnType<typeof request.agent>, b: typeof a, c: typeof a;
async function member(username: string) {
  const agent = request.agent(app),
    password = randomUUID();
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
  a = await member('alice');
  b = await member('bruno');
  c = await member('carla');
  db.exec("update users set group_invite_policy='public'");
});
afterEach(() => db.close());
function create(client: typeof a, body: object) {
  return client.post(base).set(headers).send(body);
}
function group(memberIds = [2]) {
  return create(a, { name: 'Équipe', memberIds }).expect(201);
}
function add(client: typeof a, userId: number) {
  return client.post(members).set(headers).send({ userId });
}
function send(client: typeof a, body = 'bonjour') {
  return client.post(messages).set(headers).send({ body });
}
function remove(client: typeof a, id: number | 'me') {
  return client.delete(members + '/' + id).set(headers);
}
async function summary(client: typeof a) {
  return (await client.get(base).expect(200)).body.items[0];
}
it('should_enforce_guards_when_mutating_conversations', async () => {
  for (const [method, path] of [
    ['post', base],
    ['post', members],
    ['delete', members + '/me'],
    ['delete', members + '/2'],
    ['delete', messages + '/1'],
    ['patch', one],
  ] as const) {
    await request(app)[method](path).expect(401);
    await a[method](path).set('Origin', origin).expect(403);
    await a[method](path)
      .set(headers)
      .set('Origin', 'https://other.example')
      .expect(403);
    await a[method](path + '?authorId=3')
      .set(headers)
      .expect(400);
  }
  await create(a, { recipientId: 1 }).expect(400);
  await create(a, { name: 'x', memberIds: [1, 2] }).expect(400);
  await create(a, { recipientId: 99 }).expect(404);
  expect(await summary(a)).toBeUndefined();
});
it('should_resume_the_same_direct_when_both_members_open_at_once', async () => {
  const results = await Promise.all([
    create(a, { recipientId: 2 }),
    create(b, { recipientId: 1 }),
    create(a, { recipientId: 2 }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
  for (const r of results)
    expect(r.body).toEqual({
      id: 1,
      isGroup: false,
      name: null,
      createdAt: expect.any(String),
    });
  await add(a, 3).expect(404);
  await remove(a, 'me').expect(404);
  await a.patch(one).set(headers).send({ name: 'x' }).expect(404);
  const sent = await send(a).expect(201);
  await b
    .delete(messages + '/' + sent.body.id)
    .set(headers)
    .expect(403);
  await a
    .delete(messages + '/' + sent.body.id)
    .set(headers)
    .expect(204);
  expect((await summary(b)).lastMessage).toMatchObject({
    body: null,
    unavailable: true,
    isDeleted: true,
  });
  insertValid(db, 'blocks');
  await create(b, { recipientId: 1 }).expect(404);
  await create(a, { recipientId: 2 }).expect(404);
});
it('should_reject_the_entire_group_when_invitation_is_not_allowed', async () => {
  db.exec("update users set group_invite_policy='friends' where id=3");
  const denied = await create(a, { name: 'x', memberIds: [2, 3] }).expect(403);
  expect(denied.body.code).toBe('USER_CANNOT_BE_ADDED');
  expect(await summary(b)).toBeUndefined();
  insertValid(db, 'friendships', { high_user_id: 3, status: 'accepted' });
  insertValid(db, 'blocks', { blocker_id: 3, blocked_id: 2 });
  await create(a, { name: 'x', memberIds: [2, 3] }).expect(403, denied.body);
  await group();
  await add(a, 3).expect(403, denied.body);
  db.exec('delete from blocks');
  await add(b, 3).expect(403, denied.body);
  const results = await Promise.all([add(a, 3), add(a, 3)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 201)?.body).toEqual({
    conversationId: 1,
    userId: 3,
    addedAt: expect.any(String),
  });
  expect((await summary(c)).members).toHaveLength(3);
});
it('should_transfer_to_oldest_when_creator_leaves_and_close_empty_group', async () => {
  await group([3, 2]);
  await b.patch(one).set(headers).send({ name: 'x' }).expect(403);
  await remove(b, 3).expect(403);
  await send(a).expect(201);
  await remove(a, 'me').expect(204);
  expect((await summary(c)).createdById).toBe(2);
  expect(
    (await b.patch(one).set(headers).send({ name: ' nouveau ' }).expect(200))
      .body,
  ).toEqual({ id: 1, name: 'nouveau', updatedAt: expect.any(String) });
  expect((await summary(c)).name).toBe('nouveau');
  await remove(b, 3).expect(204);
  await remove(b, 'me').expect(204);
  expect(await summary(b)).toBeUndefined();
  await add(b, 1).expect(404);
  expect(db.prepare('select id from messages').all()).toHaveLength(1);
});
it('should_deny_old_cursors_and_writes_when_members_are_removed', async () => {
  await group();
  await send(b).expect(201);
  await send(b).expect(201);
  const first = await b.get(messages + '?limit=1').expect(200);
  const missing = await c.get(messages).expect(404);
  await remove(a, 2).expect(204);
  for (const actor of [b, c]) {
    await actor
      .get(messages)
      .query(actor === b ? { cursor: first.body.nextCursor } : {})
      .expect(404, missing.body);
    await send(actor).expect(404, missing.body);
    await actor.post(read).set(headers).expect(404, missing.body);
    await actor
      .delete(messages + '/1')
      .set(headers)
      .expect(404, missing.body);
    await add(actor, 3).expect(404, missing.body);
    await remove(actor, 'me').expect(404, missing.body);
    await actor
      .patch(one)
      .set(headers)
      .send({ name: 'x' })
      .expect(404, missing.body);
    expect(await summary(actor)).toBeUndefined();
  }
  await send(a, 'hors groupe').expect(201);
  await add(a, 2).expect(201);
  await b.get(messages).expect(200, { items: [], nextCursor: null });
  expect((await summary(b)).lastMessage).toBeNull();
});
it('should_mask_in_both_directions_when_a_pair_blocks_inside_a_group', async () => {
  await group([2, 3]);
  await send(a, 'texte alice').expect(201);
  await send(b, 'texte bruno').expect(201);
  insertValid(db, 'blocks');
  for (const [client, hidden] of [
    [a, 2],
    [b, 1],
  ] as const) {
    const page = (await client.get(messages).expect(200)).body;
    expect(
      page.items.find((m: { messageId: number }) => m.messageId === hidden),
    ).toMatchObject({
      body: null,
      author: null,
      attachment: null,
      isMasked: true,
      unavailable: true,
    });
    const info = await summary(client);
    expect(info.unreadCount).toBe(0);
    expect(
      info.members.find((m: { userId: number }) => m.userId === hidden)
        .username,
    ).toBeNull();
    await client
      .post(read)
      .set(headers)
      .send({ lastMessageId: hidden })
      .expect(404);
  }
  expect((await summary(a)).lastMessage.isMasked).toBe(true);
  expect((await summary(c)).unreadCount).toBe(2);
  expect(
    (await c.get(messages)).body.items.map((m: { body: string }) => m.body),
  ).toEqual(['texte bruno', 'texte alice']);
  await send(a, '🌍'.repeat(5000)).expect(201);
  await send(b, 'x'.repeat(5001)).expect(400);
  await c.post(read).set(headers).send({ lastMessageId: 2 }).expect(204);
  expect((await summary(c)).unreadCount).toBe(1);
  await b
    .delete(messages + '/3')
    .set(headers)
    .expect(404);
  await c
    .delete(messages + '/3')
    .set(headers)
    .expect(403);
  await a
    .delete(messages + '/3')
    .set(headers)
    .expect(204);
  await a
    .delete(messages + '/3')
    .set(headers)
    .expect(404);
  expect((await summary(c)).unreadCount).toBe(0);
  expect((await c.get(messages)).body.items[0]).toMatchObject({
    body: null,
    isDeleted: true,
    attachment: null,
  });
});

it('should_reject_self_kick_and_foreign_messages_when_creator_manages_a_group', async () => {
  await group();
  await remove(a, 1).expect(400);
  await remove(a, 3).expect(404);
  await remove(a, 2).send({ userId: 2 }).expect(400);
  await remove(a, 2).type('text').send('invalid').expect(400);
  await create(a, { recipientId: 2 }).expect(201);
  await send(a, 'réservé au groupe').expect(201);
  await a
    .delete(base + '/2/messages/1')
    .set(headers)
    .expect(404);
  await a
    .post(base + '/2/read')
    .set(headers)
    .send({ lastMessageId: 1 })
    .expect(404);
  const rooms = (await b.get(base).expect(200)).body.items;
  expect(rooms).toHaveLength(2);
  expect(
    rooms.find((room: { isGroup: boolean }) => !room.isGroup).lastMessage,
  ).toBeNull();
  expect((await b.get(messages).expect(200)).body.items[0].body).toBe(
    'réservé au groupe',
  );
});
it('should_recheck_policy_when_a_standard_member_invites', async () => {
  await group();
  await add(b, 3).expect(201);
  expect(
    (await summary(c)).members.map((m: { userId: number }) => m.userId),
  ).toEqual([1, 2, 3]);
  await remove(c, 'me').expect(204);
  await send(c).expect(404);
  insertValid(db, 'blocks', { blocker_id: 1, blocked_id: 3 });
  await add(b, 3).expect(403);
  await add(b, 999).expect(403);
  expect(await summary(c)).toBeUndefined();
});
it('should_rollback_succession_when_a_member_removal_fails', async () => {
  await group([2, 3]);
  const before = await summary(b);
  const prepare = db.prepare.bind(db);
  let updated = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^update .*conversations/i.test(query)) updated = true;
    if (updated && /^delete from .*conversation_members/i.test(query))
      throw new Error('test');
    return prepare(query);
  });
  try {
    await remove(a, 'me').expect(500);
  } finally {
    spy.mockRestore();
  }
  expect(updated).toBe(true);
  expect(await summary(b)).toEqual(before);
  db.prepare('update conversation_members set added_at=? where user_id=3').run(
    '2020-01-01T10:00:00.000Z',
  );
  await remove(a, 'me').expect(204);
  expect((await summary(b)).createdById).toBe(3);
});
it('should_keep_blocked_messages_out_of_previews_when_the_thread_is_paginated', async () => {
  await group([2, 3]);
  await send(b, 'secret-test').expect(201);
  await send(a, 'public-test').expect(201);
  const first = await a.get(messages + '?limit=1').expect(200);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  const page = await a
    .get(messages)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(page.body.items[0]).toMatchObject({
    isMasked: true,
    author: null,
    body: null,
  });
  expect(JSON.stringify(page.body)).not.toContain('secret-test');
  await send(b, 'secret-test').expect(201);
  expect(JSON.stringify(await summary(a))).not.toContain('secret-test');
  expect((await summary(c)).lastMessage.body).toBe('secret-test');
  await a.post(read).set(headers).expect(204);
  expect(
    db
      .prepare('select last_read_at from conversation_members where user_id=1')
      .pluck()
      .get(),
  ).toBe(first.body.items[0].sentAt);
});

it('should_check_invitation_rules_in_batches_when_many_members_join', async () => {
  const ids = Array.from({ length: 51 }, (_, i) => i + 4);
  for (const id of ids)
    insertValid(db, 'users', {
      id,
      username: 'user' + id,
      email: id + '@example.test',
      group_invite_policy: 'public',
    });
  async function queries(invited: number[]) {
    const spy = vi.spyOn(db, 'prepare');
    try {
      await group(invited);
      return spy.mock.calls.filter(([q]) => /^select/i.test(q)).length;
    } finally {
      spy.mockRestore();
    }
  }
  const small = await queries([2]);
  expect(await queries(ids)).toBe(small);
  expect((await summary(a)).members).toHaveLength(52);
  insertValid(db, 'blocks', { blocker_id: 53, blocked_id: 54 });
  await create(a, { name: 'duplicate', memberIds: ids }).expect(403);
});
it('should_keep_private_names_hidden_when_an_actor_is_suspended', async () => {
  await group([2, 3]);
  await send(b, 'ancien').expect(201);
  insertValid(db, 'user_sanctions', {
    user_id: 2,
    moderator_id: 1,
    sanction_type: 'ban',
  });
  const data = await summary(a);
  expect(data.unreadCount).toBe(0);
  expect(data.lastMessage).toMatchObject({
    body: null,
    author: null,
    isMasked: true,
  });
  expect(
    data.members.find((m: { userId: number }) => m.userId === 2).username,
  ).toBeNull();
  await b.get(messages).expect(401);
  await send(b).expect(401);
  db.exec('update conversations set name=null');
  expect((await summary(c)).username).toBe('Groupe');
});
