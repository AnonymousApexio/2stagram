import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { fixture } from '../support/publication-fixture.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
} from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
const base = '/api/v1/conversations';
const send = base + '/1/messages';
const read = base + '/1/read';
const origin = 'https://app.example';
const at = '2030-01-01T10:00:00.000Z';
const later = '2030-01-01T10:00:01.000Z';
const text = { body: '  Été 🌍\nDeux  ' };
function pair(id: number, members = [1, 2], group = false) {
  insertValid(db, 'conversations', {
    id,
    is_group: Number(group),
    name: group ? 'Équipe' : null,
  });
  for (const user_id of members)
    insertValid(db, 'conversation_members', { user_id, conversation_id: id });
}
function msg(id: number, sent_at = at, conversation_id = 1, deleted = false) {
  insertValid(db, 'messages', {
    id,
    sent_at,
    conversation_id,
    author_id: 2,
    deleted_at: deleted ? sent_at : null,
  });
}
function marker(id = 1) {
  return db
    .prepare(
      'select last_read_at from conversation_members where conversation_id=1 and user_id=?',
    )
    .pluck()
    .get(id);
}
function total() {
  return db.prepare('select count(*) from messages').pluck().get();
}
function post(path: string, id = 1) {
  return request(app)
    .post(path)
    .set({ 'x-test': String(id), Origin: origin, 'X-CSRF-Protection': '1' });
}
function get(path: string, id = 1) {
  return request(app).get(path).set('x-test', String(id));
}
async function badge(id = 1) {
  const res = await get(base, id).expect(200);
  return res.body.items[0].unreadCount;
}
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'users', {
    id: 3,
    username: 'third',
    email: 'third@example.test',
  });
  pair(1);
  app = createApp({
    database: db,
    publications: {
      dependencies: fixture().dependencies,
      allowedOrigins: [origin],
      resolveIdentity: async (req) => {
        const id = req.get('x-test');
        return id ? { id, role: 'admin' } : null;
      },
      verifyCsrf: async (req) => req.get('X-CSRF-Protection') === '1',
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

it('should_reject_when_guards_fail', async () => {
  msg(1);
  for (const path of [send, read]) {
    const body = path === send ? text : { lastMessageId: 1 };
    await request(app).post(path).send(body).expect(401);
    for (const bad of [
      { Origin: 'https://other.example' },
      { 'X-CSRF-Protection': '0' },
    ]) {
      const r = await post(path).set(bad).send(body).expect(403);
      expect(r.body.code).toBe('CSRF_REJECTED');
    }
    await post(path).unset('Origin').send(body).expect(403);
    await post(path).unset('X-CSRF-Protection').send(body).expect(403);
    await post(path.replace('/1/', '/0/')).send(body).expect(400);
    await post(path + '?userId=1')
      .send(body)
      .expect(400);
    await post(path)
      .send({ ...body, authorId: 2 })
      .expect(400);
    await post(path).type('text').send('invalid').expect(400);
  }
  await post(send).expect(400);
  await post(send).send({ body: '   ' }).expect(400);
  await post(read).send({ lastMessageId: 0 }).expect(400);
  expect(total()).toBe(1);
  expect(marker()).toBeNull();
});
it('should_hide_when_access_changes', async () => {
  pair(2, [1, 2], true);
  pair(3, [1]);
  pair(4, [1, 2, 3]);
  msg(1);
  for (const [id, actor] of [
    [99, 1],
    [1, 3],
    [2, 3],
    [3, 1],
    [4, 1],
  ] as const) {
    for (const action of ['messages', 'read']) {
      const r = await post(base + '/' + id + '/' + action, actor)
        .send(action === 'read' ? {} : text)
        .expect(404);
      expect(r.body.code).toBe('CONVERSATION_NOT_FOUND');
    }
  }
  expect(total()).toBe(1);
  expect(marker()).toBeNull();
});
it.each(['block', 'reverse', 'ban', 'deleted'])(
  'should_hide_when_access_changes_%s',
  async (reason) => {
    msg(1);
    await get(send).expect(200);
    if (reason === 'block') insertValid(db, 'blocks');
    if (reason === 'reverse')
      insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
    if (reason === 'ban')
      insertValid(db, 'user_sanctions', {
        sanction_type: 'ban',
        user_id: 2,
        moderator_id: 3,
      });
    if (reason === 'deleted')
      db.prepare('update users set deleted_at=? where id=2').run(at);
    const r = await post(send).send(text).expect(404);
    expect(r.body.code).toBe('USER_NOT_FOUND');
    expect((await post(read).expect(404)).body.code).toBe(
      'CONVERSATION_NOT_FOUND',
    );
    await get(send).expect(404);
    expect(marker()).toBeNull();
    expect(total()).toBe(1);
  },
);
it('should_recheck_actor_when_session_becomes_inactive', async () => {
  msg(1);
  db.prepare('update users set deleted_at=? where id=1').run(at);
  await post(send).send(text).expect(401);
  await post(base).send({ recipientId: 2 }).expect(401);
  await post(read).expect(401);
  expect(total()).toBe(1);
  expect(marker()).toBeNull();
});
it('should_deliver_when_pair_is_active', async () => {
  const r = await post(send)
    .send(text)
    .expect('Cache-Control', /no-store/)
    .expect(201);
  expect(r.body).toEqual({
    id: 1,
    conversationId: 1,
    authorId: 1,
    body: text.body.trim(),
    attachment: null,
    sentAt: expect.any(String),
  });
  expect(new Date(r.body.sentAt).toISOString()).toBe(r.body.sentAt);
  for (const id of [1, 2]) {
    const history = await get(send, id).expect(200);
    expect(history.body.items).toEqual([
      {
        messageId: 1,
        mine: id === 1,
        body: text.body.trim(),
        sentAt: r.body.sentAt,
        unavailable: false,
        attachment: null,
        isDeleted: false,
        isMasked: false,
        author: { id: 1, username: 'kleiton' },
      },
    ]);
    expect(await badge(id)).toBe(id === 1 ? 0 : 1);
    expect(marker(id)).toBeNull();
  }
  expect(
    db
      .prepare(
        'select recipient_id, actor_id, message_id, notification_type, is_read from notifications',
      )
      .all(),
  ).toEqual([
    {
      recipient_id: 2,
      actor_id: 1,
      message_id: 1,
      notification_type: 'message',
      is_read: 0,
    },
  ]);
});
it('should_keep_distinct_when_sends_race', async () => {
  db.prepare(
    'update conversation_members set last_read_at=? where user_id=2',
  ).run(later);
  const results = await Promise.all([
    post(send).send(text).expect(201),
    post(send).send(text).expect(201),
  ]);
  expect(new Set(results.map((r) => r.body.id)).size).toBe(2);
  expect(
    (await get(send)).body.items.map((row: { sentAt: string }) => row.sentAt),
  ).toEqual(['2030-01-01T10:00:01.002Z', '2030-01-01T10:00:01.001Z']);
  expect(await badge(2)).toBe(2);
  await post(send).send(text).expect(201);
  expect(total()).toBe(3);
  expect(marker(2)).toBe(later);
});
it('should_reject_when_read_target_is_foreign', async () => {
  pair(2);
  msg(1, at, 2);
  msg(2, at, 1, true);
  msg(3);
  db.prepare('update messages set author_id=3 where id=3').run();
  for (const lastMessageId of [1, 2, 3, 99]) {
    const r = await post(read).send({ lastMessageId }).expect(404);
    expect(r.body.code).toBe('MESSAGE_NOT_FOUND');
    expect(marker()).toBeNull();
  }
});
it('should_preserve_when_reads_race', async () => {
  await post(read).expect(204);
  expect(marker()).toBeNull();
  msg(1);
  msg(2);
  msg(3, later);
  msg(4, '2030-01-02T00:00:00.000Z', 1, true);
  await post(read)
    .send({ lastMessageId: 1 })
    .expect('Cache-Control', /no-store/)
    .expect(204);
  expect(marker()).toBe(at);
  expect(await badge()).toBe(1);
  await Promise.all(
    [3, 1, 2].map((lastMessageId) =>
      post(read).send({ lastMessageId }).expect(204),
    ),
  );
  await post(read).send({ lastMessageId: 1 }).expect(204);
  expect(marker()).toBe(later);
  expect(marker(2)).toBeNull();
  await post(send, 2).send(text).expect(201);
  expect(await badge()).toBe(1);
  await post(read).expect(204);
  expect(await badge()).toBe(0);
  expect(marker()).toBe('2030-01-02T00:00:00.001Z');
});
it.each(['insert', 'update'])(
  'should_rollback_when_write_fails_%s',
  async (operation) => {
    msg(1);
    const prepare = db.prepare.bind(db);
    let failed = false;
    vi.spyOn(db, 'prepare').mockImplementation((sql) => {
      const statement = prepare(sql);
      if (sql.toLowerCase().startsWith(operation)) {
        const run = statement.run.bind(statement);
        vi.spyOn(statement, 'run').mockImplementation((...params) => {
          run(...params);
          failed = true;
          throw new Error('injected failure');
        });
      }
      return statement;
    });
    const r = await (
      operation === 'insert' ? post(send).send(text) : post(read)
    ).expect(500);
    expect(failed).toBe(true);
    expect(r.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Erreur interne.',
      details: null,
    });
    expect(marker()).toBeNull();
    expect(total()).toBe(1);
  },
);
