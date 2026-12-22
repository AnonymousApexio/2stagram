import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  fixture,
  OTHER_ID,
  OWNER,
  post,
  POST_ID,
  VIEWER,
} from '../support/publication-fixture.ts';
import { createPublicationSettingRouter } from '../../src/routes/publication-settings.ts';
import {
  createPublicationRouter,
  type PublicationRuntime,
} from '../../src/routes/publications.ts';

let png: Buffer;
beforeAll(async () => {
  png = await sharp({
    create: { width: 2, height: 2, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
});

const HEADERS = {
  'x-test-user': 'alice',
  Origin: 'https://app.example',
  'x-csrf-protection': '1',
  'Idempotency-Key': 'publication-setting-request',
};

function setup() {
  const f = fixture();
  const runtime: PublicationRuntime = {
    dependencies: f.dependencies,
    resolveIdentity: vi.fn(async (request) =>
      request.get('x-test-user') === 'alice'
        ? OWNER
        : request.get('x-test-user') === 'bob'
          ? VIEWER
          : null,
    ),
    verifyCsrf: vi.fn(
      async (request) => request.get('x-csrf-protection') === '1',
    ),
    allowedOrigins: ['https://app.example'],
  };
  return { ...f, runtime, app: createApp({ publications: runtime }) };
}

describe('Publication visibility setting HTTP integration', () => {
  it('should_default_publication_setting_to_public_when_user_has_no_saved_setting', async () => {
    const f = setup();
    const response = await request(f.app)
      .get('/api/v1/users/me/publication-settings')
      .set(HEADERS);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ postVisibility: 'public' });
  });
  it('should_return_setting_only_when_user_has_no_posts', async () => {
    const f = setup();
    const response = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ postVisibility: 'friends' });
  });
  it('should_preserve_stored_posts_when_account_setting_changes', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    f.seed(post({ id: OTHER_ID, visibility: 'public' }));
    const response = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ postVisibility: 'friends' });
    expect(f.posts.get(POST_ID)).toMatchObject({
      visibility: 'public',
      version: 1,
    });
    expect(f.posts.get(OTHER_ID)).toMatchObject({
      visibility: 'public',
      version: 1,
    });
  });
  it('should_not_change_posts_owned_by_another_user_when_setting_is_updated', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    const foreign = f.seed(
      post({ id: OTHER_ID, user_id: VIEWER.id, visibility: 'public' }),
    );
    const response = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(response.status).toBe(200);
    expect(f.posts.get(POST_ID)).toMatchObject({
      visibility: 'public',
      version: 1,
    });
    expect(f.posts.get(OTHER_ID)).toEqual(foreign);
  });
  it('should_apply_current_setting_to_new_post_when_visibility_is_not_sent', async () => {
    const f = setup();
    const setting = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(setting.status).toBe(200);
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', png, 'photo.png');
    expect(response.status).toBe(201);
    expect(response.body).not.toHaveProperty('visibility');
    expect(f.posts.get(response.body.id)?.visibility).toBe('friends');
  });
  it('should_reject_post_creation_when_client_supplies_visibility_field', async () => {
    const f = setup();
    const response = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .field('visibility', 'friends')
      .attach('file', png, 'photo.png');
    expect(response.status).toBe(400);
    expect(f.posts.size).toBe(0);
  });
  it('should_hide_all_previously_public_posts_when_user_switches_to_friends', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    const updated = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(updated.status).toBe(200);
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}/media`)
      .set('x-test-user', 'bob');
    expect(response.status).toBe(404);
    expect(f.storage.open).not.toHaveBeenCalled();
  });
  it('should_show_all_previously_private_posts_when_user_switches_to_public', async () => {
    const f = setup();
    f.seed();
    const updated = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'public' });
    expect(updated.status).toBe(200);
    const response = await request(f.app)
      .get(`/api/v1/posts/${POST_ID}`)
      .set('x-test-user', 'bob');
    expect(response.status).toBe(200);
  });
  it.each([undefined, null, '', 'private', 'PUBLIC', '<script>'])(
    'should_reject_setting_update_when_value_is_missing_empty_or_hostile_%#',
    async (visibility) => {
      const f = setup();
      f.seed(post({ visibility: 'public' }));
      const response = await request(f.app)
        .patch('/api/v1/users/me/publication-settings')
        .set(HEADERS)
        .send(visibility === undefined ? {} : { postVisibility: visibility });
      expect(response.status).toBe(400);
      expect(f.posts.get(POST_ID)?.visibility).toBe('public');
    },
  );
  it('should_reject_setting_update_when_user_is_not_authenticated', async () => {
    const f = setup();
    const response = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set({ Origin: 'https://app.example', 'x-csrf-protection': '1' })
      .send({ postVisibility: 'friends' });
    expect(response.status).toBe(401);
  });
  it('should_preserve_previous_setting_and_post_visibilities_when_setting_write_fails', async () => {
    const f = setup();
    const original = f.seed(post({ visibility: 'public' }));
    vi.mocked(f.repository.updatePublicationVisibility).mockImplementation(
      () => {
        throw new Error('SQLite transaction failed');
      },
    );
    const response = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(response.status).toBe(500);
    expect(f.publicationVisibility.get(OWNER.id)).toBeUndefined();
    expect(f.posts.get(POST_ID)).toEqual(original);
  });
  it('should_not_change_posts_again_when_setting_is_submitted_twice', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    const first = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    const second = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(first.body).toEqual({ postVisibility: 'friends' });
    expect(second.body).toEqual({ postVisibility: 'friends' });
    expect(f.posts.get(POST_ID)).toMatchObject({
      visibility: 'public',
      version: 1,
    });
  });
  it('should_not_duplicate_post_when_submission_is_replayed_after_global_visibility_change', async () => {
    const f = setup();
    const first = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', png, 'photo.png');
    expect(first.status).toBe(201);
    const updated = await request(f.app)
      .patch('/api/v1/users/me/publication-settings')
      .set(HEADERS)
      .send({ postVisibility: 'friends' });
    expect(updated.status).toBe(200);
    const replay = await request(f.app)
      .post('/api/v1/posts')
      .set(HEADERS)
      .attach('file', png, 'photo.png');
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(first.body.id);
    expect(replay.body).toEqual(first.body);
    expect(f.posts.size).toBe(1);
  });
});

it.each([
  ['/posts', createPublicationRouter],
  ['/me/publication-settings', createPublicationSettingRouter],
] as const)(
  'should_refuse_%s_when_runtime_is_missing',
  async (path, router) => {
    const app = express();
    app.use(router());
    await request(app).get(path).expect(503);
  },
);

it('should_reject_origins_with_a_path_before_serving_settings', () => {
  const { runtime } = setup();
  expect(() =>
    createPublicationSettingRouter({
      ...runtime,
      allowedOrigins: ['https://app.example/path'],
    }),
  ).toThrow('canonical origins');
});

it('should_refuse_settings_when_identity_lookup_fails', async () => {
  const { app, runtime } = setup();
  vi.mocked(runtime.resolveIdentity).mockRejectedValueOnce(
    new Error('database offline'),
  );
  const result = await request(app)
    .get('/api/v1/users/me/publication-settings')
    .expect(503);
  expect(result.body.code).toBe('SECURITY_UNAVAILABLE');
});

it('should_keep_feed_when_mounting_without_reaction_store', async () => {
  const { runtime } = setup();
  const app = express().use(createPublicationRouter(runtime));
  await request(app).get('/').set(HEADERS).expect(200);
});
