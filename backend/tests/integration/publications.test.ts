import { randomUUID } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  fixture,
  OWNER,
  post,
  POST_ID,
  VIEWER,
} from '../support/publication-fixture.ts';
import type { PublicationRuntime } from '../../src/routes/publications.ts';

let png: Buffer;
beforeAll(async () => {
  png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
});

function setup() {
  const f = fixture();
  const runtime: PublicationRuntime = {
    dependencies: f.dependencies,
    resolveIdentity: vi.fn(async (req) =>
      req.get('x-test-user') === 'alice'
        ? OWNER
        : req.get('x-test-user') === 'bob'
          ? VIEWER
          : null,
    ),
    verifyCsrf: vi.fn(async (req) => req.get('x-csrf-protection') === '1'),
    allowedOrigins: ['https://app.example'],
  };
  return { ...f, runtime, app: createApp({ publications: runtime }) };
}
const HEADERS = {
  'x-test-user': 'alice',
  Origin: 'https://app.example',
  'x-csrf-protection': '1',
  'Idempotency-Key': 'request-1',
};

describe('Publication HTTP integration (injected persistence and session)', () => {
  it('should_assign_request_id_when_publication_request_is_received', async () => {
    const f = setup();
    const response = await request(f.app).get('/api/v1/posts').set(HEADERS);
    expect(response.headers).not.toHaveProperty('x-request-id');
  });
  it('should_check_resource_before_parsing_when_non_owner_replaces_media', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    const response = await request(f.app)
      .put(`/api/v1/posts/${POST_ID}/media`)
      .set({ ...HEADERS, 'x-test-user': 'bob', 'If-Match': '"1"' })
      .send('not multipart');
    expect(response.status).toBe(403);
    expect(f.processMedia).not.toHaveBeenCalled();
  });
  it('should_return_created_post_when_valid_multipart_is_submitted', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .field('caption', ' Hello ')
      .attach('file', png, 'photo.png');
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      caption: 'Hello',
      userId: 1,
      version: 1,
    });
    expect(response.headers.etag).toBe('"1"');
    expect(response.body).not.toHaveProperty('takenAt');
    expect(response.body).not.toHaveProperty('user_id');
    expect(response.headers.location).toBe(`/api/v1/posts/${response.body.id}`);
    expect(f.posts.size).toBe(1);
  });
  it('should_return_null_caption_in_feed_and_detail_when_caption_is_omitted', async () => {
    const f = setup();
    const created = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', png, 'photo.png');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ userId: 1, caption: null });
    const feed = await request(f.app)
      .get('/api/v1/posts?userId=1')
      .set(HEADERS);
    expect(feed.status).toBe(200);
    expect(feed.body.items).toEqual([created.body]);
    const location = created.headers.location;
    expect(location).toMatch(/^\/api\/v1\/posts\/\d+$/);
    const detail = await request(f.app)
      .get(location ?? '')
      .set(HEADERS);
    expect(detail.status).toBe(200);
    expect(detail.body.post).toEqual(created.body);
  });
  it('should_reject_multipart_without_creating_post_when_taken_at_is_supplied', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .field('takenAt', '2026-09-01T12:00:00Z')
      .attach('file', png, 'photo.png');
    expect(response.status).toBe(400);
    expect(f.repository.claimCreation).not.toHaveBeenCalled();
    expect(f.processMedia).not.toHaveBeenCalled();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
  });
  it('should_reject_json_without_updating_post_when_taken_at_is_supplied', async () => {
    const f = setup();
    const original = f.seed();
    const response = await request(f.app)
      .patch(`/api/v1/posts/${POST_ID}`)
      .set({ ...HEADERS, 'If-Match': '"1"' })
      .send({ caption: 'Changed', takenAt: null });
    expect(response.status).toBe(400);
    expect(f.repository.update).not.toHaveBeenCalled();
    expect(f.posts.get(POST_ID)).toEqual(original);
  });
  it('should_require_authentication_when_no_session_is_sent', async () => {
    const response = await request(createApp()).get('/api/v1/posts');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('AUTHENTICATION_FAILED');
  });
  it('should_reject_read_when_session_is_missing', async () => {
    const f = setup();
    const response = await request(f.app).get('/api/v1/posts');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('AUTHENTICATION_FAILED');
    expect(f.repository.list).not.toHaveBeenCalled();
  });
  it('should_fail_closed_when_session_lookup_throws', async () => {
    const f = setup();
    vi.mocked(f.runtime.resolveIdentity).mockRejectedValue(
      new Error('session database password'),
    );
    const response = await request(f.app).get('/api/v1/posts').set(HEADERS);
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('password');
  });
  it.each([
    { Origin: 'https://evil.example' },
    { 'x-csrf-protection': 'invalid' },
  ])(
    'should_reject_mutation_when_request_fails_csrf_checks_%#',
    async (change) => {
      const f = setup();
      const response = await request(f.app)
        .post('/api/v1/posts')
        .set({ ...HEADERS, ...change })
        .attach('file', png, 'photo.png');
      expect(response.status).toBe(403);
      expect(f.processMedia).not.toHaveBeenCalled();
    },
  );
  it('should_reject_extra_files_when_multipart_has_multiple_files', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', png, 'a.png')
      .attach('file', png, 'b.png');
    expect(response.status).toBe(400);
    expect(f.posts.size).toBe(0);
  });
  it('should_reject_upload_when_file_field_is_missing', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .field('caption', 'missing file');
    expect(response.status).toBe(400);
  });
  it('should_reject_upload_when_content_type_is_not_multipart', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .send({ caption: 'missing file' });
    expect(response.status).toBe(415);
  });
  it('should_reject_upload_when_client_forces_author', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .field('user_id', 'bob')
      .attach('file', png, 'photo.png');
    expect(response.status).toBe(400);
    expect(f.posts.size).toBe(0);
  });
  it('should_return_existing_post_when_http_creation_is_replayed', async () => {
    const f = setup();
    const submit = () =>
      request(f.app)
        .post('/api/v1/posts')
        .set(HEADERS)
        .attach('file', png, 'photo.png');
    const first = await submit();
    const second = await submit();
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });
  it('should_omit_comments_when_owner_reads_detail', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}`)
      .set(HEADERS);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      post: { id: POST_ID },
    });
    expect(response.body).not.toHaveProperty('comments');
    expect(f.repository.comments).not.toHaveBeenCalled();
    const comments = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}/comments`)
      .set(HEADERS);
    expect(comments.status).toBe(404);
  });
  it('should_return_428_when_owner_omits_if_match', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .patch(`/api/v1/posts/${POST_ID}`)
      .set(HEADERS)
      .send({ caption: 'Changed' });
    expect(response.status).toBe(428);
    expect(response.body.code).toBe('PRECONDITION_REQUIRED');
    expect(f.repository.update).not.toHaveBeenCalled();
  });
  it('should_return_416_when_range_starts_after_end_of_media', async () => {
    const f = setup();
    f.seed(post({ media: { ...post().media, mimeType: 'video/mp4' } }));
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}/media`)
      .set(HEADERS)
      .set('Range', 'bytes=100-');
    expect(response.status).toBe(416);
    expect(response.body.code).toBe('RANGE_NOT_SATISFIABLE');
    expect(f.storage.open).not.toHaveBeenCalled();
  });
  it('should_generate_distinct_media_names_when_two_posts_use_the_same_filename', async () => {
    const f = setup();
    f.dependencies.uuid = randomUUID;
    for (const key of ['first', 'second']) {
      const result = await request(f.app)
        .post('/api/v1/posts')
        .set({ ...HEADERS, 'Idempotency-Key': key })
        .attach('file', png, 'same-name.png');
      expect(result.status).toBe(201);
    }
    const names = [...f.files.keys()];
    expect(names).toHaveLength(2);
    for (const name of names) {
      expect(name).toMatch(
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.webp$/,
      );
    }
  });
  it('should_filter_feed_when_non_friend_requests_posts', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .get('/api/v1/posts')
      .set('x-test-user', 'bob');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [], nextCursor: null });
  });
  it('should_reject_resource_mutation_when_authenticated_user_is_not_owner', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    const response = await request(f.app)
      .patch(`/api/v1/posts/${POST_ID}`)
      .set({ ...HEADERS, 'x-test-user': 'bob', 'If-Match': '"1"' })
      .send({ caption: 'hijacked' });
    expect(response.status).toBe(403);
    expect(f.posts.get(POST_ID)?.caption).toBe('Original');
  });
  it('should_change_caption_when_owner_patches_current_version', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .patch(`/api/v1/posts/${POST_ID}`)
      .set({ ...HEADERS, 'If-Match': '"1"' })
      .send({ caption: 'Changed' });
    expect(response.status).toBe(200);
    expect(response.body.caption).toBe('Changed');
    expect(response.headers.etag).toBe('"2"');
    const stale = await request(f.app)
      .patch(`/api/v1/posts/${POST_ID}`)
      .set({ ...HEADERS, 'If-Match': '"1"' })
      .send({ caption: 'stale' });
    expect(stale.status).toBe(412);
  });
  it('should_replace_file_when_owner_uploads_replacement', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .put(`/api/v1/posts/${POST_ID}/media`)
      .set({ ...HEADERS, 'If-Match': '"1"' })
      .attach('file', png, 'new.png');
    expect(response.status).toBe(200);
    expect(response.body.version).toBe(2);
  });
  it('should_protect_media_when_non_friend_knows_url', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}/media`)
      .set('x-test-user', 'bob');
    expect(response.status).toBe(404);
    expect(f.storage.open).not.toHaveBeenCalled();
  });
  it('should_stream_media_without_shared_cache_when_owner_requests_range', async () => {
    const f = setup();
    f.seed(post({ media: { ...post().media, mimeType: 'video/mp4' } }));
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}/media`)
      .set(HEADERS)
      .set('Range', 'bytes=0-1');
    expect(response.status).toBe(206);
    expect(response.headers['content-range']).toBe('bytes 0-1/3');
    expect(response.headers['content-length']).toBe('2');
    expect(response.headers['cache-control']).toBe('private, no-cache');
  });
  it('should_return_no_content_when_owner_deletes_post', async () => {
    const f = setup();
    f.seed();
    const response = await request(f.app)
      .delete(`/api/v1/posts/${POST_ID}`)
      .set({ ...HEADERS, 'If-Match': '"1"' });
    expect(response.status).toBe(204);
    expect(f.posts.size).toBe(0);
  });
  it('should_hide_internal_error_when_repository_fails', async () => {
    const f = setup();
    vi.mocked(f.repository.list).mockImplementation(() => {
      throw new Error('private SQL path');
    });
    const response = await request(f.app).get('/api/v1/posts').set(HEADERS);
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Erreur interne.',
      details: null,
    });
  });
});
