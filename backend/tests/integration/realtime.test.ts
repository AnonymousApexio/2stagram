import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { vi, it, expect, afterEach, beforeEach } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';

const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
let db: ReturnType<typeof createTestDatabase>;
let server: ReturnType<typeof createServer>;
let closeLive: (() => void) | undefined;
const clients: Socket[] = [];
let url: string;
let delivered = '';
beforeEach(async () => {
  db = createTestDatabase();
  delivered = '';
  const app = createApp({
    database: db,
    allowedOrigin: origin,
    sendResetEmail: async ({ token }) => {
      delivered = token;
    },
  });
  server = createServer(app);
  closeLive = app.attachLiveUpdates(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('address');
  url = 'http://127.0.0.1:' + addr.port;
});
afterEach(() => {
  for (const client of clients.splice(0)) client.close();
  closeLive?.();
  server.closeAllConnections();
  server.close();
  db.close();
});
async function member(username: string) {
  const agent = request.agent(server),
    password = randomUUID();
  await agent
    .post('/api/v1/auth/register')
    .set(headers)
    .send({ username, email: username + '@example.test', password })
    .expect(201);
  const auth = await agent
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: username, password })
    .expect(200);
  const cookie = String(auth.headers['set-cookie']).split(';')[0] ?? '';
  return { cookie, agent };
}
function connect(cookie: string, from = origin) {
  const socket = io(url, {
    extraHeaders: { Cookie: cookie, Origin: from },
    forceNew: true,
    reconnection: false,
    transports: ['websocket'],
  });
  clients.push(socket);
  return socket;
}
function eventOn(socket: Socket, event: string) {
  return new Promise<unknown[]>((resolve) =>
    socket.once(event, (...args: unknown[]) => resolve(args)),
  );
}
async function live(cookie: string) {
  const s = connect(cookie);
  await eventOn(s, 'connect');
  return s;
}
it('should_refuse_connections_when_origin_or_session_is_invalid', async () => {
  const { cookie } = await member('alice');
  for (const [key, from] of [
    [cookie, 'http://other.test'],
    ['', origin],
  ] as const) {
    const s = connect(key, from);
    await eventOn(s, 'connect_error');
    expect(s.connected).toBe(false);
  }
});
it('should_notify_only_the_recipient_without_sending_personal_data', async () => {
  const a = await member('alice'),
    b = await member('bruno'),
    c = await member('clara');
  const bob = await live(b.cookie),
    eve = await live(c.cookie);
  const leaks: string[] = [];
  eve.onAny((event) => leaks.push(event));
  const notice = eventOn(bob, 'notification:created');
  await a.agent
    .post('/api/v1/friends/requests')
    .set(headers)
    .send({ recipientId: 2 })
    .expect(201);
  expect(await notice).toEqual([]);
  const logout = eventOn(bob, 'disconnect');
  await b.agent.post('/api/v1/auth/logout').set(headers).expect(204);
  await logout;
  expect(leaks).toEqual([]);
});
it('should_recheck_membership_and_session_before_every_event', async () => {
  const a = await member('alice'),
    b = await member('bruno'),
    c = await member('clara');
  insertValid(db, 'conversations');
  insertValid(db, 'conversation_members', { user_id: 1 });
  insertValid(db, 'conversation_members', { user_id: 2 });
  const bob = await live(b.cookie),
    eve = await live(c.cookie);
  const leaks: string[] = [];
  eve.onAny((event) => leaks.push(event));
  const send = () =>
    a.agent
      .post('/api/v1/conversations/1/messages')
      .set(headers)
      .send({ body: 'Privé' })
      .expect(201);
  const notice = eventOn(bob, 'conversation:changed');
  await send();
  expect(await notice).toEqual([]);
  db.prepare(
    "DELETE FROM sessions WHERE json_extract(data, '$.userId') = 2",
  ).run();
  const ended = eventOn(bob, 'disconnect');
  await send();
  await ended;
  expect(leaks).toEqual([]);
});

