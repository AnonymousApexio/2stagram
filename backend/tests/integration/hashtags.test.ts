import request from 'supertest';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createPublicationRepository } from '../../src/repositories/publication-repository.ts';
import { fixture, OWNER } from '../support/publication-fixture.ts';
import { createTestDatabase, insertTwoUsers } from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let app: ReturnType<typeof createApp>;
let f: ReturnType<typeof fixture>;
const base = '/api/v1/hashtags/';
const headers = { Origin: 'https://app.example', 'x-test': '1' };
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  f = fixture();
  const { repository, acceptedFriendIds } = createPublicationRepository(
    db,
    f.dependencies.now,
  );
  app = createApp({
    database: db,
    publications: {
      dependencies: {
        ...f.dependencies,
        repository,
        acceptedFriendIds: async (id) => acceptedFriendIds(id),
      },
      resolveIdentity: async (req) =>
        req.get('x-test') ? { ...OWNER, id: req.get('x-test') ?? '1' } : null,
      verifyCsrf: async () => true,
      allowedOrigins: [headers.Origin],
    },
  });
});
afterEach(() => db.close());
function read(path: string) {
  return request(app)
    .get(base + path)
    .set(headers);
}
function send(caption: string, user = 1, key = f.dependencies.uuid()) {
  const req = request(app)
    .post('/api/v1/posts')
    .set(headers)
    .set('x-test', String(user))
    .set('Idempotency-Key', key);
  if (caption) req.field('caption', caption);
  return req.attach('file', Buffer.from('fixture'), 'photo.png');
}
function links() {
  return db
    .prepare(
      'SELECT name FROM hashtags JOIN post_hashtags ON hashtags.id=hashtag_id ORDER BY name',
    )
    .pluck()
    .all();
}
function edit(version: number, caption: string | null) {
  return request(app)
    .patch('/api/v1/posts/1')
    .set(headers)
    .set('If-Match', '"' + version + '"')
    .send({ caption });
}
it('should_reject_when_query_is_invalid', async () => {
  await request(app)
    .get(base + 'search?q=x')
    .expect(401);
  for (const path of [
    'search',
    'search?q=',
    'search?q=%23',
    'search?q=' + 'a'.repeat(101),
    'search?q=x&limit=51',
  ])
    await read(path).expect(400);
});
it('should_match_literals_when_searching', async () => {
  await send('#photos #photo_album #Été').expect(201);
  await read('search')
    .query({ q: 'photo_' })
    .expect(200, { items: [{ name: 'photo_album' }] });
  await read('search').query({ q: '%' }).expect(200, { items: [] });
  await read('search')
    .query({ q: '#E\u0301T' })
    .expect(200, { items: [{ name: 'été' }] });
  await read('search?q=photo&limit=1').expect(200, {
    items: [{ name: 'photo_album' }],
  });
});
it('should_sync_tags_when_caption_changes', async () => {
  await send('').expect(201);
  expect(links()).toEqual([]);
  await edit(1, '#a #b').expect(200);
  expect(links()).toEqual(['a', 'b']);
  await edit(2, '#c').expect(200);
  expect(links()).toEqual(['c']);
  await edit(3, null).expect(200);
  expect(links()).toEqual([]);
  await edit(4, '#a').expect(200);
  expect(links()).toEqual(['a']);
  await request(app)
    .delete('/api/v1/posts/1')
    .set(headers)
    .set('If-Match', '"5"')
    .expect(204);
  expect(links()).toEqual([]);
});
it('should_keep_one_link_when_replaying_creation', async () => {
  const create = () => send('#été #ÉTÉ #b', 1, 'parallel');
  const results = await Promise.all([create(), create()]);
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect(results.every((r) => [200, 201, 409].includes(r.status))).toBe(true);
  await create().expect(200);
  expect(db.prepare('SELECT id FROM posts').all()).toHaveLength(1);
  expect(links()).toEqual(['b', 'été']);
});
it('should_rollback_when_link_write_fails', async () => {
  await send('#a').expect(201);
  db.exec(
    "CREATE TEMP TRIGGER fail_link BEFORE INSERT ON post_hashtags BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  await edit(1, '#b').expect(500);
  expect(db.prepare('SELECT caption, version FROM posts').get()).toEqual({
    caption: '#a',
    version: 1,
  });
  expect(links()).toEqual(['a']);
});

it('should_seek_the_name_index_when_searching_a_prefix', async () => {
  const prepare = vi.spyOn(db, 'prepare');
  await read('search?q=absent').expect(200, { items: [] });
  const sql = prepare.mock.calls.find(([query]) =>
    /select distinct .*from "hashtags"/i.test(query),
  )?.[0];
  prepare.mockRestore();
  if (!sql) throw new Error('Missing hashtag search query');
  const plan = db
    .prepare<unknown[], { detail: string }>('EXPLAIN QUERY PLAN ' + sql)
    .all(...Array.from(sql.matchAll(/\?/g), () => 1))
    .map((row) => row.detail);
  expect(plan).toContainEqual(
    expect.stringMatching(/SEARCH hashtags USING .*uq_hashtags_name .*name>/),
  );
});
