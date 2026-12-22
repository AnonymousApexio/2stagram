import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { it, beforeEach, afterEach, expect, vi } from 'vitest';
import { createReportRepository } from '../../src/repositories/reports.ts';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const create = '/api/v1/reports',
  queue = '/api/v1/moderation/reports',
  detail = queue + '/1';
const post = { targetType: 'post', targetId: 1, reason: 'spam' };
let db: ReturnType<typeof createTestDatabase>,
  app: ReturnType<typeof createApp>;
let author: ReturnType<typeof request.agent>,
  reporter: typeof author,
  mod: typeof author;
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
  app = createApp({
    database: db,
    allowedOrigin: origin,
    mediaDirectory: 'test-results/report-media',
  });
  author = await member('writer');
  reporter = await member('reader');
  mod = await member('reviewer');
  db.exec("update users set role='moderator' where id=3");
  insertValid(db, 'posts', { caption: 'initial' });
  insertValid(db, 'media', { file_format: 'webp' });
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});
function send(input: object = post, client = reporter) {
  return client.post(create).set(headers).send(input);
}
function rows() {
  return db.prepare('select * from reports').all();
}
it('should_guard_when_access_changes', async () => {
  await request(app).post(create).set(headers).send(post).expect(401);
  for (const path of [queue, detail]) {
    await request(app).get(path).expect(401);
    await reporter.get(path).expect(403);
  }
  await reporter.get(queue + '/0').expect(403);
  await reporter.get(queue + '?limit=0').expect(403);
  await send().unset('X-CSRF-Protection').expect(403);
  await send().set('Origin', 'https://other.example').expect(403);
  await send({ ...post, targetType: 'user', targetId: 2 }).expect(400);
  await send({ ...post, reason: 'other' }).expect(400);
  await send().query({ id: 1 }).expect(400);
  expect(rows()).toEqual([]);
  await send().expect(201);
  await mod.get(queue).expect(200);
  db.exec("update users set role='user' where id=3");
  await mod.get(detail).expect(403);
});
it('should_hide_when_target_is_inaccessible', async () => {
  const missing = (await send({ ...post, targetId: 999 }).expect(404)).body;
  expect(missing.code).toBe('REPORT_TARGET_NOT_FOUND');
  insertValid(db, 'comments', { user_id: 3 });
  insertValid(db, 'comments', { id: 2, user_id: 1, parent_comment_id: 1 });
  insertValid(db, 'blocks', { blocker_id: 3, blocked_id: 2 });
  await send({ ...post, targetType: 'comment', targetId: 2 }).expect(
    404,
    missing,
  );
  db.exec('delete from blocks');
  for (const blocker of [1, 2]) {
    insertValid(db, 'blocks', { blocker_id: blocker, blocked_id: 3 - blocker });
    for (const targetType of ['post', 'user', 'comment'])
      await send({ ...post, targetType }).expect(404, missing);
    db.exec('delete from blocks');
  }
  db.exec("update users set post_visibility='friends' where id=1");
  insertValid(db, 'friendships', { status: 'accepted' });
  await reporter.get('/api/v1/posts/1').expect(200);
  db.exec('delete from friendships');
  await send().expect(404, missing);
  db.prepare('update posts set deleted_at=?,deleted_by_id=1').run(VALID_AT);
  await send().expect(404, missing);
  expect(rows()).toEqual([]);
});
it('should_deduplicate_when_submissions_race', async () => {
  const replies = await Promise.all([
    send(),
    send({ ...post, reason: 'harassment' }),
  ]);
  expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(rows()).toHaveLength(1);
  await send(post, mod).expect(201);
  db.prepare(
    "update reports set status='dismissed',moderator_id=3,resolved_at=? where id=1",
  ).run(VALID_AT);
  await send().expect(409);
  await mod.get(detail).expect(404);
  insertValid(db, 'blocks');
  await send().expect(404);
  expect(rows()).toHaveLength(2);
});
it('should_rollback_when_snapshot_fails', async () => {
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/insert into .*reports/i.test(query)) throw new Error('injected');
    return prepare(query);
  });
  await send().expect(500);
  spy.mockRestore();
  expect(rows()).toEqual([]);
  await send().expect(201);
});
it('should_preserve_when_target_changes', async () => {
  const result = await send({
    ...post,
    reason: 'other',
    details: '  détail  ',
  }).expect(201);
  expect(result.body).toEqual({
    reportId: 1,
    status: 'pending',
    reportedAt: expect.any(String),
  });
  await author
    .patch('/api/v1/posts/1')
    .set(headers)
    .set('If-Match', '"1"')
    .send({ caption: 'changed' })
    .expect(200);
  const changed = await mod.get(detail).expect(200);
  expect(changed.body.target.text).toBe('changed');
  expect(changed.body.snapshot).toEqual({
    targetType: 'post',
    targetId: 1,
    author: { id: 1, username: 'writer' },
    text: 'initial',
    createdAt: VALID_AT,
    mediaType: 'photo',
  });
  await author
    .delete('/api/v1/posts/1')
    .set(headers)
    .set('If-Match', '"2"')
    .expect(204);
  expect(db.prepare('select post_id from reports').pluck().get()).toBeNull();
  await mod.get(detail).expect(200, { ...changed.body, target: null });
  await reporter.get('/api/v1/posts/1').expect(404);
});
it('should_scope_when_reviewing', async () => {
  insertValid(db, 'comments', { user_id: 1, body: 'target' });
  await send({ ...post, targetType: 'comment' }).expect(201);
  insertValid(db, 'blocks', { blocker_id: 1, blocked_id: 3 });
  await mod.get('/api/v1/posts/1').expect(404);
  await mod.get('/api/v1/posts/1/media').expect(404);
  await send(post, mod).expect(404);
  const res = await mod.get(detail).expect(200);
  expect(res.headers['cache-control']).toContain('no-store');
  expect(res.body).toEqual({
    reportId: 1,
    targetType: 'comment',
    reason: 'spam',
    reportedAt: expect.any(String),
    details: null,
    context: { postId: 1, caption: 'initial' },
    target: res.body.snapshot,
    snapshot: {
      targetType: 'comment',
      targetId: 1,
      author: { id: 1, username: 'writer' },
      text: 'target',
      createdAt: VALID_AT,
      mediaType: null,
    },
  });
  db.prepare('update reports set reported_at=?').run(VALID_AT);
  for (let id = 2; id <= 51; id++)
    insertValid(db, 'reports', { id, post_id: null });
  const first = await mod.get(queue + '?limit=50').expect(200);
  expect(
    first.body.items.map((row: { reportId: number }) => row.reportId),
  ).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  expect(Object.keys(first.body.items[0]).sort()).toEqual([
    'reason',
    'reportId',
    'reportedAt',
    'targetType',
  ]);
  const last = await mod
    .get(queue)
    .query({ cursor: first.body.nextCursor })
    .expect(200);
  expect(last.body).toEqual({
    items: [
      {
        reportId: 51,
        targetType: 'post',
        reason: 'spam',
        reportedAt: VALID_AT,
      },
    ],
    nextCursor: null,
  });
  expect(
    rows().every(
      (row) =>
        typeof row === 'object' &&
        row !== null &&
        'status' in row &&
        row.status === 'pending',
    ),
  ).toBe(true);
});

