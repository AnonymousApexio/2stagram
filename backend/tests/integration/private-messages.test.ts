import request from 'supertest';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { fixture } from '../support/publication-fixture.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
const list = '/api/v1/conversations';
const thread = list + '/1/messages';
const later = '2026-12-20T13:00:00.000Z';
const direct = {
  id: 1,
  conversationId: 1,
  username: 'moderator',
  name: null,
  isGroup: false,
  createdById: 1,
  members: [
    { userId: 1, username: 'kleiton', addedAt: VALID_AT },
    { userId: 2, username: 'moderator', addedAt: VALID_AT },
  ],
};
const latest = {
  messageId: 4,
  sentAt: later,
  mine: false,
  body: 'texte 4',
  unavailable: false,
  isDeleted: false,
  isMasked: false,
  author: { id: 2, username: 'moderator' },
  attachment: null,
};
const empty = { items: [], nextCursor: null };
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'users', {
    id: 3,
    username: 'third',
    email: 'third@example.test',
  });
  app = createApp({
    database: db,
    publications: {
      dependencies: fixture().dependencies,
      resolveIdentity: async (req) => {
        const id = req.get('x-test');
        if (id === 'fail') throw new Error('test failure');
        return id ? { id, role: 'user' } : null;
      },
      verifyCsrf: async () => false,
      allowedOrigins: [],
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});
function conversation(id = 1, members = [1, 2], group = false) {
  insertValid(db, 'conversations', {
    id,
    is_group: Number(group),
    name: group ? 'Équipe' : null,
  });
  for (const user_id of members)
    insertValid(db, 'conversation_members', { conversation_id: id, user_id });
}
function message(id: number, author = 2, sent = later, deleted = false) {
  insertValid(db, 'messages', {
    id,
    author_id: author,
    sent_at: sent,
    body: 'texte ' + id,
    deleted_at: deleted ? later : null,
  });
}
function get(path: string, id = 1) {
  return request(app).get(path).set('x-test', String(id));
}
function marker() {
  return db
    .prepare(
      'select last_read_at from conversation_members where conversation_id=1 and user_id=1',
    )
    .pluck()
    .get();
}
it('should_require_session_when_listing_private_data', async () => {
  for (const path of [list, thread]) {
    await request(app).get(path).expect(401);
    await request(app).get(path).set('x-test', 'fail').expect(503);
  }
});
it('should_return_empty_page_when_no_items_exist', async () => {
  await get(list)
    .expect('Cache-Control', /no-store/)
    .expect(200, empty);
  conversation();
  await get(thread)
    .expect('Cache-Control', /no-store/)
    .expect(200, empty);
  await get(list).expect(200, {
    items: [{ ...direct, unreadCount: 0, lastMessage: null }],
    nextCursor: null,
  });
});
it('should_reject_invalid_bounds_and_targets_when_reading', async () => {
  conversation();
  for (const path of [list, thread]) {
    for (const query of [
      'limit=0',
      'limit=51',
      'limit=1.5',
      'other=true',
      'cursor=bad',
      'limit=1&limit=2',
    ])
      await get(path + '?' + query).expect(400);
  }
  for (const value of ['0', '-1', 'a', '01', '1.2'])
    await get(list + '/' + value + '/messages').expect(400);
});
it('should_paginate_once_when_timestamps_match', async () => {
  for (let id = 1; id <= 51; id++) {
    conversation(id);
    message(id);
  }
  for (const path of [list, thread]) {
    const first = await get(path).query({ limit: 50 }).expect(200);
    expect(first.body.items).toHaveLength(50);
    const cursor = first.body.nextCursor;
    expect(cursor).toEqual(expect.any(String));
    if (path === list) conversation(52);
    else message(52);
    const last = await get(path).query({ cursor }).expect(200);
    expect(last.body.nextCursor).toBeNull();
    const ids = [...first.body.items, ...last.body.items].map(
      (item) => item.messageId ?? item.conversationId,
    );
    expect(ids).toEqual(
      Array.from({ length: 51 }, (value, index) => 51 - index),
    );
    await get(path, 2).query({ cursor }).expect(400);
    await get(path === thread ? list : thread)
      .query({ cursor })
      .expect(400);
    await get(list + '/2/messages')
      .query({ cursor })
      .expect(400);
    await get(path)
      .query({ cursor: 'x' + cursor.slice(1) + 'a' })
      .expect(400);
  }
});
it('should_hide_thread_when_actor_is_outside_pair', async () => {
  conversation();
  conversation(2, [1, 2], true);
  conversation(3, [1, 2, 3]);
  conversation(4, [1]);
  const missing = await get(list + '/999/messages').expect(404);
  expect(missing.body.code).toBe('CONVERSATION_NOT_FOUND');
  await get(thread, 3).expect(404, missing.body);
  await get(list + '/2/messages', 3).expect(404, missing.body);
  await get(list + '/2/messages').expect(200, empty);
  for (const id of [3, 4])
    await get(list + '/' + id + '/messages').expect(404, missing.body);
  await get(list, 3).expect(200, empty);
  expect(
    (await get(list)).body.items.map(
      (row: { conversationId: number }) => row.conversationId,
    ),
  ).toEqual([2, 1]);
});
it.each([
  [1, 2],
  [2, 1],
])(
  'should_deny_both_sides_when_block_occurs_between_pages_%i_%i',
  async (blocker, blocked) => {
    conversation();
    message(1);
    message(2);
    const { body } = await get(thread).query({ limit: 1 }).expect(200);
    expect(body.nextCursor).toEqual(expect.any(String));
    insertValid(db, 'blocks', { blocker_id: blocker, blocked_id: blocked });
    const absent = await get(list + '/999/messages').expect(404);
    await get(thread)
      .query({ cursor: body.nextCursor })
      .expect(404, absent.body);
    for (const id of [1, 2]) {
      await get(list, id).expect(200, empty);
      await get(thread, id).expect(404, absent.body);
    }
  },
);
it('should_count_unread_when_read_marker_is_null', async () => {
  conversation();
  message(1, 2, VALID_AT);
  message(2, 1);
  message(3, 2, later, true);
  message(4);
  db.pragma('query_only = ON');
  await get(list).expect(200, {
    items: [{ ...direct, unreadCount: 1, lastMessage: latest }],
    nextCursor: null,
  });
  const result = await get(thread).expect(200);
  expect(result.body.items[0]).toEqual({
    author: { id: 2, username: 'moderator' },
    isDeleted: false,
    isMasked: false,
    attachment: null,
    messageId: 4,
    sentAt: later,
    mine: false,
    body: 'texte 4',
    unavailable: false,
  });
  expect(result.body.items[1]).toEqual({
    author: null,
    isDeleted: true,
    isMasked: false,
    attachment: null,
    messageId: 3,
    sentAt: later,
    mine: false,
    body: null,
    unavailable: true,
  });
  expect(result.body.items[2].mine).toBe(true);
  expect(marker()).toBeNull();
  db.pragma('query_only = OFF');
  db.prepare(
    'update conversation_members set last_read_at=? where user_id=1',
  ).run(later);
  expect((await get(list)).body.items[0].unreadCount).toBe(0);
  await get(thread).expect(200);
  expect(marker()).toBe(later);
});
it('should_preserve_marker_when_page_read_fails', async () => {
  conversation();
  message(1);
  db.prepare(
    'update conversation_members set last_read_at=? where user_id=1',
  ).run(VALID_AT);
  const spy = vi.spyOn(db, 'prepare').mockImplementationOnce(() => {
    throw new Error('SQL secret diagnostic');
  });
  const failure = await get(thread).expect(500);
  spy.mockRestore();
  expect(failure.body).toEqual({
    code: 'INTERNAL_ERROR',
    message: 'Erreur interne.',
    details: null,
  });
  expect(marker()).toBe(VALID_AT);
});

it('should_count_unread_across_pages_only_for_current_visible_memberships', async () => {
  const path = list + '/unread-count';
  await request(app).get(path).expect(401);
  await get(path + '?userId=2').expect(400);
  await get(path).expect(200, { unreadCount: 0 });
  for (let id = 1; id <= 23; id++) {
    conversation(id, [1, 2, 3], true);
    insertValid(db, 'messages', {
      id,
      conversation_id: id,
      author_id: 2,
      sent_at: later,
    });
  }
  conversation(24, [2, 3]);
  insertValid(db, 'messages', {
    id: 24,
    conversation_id: 24,
    author_id: 2,
    sent_at: later,
  });
  message(25, 1);
  message(26, 3, later, true);
  await get(path)
    .expect('Cache-Control', /no-store/)
    .expect(200, { unreadCount: 23 });
  db.prepare(
    'update conversation_members set last_read_at=? where user_id=1 and conversation_id=3',
  ).run(later);
  await get(path).expect(200, { unreadCount: 22 });
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  await get(path).expect(200, { unreadCount: 0 });
  await get(path, 3).expect(200, { unreadCount: 25 });
});
