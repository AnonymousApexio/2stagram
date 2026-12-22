import { it, expect } from 'vitest';
import {
  notificationSchema,
  notificationPageSchema,
  unreadCountSchema,
} from '../index.js';

it('should_reject_private_fields_when_validating_notifications', () => {
  const entry = {
    id: 1,
    type: 'message',
    actor: { id: 2, username: 'test' },
    postId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    isRead: false,
  };
  expect(
    notificationPageSchema.parse({ items: [entry], nextCursor: null }).items,
  ).toEqual([entry]);
  for (const field of [
    { messageId: 1 },
    { reportId: 1 },
    { recipientId: 1 },
    { actor: { ...entry.actor, email: 'private' } },
    { type: 'unknown' },
    { type: 'moderation' },
    { type: 'moderation', actor: null, postId: 1 },
  ]) {
    expect(notificationSchema.safeParse({ ...entry, ...field }).success).toBe(
      false,
    );
  }
  expect(unreadCountSchema.safeParse({ unreadCount: -1 }).success).toBe(false);
});
