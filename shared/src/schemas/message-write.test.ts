import { it, expect } from 'vitest';
import { sendMessageSchema, readMessagesSchema } from '../index.js';

it('should_validate_when_sending_text', () => {
  for (const body of ['é', 'Été 👋\nÀ demain', '😀'.repeat(5000)])
    expect(sendMessageSchema.parse({ body: ' ' + body + ' ' })).toEqual({
      body,
    });
  for (const body of [
    undefined,
    null,
    '',
    '  \n',
    'a\0b',
    '😀'.repeat(5001),
    123,
  ])
    expect(sendMessageSchema.safeParse({ body }).success).toBe(false);
  for (const key of ['authorId', 'recipientId', 'sentAt', 'attachment'])
    expect(
      sendMessageSchema.safeParse({ body: 'texte', [key]: 1 }).success,
    ).toBe(false);
  expect(readMessagesSchema.parse({})).toEqual({});
  for (const lastMessageId of [0, -1, '1', null, 2.1])
    expect(readMessagesSchema.safeParse({ lastMessageId }).success).toBe(false);
});