it('should_limit_context_when_reporting_profiles_or_reshares', async () => {
  await send({ ...post, targetType: 'user' }).expect(201);
  insertValid(db, 'posts', {
    id: 2,
    source_post_id: 1,
    root_post_id: 1,
    user_id: 3,
    caption: null,
  });
  await send({ ...post, targetId: 2 }).expect(201);
  db.exec("update users set role='admin' where id=3");
  const profile = (await mod.get(detail).expect(200)).body;
  expect(profile.target.author).toEqual({ id: 1, username: 'writer' });
  expect(profile.context).toBeNull();
  const frame = (await mod.get(queue + '/2').expect(200)).body;
  expect(frame.target).toMatchObject({
    targetId: 2,
    mediaType: null,
    text: null,
  });
  expect(JSON.stringify(frame)).not.toContain('initial');
  db.prepare('update reports set target_snapshot=? where id=1').run(
    'bad snapshot',
  );
  expect((await mod.get(detail).expect(200)).body.snapshot).toBeNull();
  await mod.get(queue + '?limit=51').expect(400);
  await mod.get(queue + '?cursor=bad').expect(400);
  await mod.get(queue + '/0').expect(400);
  await mod.get(detail + '?targetId=3').expect(400);
});

it('should_recheck_when_the_reporter_becomes_inactive', () => {
  const store = createReportRepository(db, () => new Date(VALID_AT));
  expect(() => store.detail(2, 1)).toThrowError(
    expect.objectContaining({ status: 403 }),
  );
  insertValid(db, 'user_sanctions', {
    user_id: 2,
    moderator_id: 3,
    sanction_type: 'ban',
  });
  expect(() =>
    store.create(2, { targetType: 'user', targetId: 1, reason: 'spam' }),
  ).toThrowError(expect.objectContaining({ status: 401 }));
  expect(rows()).toEqual([]);
});
it('should_redact_when_evidence_or_context_is_unavailable', async () => {
  await send({ ...post, targetType: 'comment' }).expect(404);
  insertValid(db, 'comments', { user_id: 1 });
  await send({ ...post, targetType: 'comment' }).expect(201);
  const copy = (await mod.get(detail).expect(200)).body.snapshot;
  db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
    VALID_AT,
  );
  expect((await mod.get(detail).expect(200)).body).toMatchObject({
    context: null,
    snapshot: copy,
  });
  for (const raw of [
    null,
    JSON.stringify({ ...copy, targetId: 2 }),
    JSON.stringify({ ...copy, reporterId: 2 }),
  ]) {
    db.prepare('update reports set target_snapshot=?').run(raw);
    expect((await mod.get(detail).expect(200)).body.snapshot).toBeNull();
  }
});
it('should_rollback_when_serializing_evidence_fails', async () => {
  const stringify = JSON.stringify;
  const spy = vi
    .spyOn(JSON, 'stringify')
    .mockImplementation((value: unknown) => {
      if (
        value &&
        typeof value === 'object' &&
        'targetType' in value &&
        'mediaType' in value
      )
        throw new Error('test snapshot');
      return stringify(value);
    });
  const response = await send().expect(500);
  spy.mockRestore();
  expect(response.body.code).toBe('INTERNAL_ERROR');
  expect(rows()).toEqual([]);
  await send().expect(201);
});

