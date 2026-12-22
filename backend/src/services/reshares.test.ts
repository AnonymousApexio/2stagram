import { it, expect } from 'vitest';
import { parseReshare, checkChain } from './reshares.ts';
it('should_reject_input_when_source_is_invalid', () => {
  for (const id of [0, 1.5, '1.2'])
    expect(() => parseReshare(id, {}, 'key')).toThrow();
  for (const body of [
    undefined,
    null,
    { userId: 1 },
    { caption: null },
    { media: 'file' },
  ])
    expect(() => parseReshare('1', body, 'key')).toThrow();
  expect(parseReshare('1', {}, 'key')).toEqual({ source: 1, key: 'key' });
});
it('should_reject_self_when_actor_owns_intermediate_post', () => {
  const chain = [1, 2, 3].map((userId) => ({
    userId,
    visibility: 'public' as const,
  }));
  for (const actor of [1, 2, 3])
    expect(() => checkChain(actor, chain)).toThrowError(
      expect.objectContaining({ status: 403 }),
    );
});
