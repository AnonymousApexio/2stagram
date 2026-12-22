import * as detection from 'file-type';
import { randomUUID } from 'node:crypto';
import {
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  createTestDatabase,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';
vi.mock(import('file-type'), async (load) => {
  const actual = await load();
  return { ...actual, fileTypeFromBuffer: vi.fn(actual.fileTypeFromBuffer) };
});
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const base = '/api/v1/profile',
  me = base + '/me',
  avatar = base + '/avatar',
  credentials = base + '/credentials',
  change = base + '/change-password',
  profile = '/api/v1/users/alice',
  url = profile + '/avatar';
let app: ReturnType<typeof createApp>,
  db: ReturnType<typeof createTestDatabase>,
  dir: string,
  password: string;
let a: ReturnType<typeof request.agent>, b: typeof a, other: typeof a;
async function login(username: string, register = false) {
  const agent = request.agent(app);
  if (register)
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
  password = randomUUID();
  mkdirSync('test-results', { recursive: true });
  dir = mkdtempSync(join('test-results', 'account-'));
  app = createApp({ database: db, allowedOrigin: origin, mediaDirectory: dir });
  a = await login('alice', true);
  b = await login('bob', true);
  other = await login('alice');
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
function upload(buffer: Buffer) {
  return a.post(avatar).set(headers).attach('avatar', buffer, 'photo.png');
}
function image() {
  return sharp({
    create: { width: 8, height: 8, channels: 3, background: 'orange' },
  })
    .withMetadata()
    .png()
    .toBuffer();
}
function remove() {
  return a.delete(base).set(headers).send({ password });
}
it('should_guard_when_mutating_account', async () => {
  for (const [method, path] of [
    ['post', avatar],
    ['delete', avatar],
    ['patch', credentials],
    ['post', change],
    ['delete', base],
  ] as const) {
    await request(app)[method](path).expect(401);
    await a[method](path).set('Origin', origin).expect(403);
    await a[method](path)
      .set(headers)
      .set('Origin', 'https://other.example')
      .expect(403);
    await a[method](path + '?userId=2')
      .set(headers)
      .expect(400);
  }
  await a.patch(credentials).set(headers).send({ email: null }).expect(400);
  await a.patch(credentials).set(headers).send({ username: 'bob' }).expect(409);
  await a
    .patch(credentials)
    .set(headers)
    .send({ email: 'BOB@example.test' })
    .expect(409);
  await a.delete(base).set(headers).send({ password: 'bad' }).expect(401);
  await a.get(me).expect(200);
});
it('should_renew_session_and_keep_contact_private_when_renaming', async () => {
  await a
    .patch(credentials)
    .set(headers)
    .send({
      username: 'Alice2',
      email: ' NEW@example.test ',
      phone: '0612345678',
    })
    .expect(200, {
      username: 'Alice2',
      email: 'new@example.test',
      phone: '+33612345678',
    });
  await other.get(me).expect(401);
  await a.get(me).expect(200);
  await b.get(profile).expect(404);
  const visible = await b.get('/api/v1/users/alice2').expect(200);
  expect(visible.body).not.toHaveProperty('email');
  expect(visible.body).not.toHaveProperty('phone');
  await b
    .patch(credentials)
    .set(headers)
    .send({ phone: '+33612345678' })
    .expect(409);
  await a.patch(credentials).set(headers).send({ phone: null }).expect(200, {
    username: 'Alice2',
    email: 'new@example.test',
    phone: null,
  });
});
it('should_resolve_collisions_when_two_accounts_choose_one_name', async () => {
  const results = await Promise.all(
    [a, b].map((agent) =>
      agent.patch(credentials).set(headers).send({ username: 'same' }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)?.body.code).toBe(
    'IDENTITY_UNAVAILABLE',
  );
});
it('should_verify_proof_and_revoke_when_password_changes', async () => {
  const newPassword = randomUUID();
  await a
    .post(change)
    .set(headers)
    .send({ currentPassword: 'bad', newPassword })
    .expect(401);
  await other.get(me).expect(200);
  await a
    .post(change)
    .set(headers)
    .send({ currentPassword: password, newPassword })
    .expect(204);
  await other.get(me).expect(401);
  await a.get(me).expect(200);
  await request(app)
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'alice', password })
    .expect(401);
  password = newPassword;
  await login('alice');
});
it('should_reencode_and_hide_when_avatar_changes', async () => {
  await upload(Buffer.from('<svg></svg>')).expect(415);
  await upload(Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
  await upload(await image())
    .field('userId', '2')
    .expect(400);
  await upload(await image()).expect(200, { avatarUrl: url });
  const res = await b
    .get(url)
    .expect(200)
    .expect('Cache-Control', /no-store/);
  expect(res.type).toBe('image/webp');
  expect((await sharp(res.body).metadata()).exif).toBeUndefined();
  expect((await request(app).get(profile)).body.avatarUrl).toBe(url);
  expect((await a.get(me)).body.avatarUrl).toBe(url);
  for (const id of [1, 2]) {
    insertValid(db, 'blocks', { blocker_id: id, blocked_id: 3 - id });
    await b.get(url).expect(404);
    await b.get(profile).expect(404);
    db.exec('delete from blocks');
  }
  await upload(await image()).expect(200);
  expect(readdirSync(dir)).toHaveLength(1);
  await a.delete(avatar).set(headers).expect(204);
  await b.get(url).expect(404);
  expect(readdirSync(dir)).toEqual([]);
});
it('should_anonymize_in_one_transaction_when_deleting', async () => {
  await upload(await image()).expect(200);
  await a.patch(me).set(headers).send({ bio: 'private' }).expect(200);
  for (const table of [
    'posts',
    'friendships',
    'blocks',
    'password_reset_tokens',
    'conversations',
    'messages',
    'hashtags',
    'post_hashtags',
  ])
    insertValid(db, table);
  insertValid(db, 'comments', { user_id: 1 });
  insertValid(db, 'comment_reactions');
  insertValid(db, 'post_reactions');
  insertValid(db, 'saved_posts');
  insertValid(db, 'reports', {
    status: 'resolved',
    resolved_at: VALID_AT,
    moderator_id: 2,
    target_snapshot: 'old',
  });
  insertValid(db, 'reports', {
    id: 2,
    target_type: 'user',
    post_id: null,
    reported_user_id: 1,
    target_snapshot: 'pending',
  });
  await remove().expect(204);
  await a.get(me).expect(401);
  await other.get(me).expect(401);
  await b.get(me).expect(200);
  await b.get(profile).expect(404);
  await b.get(url).expect(404);
  expect(
    db
      .prepare(
        'select username,email,phone,bio,password_hash,avatar_path,deleted_at from users where id=1',
      )
      .get(),
  ).toEqual({
    username: 'deleted_user_1',
    email: null,
    phone: null,
    bio: null,
    password_hash: '',
    avatar_path: null,
    deleted_at: expect.any(String),
  });
  for (const table of [
    'friendships',
    'blocks',
    'password_reset_tokens',
    'post_hashtags',
    'saved_posts',
    'post_reactions',
    'comment_reactions',
  ])
    expect(db.prepare('select * from ' + table).all()).toEqual([]);
  expect(
    db.prepare('select caption from posts where id=1').pluck().get(),
  ).toBeNull();
  for (const table of ['comments', 'messages'])
    expect(
      db
        .prepare('select body from ' + table)
        .pluck()
        .get(),
    ).toBeNull();
  expect(
    db
      .prepare(
        'select post_id,reported_user_id,target_snapshot from reports order by id',
      )
      .all(),
  ).toEqual([
    { post_id: null, reported_user_id: null, target_snapshot: null },
    { post_id: null, reported_user_id: null, target_snapshot: 'pending' },
  ]);
  expect(readdirSync(dir)).toEqual([]);
  await request(app)
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'alice', password })
    .expect(401);
});
it('should_rollback_when_session_purge_fails', async () => {
  const prepare = db.prepare.bind(db);
  let failure = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^delete from .*sessions/i.test(query)) {
      failure = true;
      throw new Error('injected');
    }
    return prepare(query);
  });
  await remove().expect(500);
  spy.mockRestore();
  expect(failure).toBe(true);
  await other.get(me).expect(200);
  expect((await a.get(me)).body.username).toBe('alice');
});

