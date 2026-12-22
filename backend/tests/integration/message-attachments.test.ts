import { createPublicationRuntime } from '../../src/services/publication-runtime.ts';
import { createUserRepository } from '../../src/repositories/user-repository.ts';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MAX_MEDIA_BYTES } from '@2stagram/shared';
import { createApp } from '../../src/app.ts';
import { createTestDatabase, insertValid } from './database-helpers.ts';
const origin = 'http://localhost:5173',
  headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const base = '/api/v1/conversations',
  thread = base + '/1/messages',
  item = thread + '/1',
  url = item + '/attachment';
let runtime: ReturnType<typeof createPublicationRuntime>;
let db: ReturnType<typeof createTestDatabase>,
  app: ReturnType<typeof createApp>,
  dir: string,
  png: Buffer;
let a: ReturnType<typeof request.agent>, b: typeof a, c: typeof a;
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
  mkdirSync('test-results', { recursive: true });
  dir = mkdtempSync(join('test-results', 'attachments-'));
  runtime = createPublicationRuntime({
    database: db,
    users: createUserRepository(db),
    directory: dir,
    allowedOrigins: [origin],
  });
  app = createApp({
    database: db,
    allowedOrigin: origin,
    publications: runtime,
  });
  a = await member('alice');
  b = await member('bruno');
  c = await member('carla');
  png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: 'orange' },
  })
    .withMetadata()
    .png()
    .toBuffer();
  db.exec("update users set group_invite_policy='public'");
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  rmSync(dir, { force: true, recursive: true });
});
function files() {
  return readdirSync(dir);
}
function upload(client = a) {
  return client.post(thread).set(headers).attach('file', png, 'photo.png');
}
function direct() {
  return a.post(base).set(headers).send({ recipientId: 2 }).expect(201);
}
function clean() {
  expect(files()).toEqual([]);
  expect(db.prepare('select id from message_attachments').all()).toEqual([]);
  expect(db.prepare('select file_path from media_staging').all()).toEqual([]);
}
it('should_sanitize_and_revoke_when_sending_an_image', async () => {
  await direct();
  const sent = await upload().expect(201);
  const attachment = { url, mimeType: 'image/webp', size: expect.any(Number) };
  expect(sent.body).toEqual({
    id: 1,
    conversationId: 1,
    authorId: 1,
    sentAt: expect.any(String),
    body: null,
    attachment,
  });
  const media = await b
    .get(url)
    .expect(200)
    .expect('Cache-Control', /no-store/);
  expect(media.type).toBe('image/webp');
  expect(media.body.length).toBe(sent.body.attachment.size);
  expect((await sharp(media.body).metadata()).exif).toBeUndefined();
  const entry = {
    body: null,
    attachment,
    unavailable: false,
    isDeleted: false,
    isMasked: false,
    author: { id: 1, username: 'alice' },
  };
  expect((await b.get(thread)).body.items[0]).toMatchObject(entry);
  expect((await b.get(base)).body.items[0]).toMatchObject({
    unreadCount: 1,
    lastMessage: entry,
  });
  await b
    .post(base + '/1/read')
    .set(headers)
    .send({ lastMessageId: 1 })
    .expect(204);
  expect((await b.get(base)).body.items[0].unreadCount).toBe(0);
  await request(app).get(url).expect(401);
  await c.get(url).expect(404);
  await b.get(url + '?url=x').expect(400);
  await b.delete(item).set(headers).expect(403);
  insertValid(db, 'blocks', { blocker_id: 2, blocked_id: 1 });
  await a.get(url).expect(404);
  await b.get(url).set('Range', 'bytes=0-5').expect(404);
  db.exec('delete from blocks');
  await a.delete(item).set(headers).expect(204);
  await b.get(url).expect(404);
  expect((await b.get(thread)).body.items[0]).toMatchObject({
    isDeleted: true,
    body: null,
    attachment: null,
  });
  clean();
});
it('should_guard_before_processing_when_multipart_is_invalid', async () => {
  await direct();
  await request(app).post(thread).attach('file', png, 'p.png').expect(401);
  await upload().unset('X-CSRF-Protection').expect(403);
  await upload(c).expect(404);
  await upload().field('body', 'texte').expect(400);
  await upload().field('url', 'https://other.example').expect(400);
  await upload().attach('file', png, 'second.png').expect(400);
  await a
    .post(thread)
    .set(headers)
    .attach('file', Buffer.from('<svg></svg>'), 'fake.png')
    .expect(415);
  await a
    .post(thread)
    .set(headers)
    .attach('file', Buffer.alloc(MAX_MEDIA_BYTES + 1), 'too.png')
    .expect(413);
  await a.post(thread).set(headers).send({ attachment: { url } }).expect(400);
  expect(db.prepare('select id from messages').all()).toEqual([]);
  clean();
});
it('should_hide_the_file_when_group_access_changes', async () => {
  await a
    .post(base)
    .set(headers)
    .send({ name: 'groupe', memberIds: [2, 3] })
    .expect(201);
  await upload().expect(201);
  await b.get(url).expect(200);
  insertValid(db, 'blocks');
  await b.get(url).expect(404);
  expect((await b.get(thread)).body.items[0]).toMatchObject({
    isMasked: true,
    attachment: null,
    body: null,
  });
  await c.get(url).expect(200);
  await a
    .delete(base + '/1/members/3')
    .set(headers)
    .expect(204);
  await c.get(url).expect(404);
  await a
    .post(base + '/1/members')
    .set(headers)
    .send({ userId: 3 })
    .expect(201);
  await c.get(url).expect(404);
});
it('should_compensate_when_attachment_insert_fails', async () => {
  await direct();
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation((query) => {
    if (/^insert into .*message_attachments/i.test(query))
      throw new Error('injected');
    return prepare(query);
  });
  await upload().expect(500);
  spy.mockRestore();
  expect(db.prepare('select id from messages').all()).toEqual([]);
  clean();
  await upload().expect(201);
});

