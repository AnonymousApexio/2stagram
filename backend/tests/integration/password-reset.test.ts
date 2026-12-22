import { createPasswordReset } from '../../src/services/password-reset.ts';
import { createResetStore } from '../../src/repositories/password-reset.ts';
import { createPasswordHasher } from '../../src/services/password-hasher.ts';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { openDatabase, migrateDatabase } from '../../src/lib/database.ts';
import { insertValid } from './database-helpers.ts';
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const auth = '/api/v1/auth/',
  forgot = auth + 'forgot-password',
  reset = auth + 'reset-password',
  me = auth + 'me';
const email = 'alice@example.test',
  absent = 'other@example.test';
const neutral = {
  message:
    'Si un compte est associé à cette adresse, vous recevrez un lien de réinitialisation.',
};
type Payload = { email: string; token: string };
let db: ReturnType<typeof openDatabase>,
  app: ReturnType<typeof createApp>,
  dir: string,
  path: string,
  password: string,
  newPassword: string;
let mail: Payload[];
async function receive(payload: Payload) {
  mail.push(payload);
}
function start(sendResetEmail?: typeof receive) {
  app = createApp({ database: db, allowedOrigin: origin, sendResetEmail });
}
function post(url: string, body: object) {
  return request(app).post(url).set(headers).send(body);
}
function ask(address = email) {
  return post(forgot, { email: address });
}
function apply(token: string, address = email) {
  return post(reset, { email: address, token, newPassword });
}
function count() {
  return db.prepare('select count(*) from password_reset_tokens').pluck().get();
}
function login(value = password) {
  const agent = request.agent(app);
  return agent
    .post(auth + 'login')
    .set(headers)
    .send({ identifier: email, password: value })
    .expect(200)
    .then(() => agent);
}
async function issue() {
  const n = mail.length;
  await ask(' Alice@Example.test ').expect(200, neutral);
  await vi.waitFor(() => expect(mail.length).toBe(n + 1));
  return mail[n]!.token;
}
beforeEach(async () => {
  mkdirSync('test-results', { recursive: true });
  dir = mkdtempSync(join('test-results', 'reset-'));
  path = join(dir, 'test.sqlite');
  db = openDatabase(path);
  migrateDatabase(db);
  mail = [];
  password = randomUUID();
  newPassword = randomUUID();
  start(receive);
  await post(auth + 'register', { username: 'alice', email, password }).expect(
    201,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

it('should_fail_closed_when_transport_is_missing', async () => {
  start();
  for (const address of [email, absent]) await ask(address).expect(503);
  await apply(randomUUID()).expect(503);
  expect(count()).toBe(0);
});
it('should_validate_before_issuing_when_requests_are_unsafe', async () => {
  for (const url of [forgot, reset]) {
    await request(app)
      .post(url)
      .set('Origin', origin)
      .send({ email })
      .expect(403);
    await request(app)
      .post(url)
      .set({ ...headers, Origin: 'https://other.example' })
      .send({ email })
      .expect(403);
    await post(url, {}).expect(400);
    await post(url, { email, userId: 2 }).expect(400);
    await post(
      url + '?extra=1',
      url === forgot ? { email } : { email, newPassword, token: 'invalid' },
    ).expect(400);
  }
  await post(reset, { email, token: 'invalid', newPassword: 'short' }).expect(
    400,
  );
  expect(count()).toBe(0);
});
it('should_reply_without_waiting_when_delivery_stalls_or_rejects', async () => {
  let reject!: (error: Error) => void;
  const wait = new Promise<void>((_, fail) => {
    reject = fail;
  });
  start(async (payload) => {
    mail.push(payload);
    await wait;
  });
  await ask(absent).expect(200, neutral);
  expect(count()).toBe(0);
  await ask().timeout(1500).expect(200, neutral);
  await vi.waitFor(() => expect(mail.length).toBe(1));
  expect(count()).toBe(1);
  reject(new Error('delivery unavailable'));
  await vi.waitFor(() => expect(count()).toBe(0));
});
it('should_store_only_a_digest_and_expire_when_ten_minutes_elapse', async () => {
  const token = await issue();
  expect(mail[0]?.email).toBe(email);
  expect(/^[A-Za-z0-9_-]{43}$/.test(token)).toBe(true);
  expect(Buffer.from(token, 'base64url').length).toBe(32);
  const row = db
    .prepare(
      'select token_hash,created_at,expires_at from password_reset_tokens',
    )
    .get() as Record<string, string>;
  expect(
    row.token_hash === createHash('sha256').update(token).digest('hex'),
  ).toBe(true);
  expect(Date.parse(row.expires_at!) - Date.parse(row.created_at!)).toBe(
    600000,
  );
  db.prepare('update password_reset_tokens set expires_at=?').run(
    new Date().toISOString(),
  );
  await apply(token).expect(401);
});
it('should_revoke_all_sessions_and_rotate_when_restarting', async () => {
  const a = await login(),
    b = await login();
  await a.get(me).expect(200);
  await b.get(me).expect(200);
  expect(db.prepare('select count(*) from sessions').pluck().get()).toBe(2);
  const old = await issue(),
    token = await issue();
  expect(token === old).toBe(false);
  expect(count()).toBe(1);
  db.close();
  db = openDatabase(path);
  start(receive);
  const invalid = await apply(old).expect(401);
  for (const [value, address] of [
    [token, absent],
    ['wrong', email],
  ] as const) {
    const denied = await apply(value, address).expect(401);
    expect(denied.body).toEqual(invalid.body);
  }
  await apply(token, ' ALICE@example.test ').expect(204, '');
  expect(count()).toBe(0);
  expect(db.prepare('select count(*) from sessions').pluck().get()).toBe(0);
  expect(
    String(
      db.prepare('select password_hash from users').pluck().get(),
    ).startsWith('$argon2id$'),
  ).toBe(true);
  await apply(token).expect(401);
  await post(auth + 'login', { identifier: email, password }).expect(401);
  await login(newPassword);
  expect(a).not.toBe(b);
});
it('should_consume_once_when_two_requests_race', async () => {
  const a = await login(),
    b = await login(),
    token = await issue();
  const responses = await Promise.all([apply(token), apply(token)]);
  expect(responses.map((r) => r.status).sort()).toEqual([204, 401]);
  await a.get(me).expect(401);
  await b.get(me).expect(401);
});
it('should_restore_password_sessions_and_token_when_purge_fails', async () => {
  const a = await login(),
    token = await issue(),
    prepare = db.prepare.bind(db);
  let failed = false;
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^delete from .*sessions/i.test(query)) {
      failed = true;
      throw new Error('injected');
    }
    return prepare(query);
  });
  await apply(token).expect(500);
  spy.mockRestore();
  expect(failed).toBe(true);
  await a.get(me).expect(200);
  await login();
  await apply(token).expect(204);
});
it.each(['ban', 'delete'])(
  'should_refuse_existing_token_when_account_changes_%s',
  async (kind) => {
    const a = await login(),
      token = await issue();
    if (kind === 'ban') {
      insertValid(db, 'users', {
        id: 2,
        username: 'moderator',
        email: 'mod@example.test',
      });
      insertValid(db, 'user_sanctions', { sanction_type: 'ban' });
    } else
      await a
        .delete('/api/v1/profile')
        .set(headers)
        .send({ password })
        .expect(204);
    await apply(token).expect(401);
    await ask().expect(200, neutral);
    expect(mail.length).toBe(1);
  },
);
it('should_throttle_independently_when_addresses_are_unknown', async () => {
  for (let i = 0; i < 3; i++) await ask(absent).expect(200, neutral);
  await ask()
    .expect(429)
    .expect('Retry-After', /^[0-9]+$/);
  for (let i = 0; i < 6; i++) await apply(randomUUID()).expect(401);
  await apply(randomUUID())
    .expect(429)
    .expect('Retry-After', /^[0-9]+$/);
});
it('should_skip_delivery_when_rotated_or_banned_before_dispatch', async () => {
  const service = createPasswordReset(
    createResetStore(db),
    createPasswordHasher(),
    receive,
  );
  const stale = service.prepare(email);
  const pending = service.prepare(email);
  await stale();
  expect(mail.length).toBe(0);
  insertValid(db, 'users', {
    id: 2,
    username: 'moderator',
    email: 'mod@example.test',
  });
  insertValid(db, 'user_sanctions', { sanction_type: 'ban' });
  await pending();
  expect(mail.length).toBe(0);
});

