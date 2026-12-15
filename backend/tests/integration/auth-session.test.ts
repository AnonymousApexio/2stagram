import session from 'express-session';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.ts';
import { SqliteSessionStore } from '../../src/lib/session-store.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';

const dayMs = 86_400_000;
const origin = 'http://127.0.0.1:8080';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const user = {
  username: 'TestUser',
  email: 'testuser@example.test',
  password: 'a long test password',
};
const credentials = { identifier: user.username, password: user.password };
const base = '/api/v1/auth';
const databases: ReturnType<typeof createTestDatabase>[] = [];

function sessionCookie(response: request.Response) {
  const cookie = response.headers['set-cookie']?.[0]?.split(';')[0];
  if (!cookie) throw new Error('Missing session cookie');
  return cookie;
}

function setup(port = '8080') {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('LOCAL_WEB_PORT', port);
  vi.stubEnv('CORS_ORIGIN', undefined);
  vi.stubEnv('SESSION_SECRET', 'test-only-secret-for-local-compose');
  const database = createTestDatabase();
  databases.push(database);
  const app = createApp({ database });
  const agent = request.agent(app);
  const post = (path: string, from = origin) =>
    agent.post(base + path).set({ ...headers, Origin: from });
  return { app, agent, database, post };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  for (const db of databases.splice(0)) db.close();
});

