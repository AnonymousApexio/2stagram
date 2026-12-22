import { it, expect } from 'vitest';
import {
  createConversationSchema,
  renameConversationSchema,
  conversationMessageSchema,
} from '../index.js';
it('should_reject_ambiguous_or_invalid_conversations_when_parsing', () => {
  const group = { name: '🍃'.repeat(100), memberIds: [2] };
  expect(createConversationSchema.parse(group)).toEqual(group);
  expect(renameConversationSchema.parse({ name: '  a  ' })).toEqual({
    name: 'a',
  });
  for (const body of [
    {},
    { recipientId: 0 },
    { recipientId: 2, ...group },
    { ...group, memberIds: [] },
    { ...group, memberIds: [2, 2] },
    { ...group, name: ' ' },
    { ...group, name: group.name + 'a' },
    { ...group, name: 'a\0b' },
  ])
    expect(createConversationSchema.safeParse(body).success).toBe(false);
});
it('should_reject_content_when_message_is_masked', () => {
  const masked = {
    messageId: 1,
    sentAt: '2026-12-21T00:00:00.000Z',
    isMasked: true,
    isDeleted: false,
    mine: false,
    unavailable: true,
    body: null,
    author: null,
    attachment: null,
  };
  expect(conversationMessageSchema.parse(masked)).toEqual(masked);
  for (const field of [
    { body: 'x' },
    { author: { id: 1, username: 'foo' } },
    { attachment: 'url' },
    { unavailable: false },
  ])
    expect(
      conversationMessageSchema.safeParse({ ...masked, ...field }).success,
    ).toBe(false);
});
