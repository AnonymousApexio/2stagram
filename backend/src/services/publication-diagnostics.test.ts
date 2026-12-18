import { describe, expect, it, vi, afterEach } from 'vitest';
import { createPublicationService } from './publications.ts';
import {
  fixture,
  OWNER,
  POST_ID,
} from '../../tests/support/publication-fixture.ts';

afterEach(() => vi.restoreAllMocks());

describe('Publication cleanup diagnostics', () => {
  it('should_report_resource_and_safe_cause_when_media_cleanup_fails', async () => {
    const f = fixture();
    const original = f.seed();
    f.storage.remove.mockRejectedValueOnce(
      Object.assign(new Error('DO_NOT_LOG'), { code: 'EACCES' }),
    );
    await createPublicationService(f.dependencies).remove({
      actor: OWNER,
      postId: POST_ID,
      ifMatch: '"1"',
    });
    expect(f.dependencies.reportError).toHaveBeenCalledWith({
      code: 'MEDIA_CLEANUP_PENDING',
      resourceId: original.media.key,
      error: { type: 'Error', code: 'EACCES' },
    });
    expect(f.jobs.has(original.media.key)).toBe(true);
  });

  it('should_emit_safe_fallback_when_primary_error_reporter_fails', async () => {
    const f = fixture();
    f.seed();
    f.storage.remove.mockRejectedValueOnce(new Error('DO_NOT_LOG'));
    vi.mocked(f.dependencies.reportError).mockImplementation(() => {
      throw new Error('DO_NOT_LOG');
    });
    const fallback = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await createPublicationService(f.dependencies).remove({
      actor: OWNER,
      postId: POST_ID,
      ifMatch: '"1"',
    });
    expect(fallback).toHaveBeenCalledWith(
      expect.stringContaining('PUBLICATION_LOGGING_FAILED'),
    );
    expect(fallback).toHaveBeenCalledWith(
      expect.stringContaining('MEDIA_CLEANUP_PENDING'),
    );
    expect(JSON.stringify(fallback.mock.calls)).not.toContain('DO_NOT_LOG');
  });
});
