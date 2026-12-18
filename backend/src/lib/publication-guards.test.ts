import { describe, expect, it, vi } from 'vitest';
import { authorizePublicationMutation } from './publication-guards.ts';

describe('Publication mutation guard', () => {
  it.each([
    [undefined, true],
    ['https://evil.example', true],
    ['https://app.example.evil.example', true],
    ['null', true],
    ['https://app.example', false],
  ])(
    'should_reject_mutation_when_origin_or_csrf_proof_is_invalid_%#',
    async (origin, isValid) => {
      const verifyCsrf = vi.fn(async () => isValid);
      await expect(
        authorizePublicationMutation({
          origin,
          allowedOrigins: ['https://app.example'],
          verifyCsrf,
        }),
      ).rejects.toMatchObject({ status: 403 });
      if (origin !== 'https://app.example')
        expect(verifyCsrf).not.toHaveBeenCalled();
    },
  );
  it('should_allow_mutation_when_origin_and_csrf_proof_are_valid', async () => {
    await expect(
      authorizePublicationMutation({
        origin: 'https://app.example',
        allowedOrigins: ['https://app.example'],
        verifyCsrf: async () => true,
      }),
    ).resolves.toBeUndefined();
  });
  it('should_fail_closed_when_csrf_verification_is_unavailable', async () => {
    await expect(
      authorizePublicationMutation({
        origin: 'https://app.example',
        allowedOrigins: ['https://app.example'],
        verifyCsrf: async () => {
          throw new Error('private');
        },
      }),
    ).rejects.toMatchObject({ status: 503 });
  });
});
