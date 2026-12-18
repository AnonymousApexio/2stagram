import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createPublicationHttpLogger } from '../../src/lib/publication-http-logger.ts';
import { createApp } from '../../src/app.ts';
import { fixture, OWNER, POST_ID } from '../support/publication-fixture.ts';
import { z } from 'zod';

const logSchema = z.object({
  level: z.number(),
  req: z.object({ id: z.uuid(), method: z.string() }),
  res: z.object({ statusCode: z.number() }),
  err: z.object({ type: z.string(), code: z.string() }).optional(),
});

function capturedApp() {
  const lines: string[] = [];
  const f = fixture();
  const resolveIdentity = vi.fn(async () => OWNER);
  const verifyCsrf = vi.fn(async () => true);
  const app = createApp({
    logDestination: {
      write: (line: string) => {
        lines.push(line);
      },
    },
    publications: {
      dependencies: f.dependencies,
      allowedOrigins: ['http://localhost'],
      resolveIdentity,
      verifyCsrf,
    },
  });
  return { ...f, app, lines, resolveIdentity, verifyCsrf };
}

describe('HTTP log redaction', () => {
  it.each(['resolveIdentity', 'verifyCsrf'] as const)(
    'should_keep_safe_security_cause_when_%s_fails',
    async (method) => {
      const f = capturedApp();
      f[method].mockRejectedValueOnce(
        Object.assign(new Error('DO_NOT_LOG'), { code: 'ECONNRESET' }),
      );
      const response = await request(f.app)
        .post('/api/v1/posts')
        .set('Origin', 'http://localhost');
      expect(response.status).toBe(503);
      expect(logSchema.parse(JSON.parse(f.lines[0] ?? '{}')).err?.code).toBe(
        'ECONNRESET',
      );
      expect(f.lines.join('')).not.toContain('DO_NOT_LOG');
    },
  );

  it('should_keep_safe_friendship_cause_when_permission_dependency_fails', async () => {
    const f = capturedApp();
    f.seed();
    f.resolveIdentity.mockResolvedValueOnce({ ...OWNER, id: 'bob' });
    vi.mocked(f.dependencies.acceptedFriendIds).mockRejectedValueOnce(
      Object.assign(new Error('DO_NOT_LOG'), { code: 'SQLITE_BUSY' }),
    );
    expect((await request(f.app).get(`/api/v1/posts/${POST_ID}`)).status).toBe(
      503,
    );
    expect(logSchema.parse(JSON.parse(f.lines[0] ?? '{}')).err?.code).toBe(
      'SQLITE_BUSY',
    );
  });

  it('should_exclude_thrown_values_when_failure_is_not_an_error', async () => {
    const f = capturedApp();
    f.repository.find = () => {
      throw 'DO_NOT_LOG';
    };
    expect((await request(f.app).get(`/api/v1/posts/${POST_ID}`)).status).toBe(
      500,
    );
    expect(logSchema.parse(JSON.parse(f.lines[0] ?? '{}')).err?.code).toBe(
      'UNEXPECTED_ERROR',
    );
    expect(f.lines.join('')).not.toContain('DO_NOT_LOG');
  });
  it('should_keep_correlation_private_when_requests_complete', async () => {
    const f = capturedApp();
    const first = await request(f.app)
      .get('/api/v1/posts/999')
      .set('X-Request-Id', 'untrusted');
    const second = await request(f.app).get('/api/v1/posts/999');
    const logs = f.lines.map((line) => logSchema.parse(JSON.parse(line)));
    expect(logs).toHaveLength(2);
    expect(logs[0]?.req.id).not.toEqual(logs[1]?.req.id);
    expect(logs.every((log) => log.level === 40)).toBe(true);
    expect(first.headers).not.toHaveProperty('x-request-id');
    expect(second.headers).not.toHaveProperty('x-request-id');
    expect(JSON.stringify(first.body)).not.toContain(logs[0]?.req.id);
  });

  it('should_record_safe_original_cause_when_storage_read_fails', async () => {
    const f = capturedApp();
    f.repository.find = () => {
      throw Object.assign(new TypeError('DO_NOT_LOG token and path'), {
        code: 'EIO',
      });
    };
    const response = await request(f.app).get(`/api/v1/posts/${POST_ID}`);
    expect(response.status).toBe(500);
    expect(f.lines).toHaveLength(1);
    expect(logSchema.parse(JSON.parse(f.lines[0] ?? '{}'))).toMatchObject({
      level: 50,
      err: { type: 'TypeError', code: 'EIO' },
      res: { statusCode: 500 },
    });
    expect(f.lines.join('')).not.toContain('DO_NOT_LOG');
    expect(JSON.stringify(response.body)).not.toContain('EIO');
  });

  it('should_log_success_at_info_when_a_visible_post_is_read', async () => {
    const f = capturedApp();
    f.seed();
    expect((await request(f.app).get(`/api/v1/posts/${POST_ID}`)).status).toBe(
      200,
    );
    expect(logSchema.parse(JSON.parse(f.lines[0] ?? '{}')).level).toBe(30);
  });
  it('should_exclude_sensitive_data_when_request_is_logged', async () => {
    const lines: string[] = [];
    const app = express();
    app.use(
      createPublicationHttpLogger({
        write: (line: string) => {
          lines.push(line);
        },
      }),
    );
    app.get('/test', (req, res) => res.status(200).end());
    const response = await request(app)
      .get('/test?secret=DO_NOT_LOG')
      .set('Cookie', 'sid=DO_NOT_LOG')
      .set('Authorization', 'Bearer DO_NOT_LOG')
      .set('X-CSRF-Token', 'DO_NOT_LOG');
    expect(response.status).toBe(200);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain('DO_NOT_LOG');
    expect(logSchema.parse(JSON.parse(lines[0] ?? '{}')).req.id).toMatch(
      /^[0-9a-f-]{36}$/,
    );
    expect(response.headers).not.toHaveProperty('x-request-id');
  });
});
