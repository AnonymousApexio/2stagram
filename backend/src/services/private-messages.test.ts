import { it, expect } from 'vitest';
it('should_mask_body_when_message_is_deleted', async () => {
  const { presentMessage } = await import('./private-messages.ts');
  const row = {
    messageId: 9,
    sentAt: '2026-12-19T13:00:00.000Z',
    authorId: 2,
    body: 'à bientôt 🌍',
  };
  expect(presentMessage({ ...row, deletedAt: row.sentAt }, 1)).toEqual({
    messageId: 9,
    sentAt: row.sentAt,
    mine: false,
    body: null,
    unavailable: true,
  });
  expect(presentMessage({ ...row, deletedAt: null }, 2)).toEqual({
    messageId: 9,
    sentAt: row.sentAt,
    mine: true,
    body: row.body,
    unavailable: false,
  });
});
