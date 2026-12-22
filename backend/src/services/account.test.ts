import { MAX_AVATAR_BYTES } from '@2stagram/shared';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { createAccountService } from './account.ts';

describe('createAccountService avatar limits', () => {
  it('should_forward_avatar_dimension_and_byte_limits_to_media_workflow', async () => {
    const buffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const storeMedia = vi.fn().mockResolvedValue({ key: 'avatar-key.webp' });
    const release = vi.fn();
    const service = createAccountService(
      {
        credentials: vi.fn(),
        current: vi.fn(),
        secure: vi.fn(),
        changeAvatar: vi
          .fn()
          .mockReturnValue({ username: 'alice', avatar: null }),
        avatar: vi.fn(),
      } as unknown as Parameters<typeof createAccountService>[0],
      {} as Parameters<typeof createAccountService>[1],
      {
        service: {
          mediaWorkflow: {
            store: storeMedia,
            release,
            compensate: vi.fn(),
            cleanupKey: vi.fn(),
          },
        },
      } as unknown as Parameters<typeof createAccountService>[2],
    );
    const controller = new AbortController();
    const result = await service.upload(
      { id: 1, sid: 'sid-1' },
      { buffer, originalName: 'avatar.png', claimedMimeType: 'image/png' },
      controller.signal,
    );
    expect(result).toEqual({ avatarUrl: '/api/v1/users/alice/avatar' });
    expect(storeMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        maxDimension: 512,
        maxBytes: MAX_AVATAR_BYTES,
      }),
      controller.signal,
    );
    expect(release).toHaveBeenCalledWith('avatar-key.webp');
  });
});