it('should_stop_live_access_immediately_when_leaving_or_being_removed', async () => {
  const a = await member('alice'),
    b = await member('bruno'),
    c = await member('clara');
  db.exec("update users set group_invite_policy='public'");
  const bob = await live(b.cookie),
    clara = await live(c.cookie);
  const path = '/api/v1/conversations';
  const before = eventOn(bob, 'conversation:changed');
  const room = await a.agent
    .post(path)
    .set(headers)
    .send({ name: 'Salon', memberIds: [2, 3] })
    .expect(201);
  await before;
  const id = room.body.id;
  const removed = eventOn(bob, 'access:changed');
  await a.agent
    .delete(path + '/' + id + '/members/2')
    .set(headers)
    .expect(204);
  await removed;
  const leaks: string[] = [];
  bob.onAny((name) => leaks.push(name));
  const received = eventOn(clara, 'conversation:changed');
  await a.agent
    .post(path + '/' + id + '/messages')
    .set(headers)
    .send({ body: 'Après retrait' })
    .expect(201);
  await received;
  expect(leaks).toEqual([]);
  const left = eventOn(clara, 'access:changed');
  await c.agent
    .delete(path + '/' + id + '/members/me')
    .set(headers)
    .expect(204);
  await left;
  await b.agent.get(path + '/' + id + '/messages').expect(404);
});
it('should_invalidate_contacts_and_notices_when_their_state_changes', async () => {
  const a = await member('alice'),
    b = await member('bruno');
  const alice = await live(a.cookie),
    bob = await live(b.cookie);
  const path = '/api/v1/conversations';
  const notice = eventOn(bob, 'conversation:changed');
  const direct = await a.agent
    .post(path)
    .set(headers)
    .send({ recipientId: 2 })
    .expect(201);
  await notice;
  const read = eventOn(bob, 'conversation:changed');
  await b.agent
    .post(path + '/' + direct.body.id + '/read')
    .set(headers)
    .send({})
    .expect(204);
  await read;
  await a.agent
    .post('/api/v1/friends/requests')
    .set(headers)
    .send({ recipientId: 2 })
    .expect(201);
  const accepted = eventOn(alice, 'notification:created');
  await b.agent
    .post('/api/v1/friends/requests/1/accept')
    .set(headers)
    .expect(200);
  await accepted;
  const changed = eventOn(bob, 'notification:created');
  await b.agent.patch('/api/v1/notifications/1/read').set(headers).expect(204);
  await changed;
  const removed = eventOn(alice, 'access:changed');
  await b.agent.delete('/api/v1/friends/1').set(headers).expect(204);
  await removed;
  await a.agent
    .post('/api/v1/friends/requests')
    .set(headers)
    .send({ recipientId: 2 })
    .expect(201);
  await a.agent.delete('/api/v1/friends/requests/2').set(headers).expect(204);
  const blocked = eventOn(alice, 'access:changed');
  await b.agent.post('/api/v1/blocks/1').set(headers).expect(204);
  await blocked;
  await a.agent.post(path).set(headers).send({ recipientId: 2 }).expect(404);
});
it('should_emit_an_empty_event_when_a_comment_commits', async () => {
  const a = await member('alice'),
    b = await member('bruno');
  insertValid(db, 'posts');
  insertValid(db, 'media');
  const alice = await live(a.cookie);
  const event = eventOn(alice, 'notification:created');
  await b.agent
    .post('/api/v1/posts/1/comments')
    .set({ ...headers, 'Idempotency-Key': 'unique' })
    .send({ content: 'Bravo' })
    .expect(201);
  expect(await event).toEqual([]);
});