const decision = detail + '/decision';
const sanctions = '/api/v1/moderation/sanctions';
it('should_protect_a_decision_and_lift_when_session_or_role_is_invalid', async () => {
  await send().expect(201);
  for (const path of [decision, sanctions + '/1/lift']) {
    await request(app).post(path).set(headers).send({}).expect(401);
    await reporter.post(path).set(headers).send({}).expect(403);
    await mod.post(path).send({}).expect(403);
    await mod
      .post(path + '?unexpected=1')
      .set(headers)
      .send({})
      .expect(400);
  }
  await reporter.get(sanctions).expect(403);
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', userId: 1 })
    .expect(400);
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', reason: ' ' })
    .expect(400);
  await mod.get(detail).expect(200);
  await mod
    .post(sanctions + '/9/lift')
    .set(headers)
    .send({})
    .expect(404);
});
it('should_revoke_sessions_and_allow_reversal_when_a_member_is_banned', async () => {
  await send().expect(201);
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', reason: 'Abus' })
    .expect(204);
  await mod.get(detail).expect(404);
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', reason: 'Abus' })
    .expect(404);
  await author.get('/api/v1/auth/me').expect(401);
  await reporter.get('/api/v1/posts/1').expect(404);
  const list = await mod.get(sanctions).expect(200);
  expect(list.body.items).toMatchObject([
    { id: 1, username: 'writer', type: 'ban', reason: 'Abus' },
  ]);
  expect(list.body.items[0]).not.toHaveProperty('email');
  await mod
    .post(sanctions + '/1/lift')
    .set(headers)
    .send({})
    .expect(204);
  await mod
    .post(sanctions + '/1/lift')
    .set(headers)
    .send({})
    .expect(404);
  await reporter.get('/api/v1/posts/1').expect(200);
  await author.get('/api/v1/auth/me').expect(401);
  expect((await mod.get(sanctions)).body.items).toEqual([]);
});
it('should_limit_dismissal_and_alerts_when_closing_a_case', async () => {
  await send().expect(201);
  await mod.post(decision).set(headers).send({ action: 'dismiss' }).expect(204);
  expect(rows()).toMatchObject([{ status: 'dismissed', moderator_id: 3 }]);
  await send({ targetType: 'user', targetId: 1, reason: 'spam' }).expect(201);
  await mod
    .post(queue + '/2/decision')
    .set(headers)
    .send({ action: 'warning', reason: 'Spam' })
    .expect(204);
  await author.get('/api/v1/auth/me').expect(200);
  expect((await mod.get(sanctions)).body.items).toMatchObject([
    { type: 'warning' },
  ]);
  expect(
    db.prepare('select notification_type from notifications').all(),
  ).toHaveLength(3);
});
it('should_refuse_sanctions_for_staff_and_rollback_on_failure', async () => {
  await send().expect(201);
  db.exec("update users set role='admin' where id=1");
  const ban = () =>
    mod.post(decision).set(headers).send({ action: 'ban', reason: 'test' });
  await ban().expect(403);
  db.exec("update users set role='user' where id=1");
  db.exec(
    "create trigger fail_alert before insert on notifications begin select raise(abort,'fault');end",
  );
  await ban().expect(500);
  expect(rows()).toMatchObject([{ status: 'pending' }]);
  expect(db.prepare('select * from user_sanctions').all()).toEqual([]);
  await author.get('/api/v1/auth/me').expect(200);
});

