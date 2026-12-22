import { it, expect } from 'vitest';
it('should_advance_when_timestamps_tie', async () => {
  const { nextMessageTime } = await import('./message-write.ts');
  const at = '2026-12-20T20:00:00.000Z';
  expect(nextMessageTime(new Date(at), [at, at, null])).toBe(
    '2026-12-20T20:00:00.001Z',
  );
  expect(
    nextMessageTime(new Date(0), [null, at, '2026-12-20T20:00:00.002Z']),
  ).toBe('2026-12-20T20:00:00.003Z');
  expect(nextMessageTime(new Date(at), [null])).toBe(at);
});