it('should_stop_linking_a_message_when_an_invitee_is_removed', async () => {
  const a = await member('alice'),
    b = await member('bruno');
  db.exec("update users set group_invite_policy='public'");
  const path = '/api/v1/conversations';
  const room = (
    await a.agent
      .post(path)
      .set(headers)
      .send({ name: 'Salon', memberIds: [2] })
      .expect(201)
  ).body;
  const bob = await live(b.cookie);
  const alert = eventOn(bob, 'notification:created');
  await a.agent
    .post(path + '/' + room.id + '/messages')
    .set(headers)
    .send({ body: 'confidentiel' })
    .expect(201);
  const list = async () =>
    (await b.agent.get('/api/v1/notifications').expect(200)).body.items;
  const notices = await list();
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({
    conversationId: room.id,
    type: 'message',
  });
  expect(JSON.stringify(notices)).not.toContain('confidentiel');
  expect(await alert).toEqual([]);
  await a.agent
    .delete(path + '/' + room.id + '/members/2')
    .set(headers)
    .expect(204);
  expect((await list())[0]).not.toHaveProperty('conversationId');
});

it('should_stop_the_previous_socket_when_the_account_changes_its_credentials', async () => {
  const { agent, cookie } = await member('alice');
  const socket = await live(cookie);
  await agent
    .patch('/api/v1/profile/credentials')
    .set(headers)
    .send({ username: 'newAlice' })
    .expect(200);
  await vi.waitFor(() => expect(socket.connected).toBe(false));
  await agent.get('/api/v1/auth/me').expect(200);
});

it('should_disconnect_only_the_recovered_member_when_reset_succeeds', async () => {
  const one = await member('alice'),
    two = await member('bruno');
  const old = await live(one.cookie),
    other = await live(two.cookie);
  const email = 'alice@example.test';
  await request(server)
    .post('/api/v1/auth/forgot-password')
    .set(headers)
    .send({ email })
    .expect(200);
  await vi.waitFor(() => expect(delivered).toHaveLength(43));
  const ended = eventOn(old, 'disconnect');
  await request(server)
    .post('/api/v1/auth/reset-password')
    .set(headers)
    .send({ email, token: delivered, newPassword: randomUUID() })
    .expect(204);
  await ended;
  expect(other.connected).toBe(true);
  await one.agent.get('/api/v1/auth/me').expect(401);
  await two.agent.get('/api/v1/auth/me').expect(200);
});

it('should_disconnect_banned_member_immediately_on_moderation_decision', async () => {
  const writer = await member('writer'),
    reporter = await member('reader'),
    mod = await member('reviewer');
  db.exec("update users set role='moderator' where id=3");
  insertValid(db, 'posts', { user_id: 1, caption: 'test' });
  insertValid(db, 'media', { post_id: 1, file_format: 'webp' });
  const targetSocket = await live(writer.cookie),
    otherSocket = await live(reporter.cookie);
  await reporter.agent
    .post('/api/v1/reports')
    .set(headers)
    .send({ targetType: 'post', targetId: 1, reason: 'spam' })
    .expect(201);
  const ended = eventOn(targetSocket, 'disconnect');
  await mod.agent
    .post('/api/v1/moderation/reports/1/decision')
    .set(headers)
    .send({ action: 'ban', reason: 'Abus' })
    .expect(204);
  await ended;
  expect(otherSocket.connected).toBe(true);
});

it('should_keep_sockets_connected_when_head_requests_hit_api_routes', async () => {
  const a = await member('alice'),
    b = await member('bruno');
  const aliceSocket = await live(a.cookie),
    bobSocket = await live(b.cookie);
  await a.agent.head('/api/v1/conversations').expect(200);
  await a.agent.head('/api/v1/friends/requests').expect(200);
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(aliceSocket.connected).toBe(true);
  expect(bobSocket.connected).toBe(true);
});

it('should_reject_connections_above_per_user_socket_cap', async () => {
  const a = await member('alice');
  for (let i = 0; i < 10; i++) await live(a.cookie);
  const extra = connect(a.cookie);
  await eventOn(extra, 'connect_error');
  expect(extra.connected).toBe(false);
});
