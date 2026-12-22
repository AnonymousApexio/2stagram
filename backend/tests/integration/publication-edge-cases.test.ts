import { Readable } from 'node:stream';
import { createServer } from 'node:http';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createPublicationService } from '../../src/services/publications.ts';
import { fixture, OWNER, POST_ID } from '../support/publication-fixture.ts';
import type { ProcessedMedia } from '../../src/services/publication-types.ts';
import type { PublicationRuntime } from '../../src/routes/publications.ts';

const HEADERS = {
  Origin: 'https://app.example',
  'Idempotency-Key': 'edge-1',
  'x-csrf-protection': 'test',
};
function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error('Promise not initialized');
  };
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
function setup() {
  const f = fixture();
  const runtime: PublicationRuntime = {
    dependencies: f.dependencies,
    resolveIdentity: async () => OWNER,
    verifyCsrf: async () => true,
    allowedOrigins: ['https://app.example'],
  };
  return { ...f, runtime, app: createApp({ publications: runtime }) };
}
describe('Publication HTTP limits and interruptions', () => {
  it('should_stream_full_image_when_author_requests_media', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app).get(`/api/v1/posts/${POST_ID}/media`);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/webp');
    expect(response.headers['content-length']).toBe('3');
    expect(response.headers['content-range']).toBeUndefined();
    expect(response.body).toEqual(Buffer.from('old'));
  });
  it.each([{ origins: ['*'] }, { origins: ['https://app.example/path'] }])(
    'should_refuse_startup_when_origins_are_not_explicit_and_canonical_%#',
    ({ origins }) => {
      const f = setup();
      f.runtime.allowedOrigins = origins;
      expect(() => createApp({ publications: f.runtime })).toThrow();
    },
  );
  it('should_share_service_when_cleanup_and_router_use_same_runtime', async () => {
    const f = setup();
    f.seed();
    f.runtime.service = createPublicationService(f.dependencies);
    const spy = vi.spyOn(f.runtime.service, 'detail');
    const response = await request(createApp({ publications: f.runtime })).get(
      `/api/v1/posts/${POST_ID}`,
    );
    expect(response.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it('should_reject_upload_when_declared_request_size_exceeds_budget', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .set('Content-Type', 'multipart/form-data; boundary=test')
      .send('--test--\r\n')
      .set('Content-Length', String(26 * 1024 * 1024 + 1));
    expect(response.status).toBe(413);
    expect(f.processMedia).not.toHaveBeenCalled();
  });
  it('should_reject_upload_when_actual_file_exceeds_limit', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', Buffer.alloc(25 * 1024 * 1024 + 1), 'large.png');
    expect(response.status).toBe(413);
    expect(f.posts.size).toBe(0);
  });
  it('should_reject_upload_when_boundary_is_missing', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .set('Content-Type', 'multipart/form-data')
      .send('broken');
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('INVALID_MULTIPART');
  });
  it('should_rate_limit_when_user_exceeds_upload_quota', async () => {
    const f = setup();
    for (let i = 0; i < 20; i++) {
      const response = await request(f.app)
        .post('/api/v1/posts')
        .set(HEADERS)
        .send({});
      expect(response.status).toBe(415);
    }
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .send({});
    expect(response.status).toBe(429);
    expect(response.body.code).toBe('RATE_LIMITED');
  });
  it('should_bound_memory_when_four_uploads_are_processing', async () => {
    const f = setup();
    const release = deferred<ProcessedMedia>();
    let started = 0;
    f.processMedia.mockImplementation(async () => {
      started++;
      return release.promise;
    });
    const pending = [0, 1, 2, 3].map((i) =>
      request(f.app)
        .post('/api/v1/posts')
        .set({ ...HEADERS, 'Idempotency-Key': `concurrent-${i}` })
        .attach('file', Buffer.from('data'), 'image.png')
        .then((r) => r),
    );
    try {
      await vi.waitFor(() => expect(started).toBe(4));
      const response = await request(f.app)
        .post('/api/v1/posts')
        .set(HEADERS)
        .attach('file', Buffer.from('data'), 'image.png');
      expect(response.status).toBe(503);
      expect(response.body.code).toBe('UPLOADS_BUSY');
    } finally {
      release.resolve({
        buffer: Buffer.from('safe'),
        mimeType: 'image/webp',
        extension: 'webp',
        width: 2,
        height: 2,
      });
      const results = await Promise.all(pending);
      expect(results.every((r) => r.status === 201)).toBe(true);
    }
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', Buffer.from('data'), 'image.png');
    expect(response.status).toBe(201);
  });
  it('should_compensate_write_when_client_disconnects_before_commit', async () => {
    const f = setup();
    const started = deferred<void>();
    f.storage.write.mockImplementation(async (key, bytes, signal) => {
      f.files.set(key, bytes);
      started.resolve();
      await new Promise<void>((resolve) =>
        signal?.addEventListener('abort', () => resolve(), { once: true }),
      );
    });
    const submission = request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', Buffer.from('data'), 'image.png');
    submission.end(() => {
      /* A disconnected client has no response to inspect. */
    });
    await started.promise;
    submission.abort();
    await vi.waitFor(() => expect(f.storage.remove).toHaveBeenCalledTimes(1));
    expect(f.files.size).toBe(0);
    expect(f.posts.size).toBe(0);
  });
});

it('should_dispose_the_unread_stream_when_the_client_is_gone_before_open_returns', async () => {
  const f = setup();
  f.seed();
  const stream = Readable.from([Buffer.from('old')]);
  const pipe = vi.spyOn(stream, 'pipe');
  const started = deferred<void>();
  const closed = deferred<void>();
  const server = createServer(f.app);
  server.prependListener('request', (_req, res) => {
    res.once('close', () => closed.resolve());
  });
  f.storage.open.mockImplementationOnce(async () => {
    started.resolve();
    await closed.promise;
    return stream;
  });
  const call = request(server).get(`/api/v1/posts/${POST_ID}/media`);
  try {
    call.end(() => {});
    await started.promise;
    call.abort();
    await closed.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(pipe).not.toHaveBeenCalled();
    expect(stream.destroyed).toBe(true);
  } finally {
    stream.destroy();
    server.closeAllConnections();
    server.close();
  }
});