it('should_reject_empty_multipart_and_mismatched_paths', async () => {
  await direct();
  await a
    .post(thread)
    .set(headers)
    .set('Content-Type', 'multipart/form-data; boundary=none')
    .send('--none--\r\n')
    .expect(400);
  await a
    .post(thread)
    .set(headers)
    .attach('file', Buffer.alloc(0), 'empty.png')
    .expect(400);
  await upload().expect(201);
  await a.post(base).set(headers).send({ recipientId: 3 }).expect(201);
  await a.get(base + '/2/messages/1/attachment').expect(404);
  await b.get(url).set('Range', 'bytes=999999-').expect(416);
  await b.get(url).set('Range', 'bytes=0-4,9-20').expect(416);
  const partial = await b.get(url).set('Range', 'bytes=0-4').expect(206);
  expect(partial.body.length).toBe(5);
  expect(partial.headers['content-range']).toMatch(/^bytes 0-4\//);
  db.exec("update message_attachments set file_format='jpg'");
  await b.get(url).expect(404);
});
it('should_compensate_when_identity_changes_after_staging', async () => {
  await direct();
  const resolve = runtime.resolveIdentity;
  vi.spyOn(runtime, 'resolveIdentity')
    .mockImplementationOnce(resolve)
    .mockResolvedValueOnce({ id: '2', role: 'user' });
  await upload().expect(401);
  clean();
});
it('should_recheck_when_identity_changes_during_open', async () => {
  await direct();
  await upload().expect(201);
  const resolve = runtime.resolveIdentity;
  vi.spyOn(runtime, 'resolveIdentity')
    .mockImplementationOnce(resolve)
    .mockResolvedValueOnce({ id: '3', role: 'user' });
  await b.get(url).expect(404);
});
it('should_refuse_when_membership_is_revoked_during_processing', async () => {
  await a
    .post(base)
    .set(headers)
    .send({ name: 'groupe', memberIds: [2, 3] })
    .expect(201);
  const processFile = runtime.dependencies.processMedia;
  vi.spyOn(runtime.dependencies, 'processMedia').mockImplementationOnce(
    async (input) => {
      const output = await processFile(input);
      await a
        .delete(base + '/1/members/2')
        .set(headers)
        .expect(204);
      return output;
    },
  );
  await upload(b).expect(404);
  clean();
});
it('should_rollback_when_the_staging_record_is_lost', async () => {
  await direct();
  const write = runtime.dependencies.storage.write;
  vi.spyOn(runtime.dependencies.storage, 'write').mockImplementationOnce(
    async (...args) => {
      await write(...args);
      db.exec('delete from media_staging');
    },
  );
  await upload().expect(500);
  expect(db.prepare('select id from messages').all()).toEqual([]);
  clean();
});
it('should_keep_committed_media_when_retrying_cleanup', async () => {
  await direct();
  await upload().expect(201);
  const [key] = files();
  expect(key).toBeDefined();
  runtime.dependencies.repository.queueCleanup({
    key: key ?? '',
    notBefore: 0,
  });
  await runtime.service?.cleanup();
  await b.get(url).expect(200);
  await a.delete(item).set(headers).expect(204);
  clean();
});
it('should_persist_video_metadata_when_processing_returns_a_sanitized_mp4', async () => {
  await direct();
  // Isolate storage from the external ExifTool process in the unit-test environment.
  const buffer = Buffer.from('processed video fixture');
  vi.spyOn(runtime.dependencies, 'processMedia').mockResolvedValueOnce({
    buffer,
    mimeType: 'video/mp4',
    extension: 'mp4',
    width: null,
    height: null,
  });
  const result = await upload().expect(201);
  expect(result.body.attachment).toEqual({
    url,
    mimeType: 'video/mp4',
    size: buffer.length,
  });
  expect((await b.get(url).expect(200)).body).toEqual(buffer);
});