it('should_keep_a_newer_request_when_first_delivery_fails_late', async () => {
  let reject!: (error: Error) => void;
  const gate = new Promise<void>((_, fail) => {
    reject = fail;
  });
  const service = createPasswordReset(
    createResetStore(db),
    createPasswordHasher(),
    async (payload) => {
      mail.push(payload);
      if (mail.length === 1) await gate;
    },
  );
  const pending = service.prepare(email)();
  await service.prepare(email)();
  reject(new Error('delivery failed'));
  await pending;
  await apply(mail[1]!.token).expect(204);
});

it('should_keep_other_members_signed_in_when_resetting_in_a_session', async () => {
  await post(auth + 'register', {
    username: 'bob',
    email: absent,
    password,
  }).expect(201);
  const other = request.agent(app);
  await other
    .post(auth + 'login')
    .set(headers)
    .send({ identifier: absent, password })
    .expect(200);
  const a = await login(),
    token = await issue();
  await a
    .post(reset)
    .set(headers)
    .send({ email, token, newPassword })
    .expect(204);
  await a.get(me).expect(401);
  await other.get(me).expect(200);
});
it('should_refuse_a_previously_marked_token_when_resetting', async () => {
  const token = await issue();
  db.prepare('update password_reset_tokens set used_at=?').run(
    new Date().toISOString(),
  );
  await apply(token).expect(401);
});

it('should_emit_only_a_generic_warning_when_delivery_and_cleanup_both_fail', async () => {
  const warning = vi
    .spyOn(process, 'emitWarning')
    .mockImplementation(() => undefined);
  start(async (payload) => {
    const prepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((query) => {
      if (/^delete from .*password_reset_tokens/i.test(query))
        throw new Error('injected');
      return prepare(query);
    });
    throw new Error(payload.token);
  });
  await ask().expect(200, neutral);
  await vi.waitFor(() => expect(warning.mock.calls.length).toBe(1));
  expect(warning.mock.calls[0]?.[0] === 'Reset cleanup unavailable.').toBe(
    true,
  );
});