it('should_page_equal_dates_and_reject_self_reversal', async () => {
  for (let id = 1; id <= 3; id++)
    insertValid(db, 'user_sanctions', {
      id,
      user_id: id,
      moderator_id: id === 3 ? 2 : 3,
    });
  const first = (await mod.get(sanctions + '?limit=2').expect(200)).body;
  expect(first.items.map((row: { id: number }) => row.id)).toEqual([3, 2]);
  const last = (
    await mod
      .get(sanctions)
      .query({ cursor: first.nextCursor, limit: 2 })
      .expect(200)
  ).body;
  expect(last.items.map((row: { id: number }) => row.id)).toEqual([1]);
  expect(last.nextCursor).toBeNull();
  await mod
    .post(sanctions + '/3/lift')
    .set(headers)
    .send({})
    .expect(403);
  expect((await mod.get(sanctions)).body.items).toHaveLength(3);
});
it('should_leave_second_report_open_when_ban_is_already_active', async () => {
  await send().expect(201);
  insertValid(db, 'user_sanctions', {
    user_id: 1,
    moderator_id: 3,
    sanction_type: 'ban',
  });
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', reason: 'Second motif' })
    .expect(409);
  expect(rows()).toMatchObject([{ status: 'pending' }]);
});
it('should_allow_sanction_from_snapshot_after_target_self_deletion', async () => {
  await send().expect(201);
  await author
    .delete('/api/v1/posts/1')
    .set(headers)
    .set('If-Match', '"1"')
    .expect(204);
  await mod
    .post(decision)
    .set(headers)
    .send({ action: 'ban', reason: 'Contenu supprimé après signalement' })
    .expect(204);
  await author.get('/api/v1/auth/me').expect(401);
});
