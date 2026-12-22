import { it, expect } from 'vitest';
import {
  conversationSummarySchema,
  messageAttachmentSchema,
  sentMessageSchema,
  conversationMessageSchema,
  MAX_MEDIA_BYTES,
} from '../index.js';

it('should_reject_injected_urls_when_parsing_files', () => {
  const url = '/api/v1/conversations/1/messages/2/attachment';
  const good = { url, mimeType: 'image/webp', size: MAX_MEDIA_BYTES };
  expect(messageAttachmentSchema.parse(good)).toEqual(good);
  for (const value of [
    'https://other.example' + url,
    '/' + url,
    url + '?x',
    url + '#x',
    url + '\n',
    url + '/..',
    url.replace('/1/', '/0/'),
    url.replace('/2/', '/02/'),
    url.replace('/2/', '/9007199254740992/'),
  ])
    expect(
      messageAttachmentSchema.safeParse({ ...good, url: value }).success,
    ).toBe(false);
  for (const extra of [
    { size: 0 },
    { size: MAX_MEDIA_BYTES + 1 },
    { mimeType: 'image/svg+xml' },
    { filePath: 'x' },
  ])
    expect(
      messageAttachmentSchema.safeParse({ ...good, ...extra }).success,
    ).toBe(false);
  const sent = {
    id: 2,
    authorId: 3,
    conversationId: 1,
    body: null,
    sentAt: '2026-12-21T16:00:00.000Z',
    attachment: good,
  };
  expect(sentMessageSchema.parse(sent)).toEqual(sent);
  for (const change of [
    { id: 1 },
    { conversationId: 2 },
    { body: 'text' },
    { attachment: null },
  ])
    expect(sentMessageSchema.safeParse({ ...sent, ...change }).success).toBe(
      false,
    );
  const row = {
    messageId: 2,
    body: null,
    attachment: good,
    author: { id: 3, username: 'test' },
    mine: false,
    sentAt: sent.sentAt,
    isDeleted: false,
    isMasked: false,
    unavailable: false,
  };
  const chat = {
    id: 1,
    conversationId: 1,
    username: 'test',
    name: null,
    isGroup: false,
    createdById: 1,
    unreadCount: 1,
    members: [],
    lastMessage: row,
  };
  expect(conversationSummarySchema.parse(chat)).toEqual(chat);
  expect(
    conversationSummarySchema.safeParse({ ...chat, conversationId: 2 }).success,
  ).toBe(false);
  expect(
    conversationSummarySchema.safeParse({ ...chat, lastMessage: null }).success,
  ).toBe(true);
  expect(conversationMessageSchema.parse(row)).toEqual(row);
  for (const change of [
    { messageId: 3 },
    { attachment: null },
    { isDeleted: true },
    { isMasked: true },
  ])
    expect(
      conversationMessageSchema.safeParse({ ...row, ...change }).success,
    ).toBe(false);
});
