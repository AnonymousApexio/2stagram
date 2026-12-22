import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, it, expect } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createTestDatabase } from './database-helpers.ts';
import { createApp } from '../../src/app.ts';

const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const posts = '/api/v1/posts';
const changes = {
  rotation: 90,
  preset: 'mono',
  brightness: 0,
  contrast: 0,
  saturation: 0,
  crop: { x: 0, y: 0, width: 50, height: 100 },
};
let db: ReturnType<typeof createTestDatabase>,
  client: ReturnType<typeof request.agent>,
  dir: string,
  image: Buffer;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'two-editor-'));
  db = createTestDatabase();
  const app = createApp({
    database: db,
    allowedOrigin: origin,
    mediaDirectory: dir,
  });
  client = request.agent(app);
  const password = randomUUID();
  await client
    .post('/api/v1/auth/register')
    .set(headers)
    .send({ username: 'alice', email: 'alice@example.test', password })
    .expect(201);
  await client
    .post('/api/v1/auth/login')
    .set(headers)
    .send({ identifier: 'alice', password })
    .expect(200);
  image = await sharp({
    create: { width: 160, height: 80, channels: 3, background: '#c03821' },
  })
    .png()
    .toBuffer();
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
function send(input: unknown) {
  return client
    .post(posts)
    .set(headers)
    .set('Idempotency-Key', 'editing')
    .field('edits', JSON.stringify(input))
    .attach('file', image, 'photo.png');
}
it('should_process_pixels_once_when_replaying_a_photo_edit', async () => {
  const initial = await send(changes).expect(201);
  expect(initial.body.media).toMatchObject({ width: 40, height: 160 });
  const media = await client.get(initial.body.media.url).expect(200);
  const { data, info } = await sharp(media.body)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ width: 40, height: 160 });
  expect(Math.abs(Number(data[0]) - Number(data[2]))).toBeLessThan(4);
  expect((await send(changes).expect(200)).body.id).toBe(initial.body.id);
  await send({ ...changes, preset: 'warm' }).expect(409);
  const replace = () =>
    client
      .put(initial.body.media.url)
      .set(headers)
      .set('If-Match', '"1"')
      .field(
        'edits',
        JSON.stringify({ ...changes, rotation: 0, preset: 'sepia' }),
      )
      .attach('file', image, 'new.png');
  const updated = await replace().expect(200);
  expect(updated.body).toMatchObject({
    version: 2,
    media: { width: 80, height: 80 },
  });
  await replace().expect(412);
});
it('should_reject_untrusted_or_out_of_bounds_edits_before_creating_a_post', async () => {
  for (const bad of [
    { rotation: 45 },
    { preset: 'blur(90px)' },
    { crop: { x: 10, y: 2, width: 96, height: 2 } },
    { brightness: 101 },
    { contrast: -101 },
    { saturation: 1.5 },
    { extra: 1 },
  ]) {
    await send({ ...changes, ...bad }).expect(400);
  }
  await client
    .post(posts)
    .set(headers)
    .set('Idempotency-Key', 'bad')
    .field('edits', '{')
    .attach('file', image, 'image.png')
    .expect(400);
  expect(db.prepare('select count(*) from posts').pluck().get()).toBe(0);
});

it.each(['original', 'cool', 'warm', 'vivid'] as const)(
  'should_preserve_alpha_when_applying_%s',
  async (preset) => {
    image = await sharp({
      create: {
        width: 11,
        height: 8,
        channels: 4,
        background: { r: 120, g: 82, b: 123, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const response = await send({
      ...changes,
      crop: undefined,
      contrast: -12,
      saturation: 26,
      rotation: 270,
      preset,
    }).expect(201);
    const file = await client.get(response.body.media.url).expect(200);
    const { data, info } = await sharp(file.body)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 8, height: 11, channels: 4 });
    expect(data[3]).toBe(128);
  },
);
