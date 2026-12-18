import { describe, expect, it, vi } from 'vitest';
import { createPublicationService } from './publications.ts';
import {
  FILE,
  fixture,
  NOW,
  OWNER,
  POST_ID,
  VIEWER,
} from '../../tests/support/publication-fixture.ts';

const CREATE = {
  actor: OWNER,
  input: {},
  file: FILE,
  idempotencyKey: 'request-1',
};
const TARGET = { actor: OWNER, postId: POST_ID, ifMatch: '"1"' };
function setup() {
  const f = fixture();
  return { ...f, service: createPublicationService(f.dependencies) };
}

describe('Publication replay and failures', () => {
  it('should_refuse_creation_when_reservation_is_lost_before_commit', async () => {
    const f = setup();
    vi.mocked(f.repository.completeCreation).mockReturnValue(false);
    await expect(f.service.create(CREATE)).rejects.toMatchObject({
      status: 409,
    });
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
  });
  it('should_preserve_original_error_when_claim_release_also_fails', async () => {
    const f = setup();
    const original = new Error('original write failure');
    f.storage.write.mockRejectedValue(original);
    vi.mocked(f.repository.releaseCreation).mockImplementation(() => {
      throw new Error('release failure');
    });
    await expect(f.service.create(CREATE)).rejects.toBe(original);
    expect(f.dependencies.reportError).toHaveBeenCalledWith({
      code: 'CREATION_RELEASE_PENDING',
      resourceId: [...f.claims.values()][0]?.token,
      error: { type: 'Error', code: 'UNEXPECTED_ERROR' },
    });
  });
  it('should_reject_delete_when_atomic_version_check_loses_race', async () => {
    const f = setup();
    const original = f.seed();
    vi.mocked(f.repository.delete).mockReturnValue(false);
    await expect(f.service.remove(TARGET)).rejects.toMatchObject({
      status: 412,
    });
    expect(f.posts.get(POST_ID)).toEqual(original);
    expect(f.storage.remove).not.toHaveBeenCalled();
  });
  it('should_keep_committed_deletion_when_error_reporter_also_fails', async () => {
    const f = setup();
    f.seed();
    f.storage.remove.mockRejectedValue(new Error('locked'));
    vi.mocked(f.dependencies.reportError).mockImplementation(() => {
      throw new Error('logger failure');
    });
    await expect(f.service.remove(TARGET)).resolves.toBeUndefined();
    expect(f.posts.size).toBe(0);
    expect(f.jobs.size).toBe(1);
  });
  it('should_preserve_existing_media_when_exclusive_write_reports_collision', async () => {
    const f = setup();
    f.storage.write.mockRejectedValue(
      Object.assign(new Error('collision'), { code: 'EEXIST' }),
    );
    await expect(f.service.create(CREATE)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(f.storage.remove).not.toHaveBeenCalled();
    expect(f.jobs.size).toBe(0);
  });
  it('should_return_existing_post_when_creation_is_replayed', async () => {
    const f = setup();
    const first = await f.service.create(CREATE);
    const second = await f.service.create(CREATE);
    expect(second).toEqual({ post: first.post, isReplayed: true });
    expect(f.posts.size).toBe(1);
    expect(f.storage.write).toHaveBeenCalledTimes(1);
  });
  it.each([
    { input: { caption: 'different' } },
    { file: { ...FILE, buffer: Buffer.from('different bytes') } },
  ])(
    'should_reject_replay_when_same_key_has_different_content_%#',
    async (change) => {
      const f = setup();
      const first = await f.service.create(CREATE);
      await expect(
        f.service.create({ ...CREATE, ...change }),
      ).rejects.toMatchObject({ status: 409 });
      expect(f.posts.size).toBe(1);
      expect(f.posts.has(first.post.id)).toBe(true);
    },
  );
  it('should_create_only_one_post_when_duplicate_submissions_are_concurrent', async () => {
    const f = setup();
    const results = await Promise.allSettled([
      f.service.create(CREATE),
      f.service.create(CREATE),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { status: 409 },
    });
    expect(f.posts.size).toBe(1);
    expect(f.storage.write).toHaveBeenCalledTimes(1);
    expect((await f.service.create(CREATE)).isReplayed).toBe(true);
  });
  it('should_isolate_idempotency_when_different_users_use_same_key', async () => {
    const f = setup();
    const first = await f.service.create(CREATE);
    const second = await f.service.create({ ...CREATE, actor: VIEWER });
    expect(second.post.id).not.toBe(first.post.id);
    expect(second.post.userId).toBe(Number(VIEWER.id));
  });
  it('should_expire_idempotency_record_when_retention_period_has_elapsed', async () => {
    const f = setup();
    const first = await f.service.create(CREATE);
    f.setNow(new Date(NOW.getTime() + 24 * 60 * 60 * 1000));
    const second = await f.service.create(CREATE);
    expect(second.post.id).not.toBe(first.post.id);
    expect(f.posts.size).toBe(2);
  });
  it('should_not_recreate_post_when_successful_creation_is_replayed_after_deletion', async () => {
    const f = setup();
    const first = await f.service.create(CREATE);
    await f.service.remove({ ...TARGET, postId: first.post.id });
    await expect(f.service.create(CREATE)).rejects.toMatchObject({
      status: 404,
    });
    expect(f.posts.size).toBe(0);
    expect(f.storage.write).toHaveBeenCalledTimes(1);
  });
  it('should_leave_no_post_when_image_processing_fails', async () => {
    const f = setup();
    f.processMedia.mockRejectedValue(new Error('codec failed'));
    await expect(f.service.create(CREATE)).rejects.toBeDefined();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
    expect(f.claims.size).toBe(0);
  });
  it('should_leave_no_post_when_media_storage_fails', async () => {
    const f = setup();
    f.storage.write.mockImplementation(async (key, buffer) => {
      f.files.set(key, buffer);
      throw new Error('partial write');
    });
    await expect(f.service.create(CREATE)).rejects.toBeDefined();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
    expect(f.claims.size).toBe(0);
  });
  it('should_remove_new_media_when_post_persistence_fails', async () => {
    const f = setup();
    vi.mocked(f.repository.completeCreation).mockImplementation(() => {
      throw new Error('SQL failure');
    });
    await expect(f.service.create(CREATE)).rejects.toBeDefined();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
    expect(f.storage.remove).toHaveBeenCalledTimes(1);
  });
  it.each(['throw', 'conflict'])(
    'should_preserve_old_media_when_replacement_cannot_be_committed_%s',
    async (mode) => {
      const f = setup();
      const original = f.seed();
      vi.mocked(f.repository.update).mockImplementation(() => {
        if (mode === 'throw') throw new Error('SQL failure');
        return false;
      });
      await expect(
        f.service.replace({ ...TARGET, file: FILE }),
      ).rejects.toBeDefined();
      expect(f.posts.get(POST_ID)).toEqual(original);
      expect([...f.files.keys()]).toEqual([original.media.key]);
    },
  );
  it('should_record_cleanup_retry_when_obsolete_file_cannot_be_removed', async () => {
    const f = setup();
    const original = f.seed();
    f.storage.remove.mockRejectedValue(new Error('locked'));
    expect(await f.service.replace({ ...TARGET, file: FILE })).toHaveProperty(
      'version',
      2,
    );
    expect(f.jobs.has(original.media.key)).toBe(true);
    expect(f.posts.get(POST_ID)?.media.key).not.toBe(original.media.key);
  });
  it('should_preserve_post_when_logical_deletion_fails', async () => {
    const f = setup();
    const original = f.seed();
    vi.mocked(f.repository.delete).mockImplementation(() => {
      throw new Error('SQL failure');
    });
    await expect(f.service.remove(TARGET)).rejects.toBeDefined();
    expect(f.posts.get(POST_ID)).toEqual(original);
    expect(f.files.has(original.media.key)).toBe(true);
    expect(f.storage.remove).not.toHaveBeenCalled();
  });
  it('should_keep_deleted_post_inaccessible_when_physical_cleanup_fails', async () => {
    const f = setup();
    const original = f.seed();
    f.storage.remove.mockRejectedValue(new Error('locked'));
    await f.service.remove(TARGET);
    await expect(f.service.readMedia(TARGET)).rejects.toMatchObject({
      status: 404,
    });
    expect(f.jobs.has(original.media.key)).toBe(true);
  });
  it('should_record_compensation_when_cleanup_after_failure_also_fails', async () => {
    const f = setup();
    vi.mocked(f.repository.completeCreation).mockImplementation(() => {
      throw new Error('SQL failure');
    });
    f.storage.remove.mockRejectedValue(new Error('locked'));
    await expect(f.service.create(CREATE)).rejects.toBeDefined();
    expect(f.posts.size).toBe(0);
    expect(f.jobs.size).toBe(1);
    expect([...f.jobs.keys()]).toEqual([...f.files.keys()]);
    expect(f.dependencies.reportError).toHaveBeenCalled();
  });
  it('should_allow_retry_when_creation_fails_before_commit', async () => {
    const f = setup();
    f.storage.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(f.service.create(CREATE)).rejects.toBeDefined();
    const result = await f.service.create(CREATE);
    expect(result.isReplayed).toBe(false);
    expect(f.posts.size).toBe(1);
  });
  it('should_return_committed_post_when_response_is_lost_after_commit', async () => {
    const f = setup();
    await f.service.create(CREATE);
    const result = await f.service.create(CREATE);
    expect(result.isReplayed).toBe(true);
    expect(f.repository.completeCreation).toHaveBeenCalledTimes(1);
  });
  it('should_clean_temporary_resources_when_upload_is_cancelled', async () => {
    const f = setup();
    const controller = new AbortController();
    f.storage.write.mockImplementation(async (key, data) => {
      f.files.set(key, data);
      controller.abort();
    });
    await expect(
      f.service.create({ ...CREATE, signal: controller.signal }),
    ).rejects.toBeDefined();
    expect(f.posts.size).toBe(0);
    expect(f.files.size).toBe(0);
    expect(f.claims.size).toBe(0);
  });
  it('should_finish_cleanup_when_retry_succeeds', async () => {
    const f = setup();
    f.seed();
    f.storage.remove.mockRejectedValueOnce(new Error('locked'));
    await f.service.remove(TARGET);
    expect(f.jobs.size).toBe(1);
    await f.service.cleanup();
    expect(f.jobs.size).toBe(0);
    expect(f.files.size).toBe(0);
  });
  it('should_preserve_live_media_when_cleanup_journal_contains_referenced_key', async () => {
    const f = setup();
    const original = f.seed();
    f.jobs.set(original.media.key, { key: original.media.key, notBefore: 0 });
    await f.service.cleanup();
    expect(f.files.has(original.media.key)).toBe(true);
    expect(f.storage.remove).not.toHaveBeenCalled();
  });
});

describe('Publication reservation during media processing', () => {
  it.each(['renewed', 'lost', 'unavailable'])(
    'should_protect_a_slow_upload_when_the_lease_is_%s',
    async (state) => {
      const f = fixture();
      const refresh = vi.fn<NonNullable<typeof f.repository.refreshCreation>>(
        (claim) => {
          if (state === 'unavailable') throw new Error('Database offline');
          return state === 'renewed' ? claim : undefined;
        },
      );
      f.repository.refreshCreation = refresh;
      const service = createPublicationService(f.dependencies);
      vi.useFakeTimers();
      try {
        const write = f.storage.write.getMockImplementation();
        if (!write) throw new Error('Missing fixture writer');
        f.storage.write.mockImplementationOnce(async (...args) => {
          await vi.advanceTimersByTimeAsync(10000);
          await write(...args);
        });
        const result = service.create(CREATE);
        if (state === 'renewed') {
          await expect(result).resolves.toMatchObject({ isReplayed: false });
          expect(f.posts.size).toBe(1);
        } else {
          if (state === 'lost')
            await expect(result).rejects.toMatchObject({
              status: 409,
              code: 'IDEMPOTENCY_CONFLICT',
            });
          else await expect(result).rejects.toThrow('Database offline');
          expect(f.posts.size).toBe(0);
          expect(f.files.size).toBe(0);
          expect(f.jobs.size).toBe(0);
        }
        expect(refresh).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
