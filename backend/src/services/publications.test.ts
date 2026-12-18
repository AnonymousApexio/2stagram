import { describe, expect, it, vi } from 'vitest';
import { createPublicationService } from './publications.ts';
import {
  FILE,
  fixture,
  NOW,
  OTHER_ID,
  OWNER,
  post,
  POST_ID,
  VIEWER,
} from '../../tests/support/publication-fixture.ts';

function setup() {
  const f = fixture();
  return { ...f, service: createPublicationService(f.dependencies) };
}
const CREATE = {
  actor: OWNER,
  input: { caption: ' Hello ' },
  file: FILE,
  idempotencyKey: 'request-1',
};
const TARGET = { actor: OWNER, postId: POST_ID, ifMatch: '"1"' };

describe('Publication lifecycle', () => {
  it('should_create_post_when_input_is_valid', async () => {
    const f = setup();
    const result = await f.service.create(CREATE);
    expect(result.isReplayed).toBe(false);
    expect(result.post).toMatchObject({
      userId: Number(OWNER.id),
      caption: 'Hello',
      publishedAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      version: 1,
    });
    expect(result.post).not.toHaveProperty('takenAt');
    expect(f.posts.get(result.post.id)).not.toHaveProperty('takenAt');
    expect(f.posts.size).toBe(1);
    expect(f.files.size).toBe(1);
    expect(f.jobs.size).toBe(0);
  });
  it('should_reject_creation_without_side_effects_when_taken_at_is_supplied', async () => {
    const f = setup();
    await expect(
      f.service.create({
        ...CREATE,
        input: { takenAt: '2026-09-01T00:00:00Z' },
      }),
    ).rejects.toMatchObject({ name: 'ZodError' });
    expect(f.repository.claimCreation).not.toHaveBeenCalled();
    expect(f.processMedia).not.toHaveBeenCalled();
    expect(f.storage.write).not.toHaveBeenCalled();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
  });
  it('should_update_selected_fields_when_owner_submits_valid_patch', async () => {
    const f = setup();
    f.seed();
    const result = await f.service.patch({
      ...TARGET,
      input: { caption: 'Changed' },
    });
    expect(result).toMatchObject({
      caption: 'Changed',
      version: 2,
      publishedAt: post().createdAt,
      updatedAt: NOW.toISOString(),
    });
    expect(result).not.toHaveProperty('takenAt');
    expect(f.storage.write).not.toHaveBeenCalled();
  });
  it('should_clear_caption_when_owner_submits_null', async () => {
    const f = setup();
    f.seed();
    expect(
      await f.service.patch({ ...TARGET, input: { caption: null } }),
    ).toMatchObject({ caption: null });
  });
  it('should_preserve_post_when_patch_contains_removed_taken_at', async () => {
    const f = setup();
    const original = f.seed();
    await expect(
      f.service.patch({
        ...TARGET,
        input: { caption: 'Changed', takenAt: null },
      }),
    ).rejects.toMatchObject({ name: 'ZodError' });
    expect(f.repository.update).not.toHaveBeenCalled();
    expect(f.posts.get(POST_ID)).toEqual(original);
    expect(f.storage.write).not.toHaveBeenCalled();
  });
  it('should_omit_taken_at_when_repository_returns_legacy_extra_property', async () => {
    const f = setup();
    const legacy = { ...post(), takenAt: '2026-01-01T00:00:00.000Z' };
    f.seed(legacy);
    const detail = await f.service.detail(TARGET);
    const page = await f.service.list({ actor: OWNER, query: {} });
    expect(detail.post).not.toHaveProperty('takenAt');
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty('takenAt');
  });
  it('should_replace_media_when_owner_supplies_valid_file_and_version', async () => {
    const f = setup();
    const original = f.seed();
    const result = await f.service.replace({ ...TARGET, file: FILE });
    expect(result.version).toBe(2);
    expect(f.posts.get(POST_ID)?.media.key).not.toBe(original.media.key);
    expect(f.files.has(original.media.key)).toBe(false);
    expect(f.files.size).toBe(1);
  });
  it.each([undefined, '"0"', 'W/"1"', '*', 'bad'])(
    'should_reject_mutation_when_expected_version_is_missing_or_stale_%#',
    async (ifMatch) => {
      const f = setup();
      f.seed();
      for (const operation of [
        () => f.service.patch({ ...TARGET, ifMatch, input: { caption: 'x' } }),
        () => f.service.replace({ ...TARGET, ifMatch, file: FILE }),
        () => f.service.remove({ ...TARGET, ifMatch }),
      ])
        await expect(operation()).rejects.toMatchObject({
          status: ifMatch === undefined ? 428 : ifMatch === '"0"' ? 412 : 400,
        });
      expect(f.posts.get(POST_ID)?.version).toBe(1);
      expect(f.storage.write).not.toHaveBeenCalled();
    },
  );
  it('should_allow_only_one_update_when_concurrent_mutations_share_version', async () => {
    const f = setup();
    f.seed();
    const results = await Promise.allSettled([
      f.service.patch({ ...TARGET, input: { caption: 'A' } }),
      f.service.patch({ ...TARGET, input: { caption: 'B' } }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(f.posts.get(POST_ID)?.version).toBe(2);
  });
  it('should_delete_post_when_owner_supplies_current_version', async () => {
    const f = setup();
    f.seed();
    await f.service.remove(TARGET);
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
    await expect(f.service.detail(TARGET)).rejects.toMatchObject({
      status: 404,
    });
    await expect(f.service.readMedia(TARGET)).rejects.toMatchObject({
      status: 404,
    });
  });
  it('should_avoid_repeated_side_effects_when_deletion_is_replayed', async () => {
    const f = setup();
    f.seed();
    await f.service.remove(TARGET);
    await expect(f.service.remove(TARGET)).rejects.toMatchObject({
      status: 404,
    });
    expect(f.storage.remove).toHaveBeenCalledTimes(1);
  });
});

describe('Publication access decisions', () => {
  it('should_reject_operation_when_authenticated_identity_is_missing', async () => {
    const f = setup();
    f.seed();
    const target = { ...TARGET, actor: null };
    const operations = [
      () => f.service.create({ ...CREATE, actor: null }),
      () => f.service.list({ actor: null, query: {} }),
      () => f.service.detail(target),
      () => f.service.listComments({ ...target, query: {} }),
      () => f.service.readMedia(target),
      () => f.service.patch({ ...target, input: { caption: 'x' } }),
      () => f.service.replace({ ...target, file: FILE }),
      () => f.service.remove(target),
    ];
    for (const operation of operations)
      await expect(operation()).rejects.toMatchObject({ status: 401 });
    expect(f.storage.write).not.toHaveBeenCalled();
  });
  it('should_allow_read_when_post_is_public_and_viewer_is_authenticated', async () => {
    const f = setup();
    f.seed(post({ visibility: 'public' }));
    expect(
      await f.service.detail({ actor: VIEWER, postId: POST_ID }),
    ).toHaveProperty('post.id', POST_ID);
  });
  it('should_allow_read_when_viewer_owns_friends_only_post', async () => {
    const f = setup();
    f.seed();
    expect(await f.service.detail(TARGET)).toHaveProperty('post.id', POST_ID);
  });
  it.each([OWNER.id, VIEWER.id])(
    'should_allow_read_when_viewer_is_an_accepted_friend_%s',
    async (user_id) => {
      const f = setup();
      f.seed(post({ user_id }));
      const actor = user_id === OWNER.id ? VIEWER : OWNER;
      f.friends.add(user_id);
      expect(await f.service.detail({ actor, postId: POST_ID })).toHaveProperty(
        'post.id',
        POST_ID,
      );
      expect(f.dependencies.acceptedFriendIds).toHaveBeenCalledWith(actor.id);
    },
  );
  it('should_hide_post_when_viewer_is_not_an_accepted_friend', async () => {
    const f = setup();
    f.seed();
    await expect(
      f.service.detail({ actor: VIEWER, postId: POST_ID }),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('should_apply_post_permissions_when_media_or_comments_are_requested', async () => {
    const f = setup();
    f.seed();
    await expect(
      f.service.readMedia({ actor: VIEWER, postId: POST_ID }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      f.service.listComments({ actor: VIEWER, postId: POST_ID, query: {} }),
    ).rejects.toMatchObject({ status: 404 });
    expect(f.storage.open).not.toHaveBeenCalled();
    expect(f.repository.comments).not.toHaveBeenCalled();
  });
  it('should_recheck_access_when_friendship_changes', async () => {
    const f = setup();
    f.seed();
    f.friends.add(OWNER.id);
    await f.service.detail({ actor: VIEWER, postId: POST_ID });
    f.friends.clear();
    await expect(
      f.service.detail({ actor: VIEWER, postId: POST_ID }),
    ).rejects.toMatchObject({ status: 404 });
  });
  it.each(['user', 'moderator', 'admin'] as const)(
    'should_reject_mutation_when_user_owns_a_different_post_%s',
    async (role) => {
      const f = setup();
      const original = f.seed(post({ visibility: 'public' }));
      f.seed(post({ id: OTHER_ID, user_id: VIEWER.id }));
      const target = { ...TARGET, actor: { ...VIEWER, role } };
      await expect(
        f.service.patch({ ...target, input: { caption: 'stolen' } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        f.service.replace({ ...target, file: FILE }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(f.service.remove(target)).rejects.toMatchObject({
        status: 403,
      });
      expect(f.posts.get(POST_ID)).toEqual(original);
      expect(f.processMedia).not.toHaveBeenCalled();
    },
  );
  it('should_fail_closed_when_identity_or_friendship_verification_fails', async () => {
    const f = setup();
    f.seed();
    vi.mocked(f.dependencies.acceptedFriendIds).mockRejectedValue(
      new Error('private connection string'),
    );
    await expect(
      f.service.detail({ actor: VIEWER, postId: POST_ID }),
    ).rejects.toMatchObject({ status: 503 });
    expect(f.storage.open).not.toHaveBeenCalled();
  });
});