describe('session lifecycle behind the local proxy', () => {
  it.each(['127.0.0.1', 'localhost'])(
    'should_keep_session_when_using_configured_loopback_port_on_%s',
    async (host) => {
      const { agent, post } = setup('8194');
      const from = 'http://' + host + ':8194';
      await post('/register', origin).send(user).expect(403);
      await post('/register', 'http://example.test:8194')
        .send(user)
        .expect(403);
      await post('/register', from).send(user).expect(201);
      const login = await post('/login', from).send(credentials).expect(200);
      expect(login.headers['set-cookie']?.[0]).toMatch(
        /^2stagram\.sid=.*HttpOnly.*SameSite=Lax/,
      );
      await agent.get(base + '/me').expect(200);
      await post('/logout', from).expect(204);
      await agent.get(base + '/me').expect(401);
    },
  );

  it('should_reject_the_previous_cookie_when_login_rotates_the_session', async () => {
    const { post, app } = setup();
    await post('/register').send(user).expect(201);
    const first = await post('/login').send(credentials).expect(200);
    const previous = sessionCookie(first);
    await post('/login').send(credentials).expect(200);
    await request(app)
      .get(base + '/me')
      .set('Cookie', previous)
      .expect(401);
  });

  it('should_stop_renewing_after_thirty_days_even_with_regular_use', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const { post, app } = setup();
    await post('/register').send(user).expect(201);
    const login = await post('/login').send(credentials).expect(200);
    const cookie = sessionCookie(login);
    for (const day of [6, 12, 18, 24, 29]) {
      vi.setSystemTime(start + day * dayMs);
      const me = await request(app)
        .get(base + '/me')
        .set('Cookie', cookie)
        .expect(200);
      const expiry = new Date(
        start + Math.min(day + 7, 30) * dayMs,
      ).toUTCString();
      expect(me.headers['set-cookie']?.[0]).toContain('Expires=' + expiry);
    }
    vi.setSystemTime(start + 30 * dayMs);
    await request(app)
      .get(base + '/me')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('should_remove_the_session_after_seven_days_of_inactivity', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { post, app, database } = setup();
    await post('/register').send(user).expect(201);
    const login = await post('/login').send(credentials).expect(200);
    const cookie = sessionCookie(login);
    vi.setSystemTime(Date.now() + 7 * dayMs);
    await request(app)
      .get(base + '/me')
      .set('Cookie', cookie)
      .expect(401);
    expect(
      database.prepare('SELECT count(*) FROM sessions').pluck().get(),
    ).toBe(0);
  });

  it.each([
    ['/login', 6],
    ['/register', 3],
  ] as const)(
    'should_limit_%s_per_forwarded_ip_for_ten_minutes',
    async (path, limit) => {
      const { post } = setup();
      const attempt = (ip: string) =>
        post(path).set('X-Forwarded-For', ip).send({});
      for (let i = 0; i < limit; i++) await attempt('192.0.2.1').expect(400);
      const limited = await attempt('192.0.2.1').expect(429);
      expect(Number(limited.headers['retry-after'])).toBeLessThanOrEqual(600);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(590);
      await attempt('192.0.2.2').expect(400);
    },
  );

  it('should_revoke_the_session_when_the_account_is_banned', async () => {
    const { app, post, database } = setup();
    await post('/register').send(user).expect(201);
    const cookie = sessionCookie(
      await post('/login').send(credentials).expect(200),
    );
    insertValid(database, 'users', {
      id: 2,
      username: 'moderator',
      email: 'mod@example.test',
      role: 'moderator',
    });
    insertValid(database, 'user_sanctions', {
      user_id: 1,
      moderator_id: 2,
      sanction_type: 'ban',
      reason: 'test',
    });
    await request(app)
      .get(base + '/me')
      .set('Cookie', cookie)
      .expect(401);
    expect(
      database.prepare('SELECT count(*) FROM sessions').pluck().get(),
    ).toBe(0);
  });

  it('should_fail_closed_when_the_local_port_or_session_secret_is_invalid', () => {
    expect(() => setup('8080.evil.test')).toThrow('LOCAL_WEB_PORT');
    vi.stubEnv('SESSION_SECRET', undefined);
    expect(() => createApp()).toThrow('SESSION_SECRET');
  });

  it('should_keep_secure_cookies_outside_local_compose', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LOCAL_WEB_PORT', undefined);
    vi.stubEnv('SESSION_SECRET', 'test-only-production-secret');
    const database = createTestDatabase();
    databases.push(database);
    const app = createApp({ database, allowedOrigin: 'https://example.test' });
    const httpsHeaders = { ...headers, Origin: 'https://example.test' };
    await request(app)
      .post(base + '/register')
      .set(httpsHeaders)
      .send(user)
      .expect(201);
    const login = await request(app)
      .post(base + '/login')
      .set(httpsHeaders)
      .send(credentials);
    expect(login.headers['set-cookie']).toBeUndefined();
  });

  it('should_return_a_server_error_when_logout_cannot_delete_the_session', async () => {
    const { post, database } = setup();
    await post('/register').send(user).expect(201);
    await post('/login').send(credentials).expect(200);
    database.exec(
      "CREATE TRIGGER fail_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(FAIL, 'test'); END",
    );
    const result = await post('/logout').expect(500);
    expect(result.body.code).toBe('INTERNAL_ERROR');
  });

  it('should_create_one_account_when_registration_is_submitted_twice', async () => {
    const { app, database } = setup();
    const register = () =>
      request(app)
        .post(base + '/register')
        .set(headers)
        .send(user);
    const results = await Promise.all([register(), register()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(database.prepare('SELECT count(*) FROM users').pluck().get()).toBe(
      1,
    );
  });

  it('should_not_replace_an_existing_session_when_rotation_fails', async () => {
    const { post, database } = setup();
    await post('/register').send(user).expect(201);
    await post('/login').send(credentials).expect(200);
    database.exec(
      "CREATE TRIGGER fail_rotation BEFORE DELETE ON sessions BEGIN SELECT RAISE(FAIL, 'test'); END",
    );
    const result = await post('/login').send(credentials).expect(500);
    expect(result.headers['set-cookie']).toBeUndefined();
    expect(
      database.prepare('SELECT count(*) FROM sessions').pluck().get(),
    ).toBe(1);
  });

  it('should_return_a_generic_error_when_user_creation_fails', async () => {
    const { post, database } = setup();
    database.exec(
      'CREATE TRIGGER fail_create BEFORE INSERT ON users BEGIN SELECT RAISE(IGNORE); END',
    );
    const result = await post('/register').send(user).expect(500);
    expect(result.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Erreur interne.',
      details: null,
    });
  });

  it('should_not_report_an_invalid_password_when_the_database_is_unavailable', async () => {
    const { agent, post, database } = setup();
    await post('/register').send(user).expect(201);
    await post('/login').send(credentials).expect(200);
    database.exec('ALTER TABLE users RENAME TO offline_users');
    const result = await agent.get(base + '/me').expect(500);
    expect(result.body.code).toBe('INTERNAL_ERROR');
  });

  it('should_discard_a_session_without_a_creation_time', async () => {
    const { post, database, agent } = setup();
    await post('/register').send(user).expect(201);
    await post('/login').send(credentials).expect(200);
    database.exec("UPDATE sessions SET data=json_remove(data,'$.createdAtMs')");
    await agent.get(base + '/me').expect(401);
  });

  it('should_report_sqlite_errors_when_reading_and_touching_sessions', () => {
    const { database } = setup();
    const store = new SqliteSessionStore(database);
    database.exec('DROP TABLE sessions');
    const onRead = vi.fn();
    const onTouch = vi.fn();
    store.get('missing', onRead);
    store.touch(
      'missing',
      { createdAtMs: Date.now(), cookie: new session.Cookie() },
      onTouch,
    );
    expect(onRead).toHaveBeenCalledWith(expect.any(Error));
    expect(onTouch).toHaveBeenCalledWith(expect.any(Error));
  });
});