it('should_hide_invalid_or_missing_storage_when_loading_an_avatar', async () => {
  const set = db.prepare('update users set avatar_path=? where id=1');
  set.run('../outside.webp');
  await b.get(url).expect(404);
  set.run(randomUUID() + '.webp');
  await b.get(url).expect(404);
  const file = randomUUID() + '.webp';
  set.run(file);
  writeFileSync(join(dir, file), Buffer.alloc(0));
  await b.get(url).expect(404);
  await a.delete(avatar).set(headers).send({}).expect(400);
});
it('should_preserve_the_previous_avatar_when_commit_fails', async () => {
  const photo = await image();
  await upload(await sharp(photo).jpeg().toBuffer()).expect(200);
  const files = readdirSync(dir);
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^update .*users.*avatar_path/i.test(query))
      throw new Error('injected');
    return prepare(query);
  });
  await upload(await sharp(photo).webp().toBuffer()).expect(500);
  spy.mockRestore();
  expect(readdirSync(dir)).toEqual(files);
  await b.get(url).expect(200);
  insertValid(db, 'user_sanctions', { sanction_type: 'ban' });
  await b.get(url).expect(404);
  await a
    .patch(credentials)
    .set(headers)
    .send({ username: 'blocked' })
    .expect(401);
});
it('should_transfer_the_group_and_leave_other_members_intact_when_deleting', async () => {
  insertValid(db, 'conversations', { is_group: 1, name: 'Groupe' });
  insertValid(db, 'conversation_members', { user_id: 1 });
  insertValid(db, 'conversation_members');
  insertValid(db, 'messages', { body: null });
  const key = randomUUID() + '.webp';
  writeFileSync(
    join(dir, key),
    await sharp(await image())
      .webp()
      .toBuffer(),
  );
  insertValid(db, 'message_attachments', {
    file_path: key,
    file_format: 'webp',
  });
  insertValid(db, 'messages', { id: 2, author_id: 2, body: 'reste' });
  await a
    .post('/api/v1/posts')
    .set({ ...headers, 'Idempotency-Key': randomUUID() })
    .attach('file', await image(), 'photo.png')
    .expect(201);
  expect(readdirSync(dir)).toHaveLength(2);
  await remove().expect(204);
  expect(
    db.prepare('select created_by_id from conversations').pluck().get(),
  ).toBe(2);
  expect(
    db.prepare('select user_id from conversation_members').pluck().all(),
  ).toEqual([2]);
  expect(
    db.prepare('select body from messages order by id').pluck().all(),
  ).toEqual([null, 'reste']);
  expect(db.prepare('select * from message_attachments').all()).toEqual([]);
  expect(db.pragma('foreign_key_check')).toEqual([]);
  expect(readdirSync(dir)).toEqual([]);
});
it('should_allow_only_one_proof_when_changing_password_concurrently', async () => {
  const results = await Promise.all(
    [a, other].map((agent) =>
      agent
        .post(change)
        .set(headers)
        .send({ currentPassword: password, newPassword: randomUUID() }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([204, 401]);
});
it('should_limit_failed_proofs_when_attempts_repeat', async () => {
  for (let i = 0; i < 6; i++)
    await a.delete(base).set(headers).send({ password: 'invalid' }).expect(401);
  await other
    .delete(base)
    .set(headers)
    .send({ password: 'invalid' })
    .expect(429);
  await a.get(me).expect(200);
});
it('should_enforce_profile_error_codes_when_upload_is_invalid', async () => {
  const tooLarge = await upload(Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
  expect(tooLarge.body.code).toBe('FILE_TOO_LARGE');
  const extra = await upload(await image())
    .field('userId', '2')
    .expect(400);
  expect(extra.body.code).toBe('VALIDATION_ERROR');
  const csrf = await a.delete(avatar).set('Origin', origin).expect(403);
  expect(csrf.body.code).toBe('CSRF_REJECTED');
  const photo = await image();
  await upload(
    Buffer.concat([photo, Buffer.alloc(2 * 1024 * 1024 - photo.length)]),
  ).expect(200);
});

it('should_remove_a_lone_membership_when_the_account_is_closed', async () => {
  insertValid(db, 'conversations', { is_group: 1, name: 'Groupe' });
  insertValid(db, 'conversation_members', { user_id: 1 });
  await remove().expect(204);
  expect(db.prepare('select * from conversation_members').all()).toEqual([]);
});
it('should_serve_public_photos_and_accept_repeated_removal_when_authorized', async () => {
  await upload(Buffer.alloc(0)).expect(400);
  await upload(
    await sharp(await image())
      .gif()
      .toBuffer(),
  ).expect(415);
  await upload(await image()).expect(200);
  await request(app).get(url).expect(200);
  for (let n = 0; n < 2; n++) await a.delete(avatar).set(headers).expect(204);
  await request(app).get(url).expect(404);
});
it('should_abort_identity_changes_when_session_purge_fails', async () => {
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^delete from .*sessions/i.test(query)) throw new Error('injected');
    return prepare(query);
  });
  await a
    .patch(credentials)
    .set(headers)
    .send({ username: 'not_saved' })
    .expect(500);
  spy.mockRestore();
  expect((await a.get(me)).body.username).toBe('alice');
});
it('should_rollback_when_a_post_version_conflicts_during_deletion', async () => {
  insertValid(db, 'posts');
  const prepare = db.prepare.bind(db);
  let conflict = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^update .*posts.*caption/i.test(query)) {
      conflict = true;
      db.exec('update posts set version=version+1');
    }
    return prepare(query);
  });
  await remove().expect(500);
  spy.mockRestore();
  expect(conflict).toBe(true);
  expect((await a.get(me)).body.username).toBe('alice');
  expect(db.prepare('select deleted_at from posts').pluck().get()).toBeNull();
});

it('should_reject_the_upload_when_signature_detection_fails', async () => {
  const detector = vi
    .mocked(detection.fileTypeFromBuffer)
    .mockClear()
    .mockRejectedValueOnce(new Error('unreadable'));
  await upload(await image()).expect(415);
  expect(detector).toHaveBeenCalledOnce();
  expect(readdirSync(dir)).toEqual([]);
  expect((await a.get(me)).body.avatarUrl).toBeNull();
});

it('should_rate_limit_repeated_credential_probes', async () => {
  for (let i = 0; i < 6; i++)
    await a
      .patch(credentials)
      .set(headers)
      .send({ username: 'bob' })
      .expect(409);
  await a.patch(credentials).set(headers).send({ username: 'bob' }).expect(429);
  await a
    .post(change)
    .set(headers)
    .send({ currentPassword: 'wrong', newPassword: randomUUID() })
    .expect(401);
});
