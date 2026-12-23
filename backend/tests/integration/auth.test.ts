import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';

const ORIGIN = 'http://localhost:5173';
const CSRF_HEADERS = {
  Origin: ORIGIN,
  'X-CSRF-Protection': '1',
};

const databases: ReturnType<typeof createTestDatabase>[] = [];

function createTestContext(overrides: { loginRateLimitMax?: number } = {}) {
  const database = createTestDatabase();
  databases.push(database);
  const app = createApp({
    database,
    allowedOrigin: ORIGIN,
    sessionSecret: 'test-secret-for-auth-integration',
    cookieSecure: false,
    loginRateLimitMax: overrides.loginRateLimitMax ?? 50,
    registerRateLimitMax: 50,
  });
  return { database, app };
}

afterEach(() => {
  while (databases.length > 0) {
    databases.pop()?.close();
  }
});

describe('HTTP /api/v1/auth', () => {
  it('should_register_account_with_session_and_reject_duplicates', async () => {
    const { app } = createTestContext();
    const payload = {
      username: 'AnaxAB',
      email: 'Anax@Example.com',
      password: 'un-mot-de-passe-de-quinze-caracteres-minimum',
      phone: '06 12 34 56 78',
    };

    const created = await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send(payload);

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      id: 1,
      username: 'AnaxAB',
      email: 'anax@example.com',
      role: 'user',
    });
    expect(created.headers['set-cookie']).toBeDefined();

    const duplicate = await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({
        username: 'anaxab',
        email: 'autre@example.com',
        password: 'un-mot-de-passe-de-quinze-caracteres-minimum',
      });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      code: 'IDENTITY_UNAVAILABLE',
      message: 'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.',
      details: null,
    });
  });

  it('should_login_persist_session_for_me_and_logout_cleanly', async () => {
    const { app } = createTestContext();
    const agent = request.agent(app);

    await agent
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({
        username: 'AnaxAB',
        email: 'anax@example.com',
        password: 'mot-de-passe-tres-securise-12345',
      })
      .expect(201);

    const afterRegister = await agent.get('/api/v1/auth/me');
    expect(afterRegister.status).toBe(200);
    expect(afterRegister.body).toEqual({
      id: 1,
      username: 'AnaxAB',
      email: 'anax@example.com',
      role: 'user',
    });

    await agent.post('/api/v1/auth/logout').set(CSRF_HEADERS).expect(204);

    const beforeLogin = await agent.get('/api/v1/auth/me');
    expect(beforeLogin.status).toBe(401);
    expect(beforeLogin.body.code).toBe('AUTHENTICATION_FAILED');

    const loginResponse = await agent
      .post('/api/v1/auth/login')
      .set(CSRF_HEADERS)
      .send({
        identifier: 'anax@example.com',
        password: 'mot-de-passe-tres-securise-12345',
      });

    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body).toEqual({
      id: 1,
      username: 'AnaxAB',
      email: 'anax@example.com',
      role: 'user',
    });

    const meResponse = await agent.get('/api/v1/auth/me');
    expect(meResponse.status).toBe(200);
    expect(meResponse.body).toEqual({
      id: 1,
      username: 'AnaxAB',
      email: 'anax@example.com',
      role: 'user',
    });

    const logoutResponse = await agent
      .post('/api/v1/auth/logout')
      .set(CSRF_HEADERS);
    expect(logoutResponse.status).toBe(204);

    const afterLogout = await agent.get('/api/v1/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('should_reject_missing_csrf_headers_and_invalid_payloads', async () => {
    const { app } = createTestContext();

    const noCsrf = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'anax', password: 'secret' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_REJECTED');

    const invalidBody = await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({ username: 'ab', email: 'bad', password: 'short' });
    expect(invalidBody.status).toBe(400);
    expect(invalidBody.body.code).toBe('VALIDATION_ERROR');

    const unexpectedQuery = await request(app).get(
      '/api/v1/auth/me?debug=true',
    );
    expect(unexpectedQuery.status).toBe(400);
    expect(unexpectedQuery.body.code).toBe('VALIDATION_ERROR');
  });

  it('should_reject_banned_user_and_rate_limit_excessive_login_attempts', async () => {
    const { app, database } = createTestContext({ loginRateLimitMax: 2 });

    await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({
        username: 'AnaxAB',
        email: 'anax@example.com',
        password: 'mot-de-passe-tres-securise-12345',
      })
      .expect(201);

    insertValid(database, 'users', {
      id: 2,
      username: 'moderator',
      email: 'moderator@example.com',
      role: 'moderator',
    });
    insertValid(database, 'user_sanctions', {
      user_id: 1,
      moderator_id: 2,
      sanction_type: 'ban',
      reason: 'compte suspendu',
    });

    const bannedLogin = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADERS)
      .send({
        identifier: 'AnaxAB',
        password: 'mot-de-passe-tres-securise-12345',
      });
    expect(bannedLogin.status).toBe(401);
    expect(bannedLogin.body).toEqual({
      code: 'AUTHENTICATION_FAILED',
      message: 'Identifiant ou mot de passe incorrect.',
      details: null,
    });

    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADERS)
      .send({ identifier: 'AnaxAB', password: 'mauvais-mot-de-passe' })
      .expect(401);
    expect(bannedLogin.body).toEqual(wrong.body);

    const rateLimited = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADERS)
      .send({ identifier: 'AnaxAB', password: 'mauvais-mot-de-passe' });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.code).toBe('RATE_LIMITED');
    expect(rateLimited.headers['retry-after']).toBeDefined();
  });

  it.each(['register', 'login', 'logout', 'me'])(
    'should_refuse_unexpected_query_on_%s',
    async (route) => {
      const { app } = createTestContext();
      const path = '/api/v1/auth/' + route + '?extra=1';
      const result = await (
        route === 'me'
          ? request(app).get(path)
          : request(app).post(path).set(CSRF_HEADERS)
      ).expect(400);
      expect(result.body.code).toBe('VALIDATION_ERROR');
    },
  );

  it('should_reject_unknown_fields_at_logout', async () => {
    const { app } = createTestContext();
    const result = await request(app)
      .post('/api/v1/auth/logout')
      .set(CSRF_HEADERS)
      .send({ extra: true })
      .expect(400);
    expect(result.body.code).toBe('VALIDATION_ERROR');
  });

  it('should_not_issue_a_cookie_when_session_storage_fails', async () => {
    const { app, database } = createTestContext();
    const password = 'test password long enough';
    await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({ username: 'Test', email: 'test@example.com', password })
      .expect(201);
    database.exec('DELETE FROM sessions');
    database.exec(
      "CREATE TRIGGER fail_save BEFORE INSERT ON sessions BEGIN SELECT RAISE(FAIL, 'test'); END",
    );
    const result = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADERS)
      .send({ identifier: 'Test', password })
      .expect(500);
    expect(result.body.code).toBe('INTERNAL_ERROR');
    expect(result.headers['set-cookie']).toBeUndefined();
    expect(
      database.prepare('SELECT count(*) FROM sessions').pluck().get(),
    ).toBe(0);
  });

  it('should_omit_raw_input_values_from_validation_error_details', async () => {
    const { app } = createTestContext();
    const rawPhone = '000-not-a-phone';
    const result = await request(app)
      .post('/api/v1/auth/register')
      .set(CSRF_HEADERS)
      .send({
        username: 'ValidUser',
        email: 'valid@example.com',
        password: 'un-mot-de-passe-de-quinze-caracteres-minimum',
        phone: rawPhone,
      })
      .expect(400);
    expect(result.body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(result.body)).not.toContain(rawPhone);
  });
});
