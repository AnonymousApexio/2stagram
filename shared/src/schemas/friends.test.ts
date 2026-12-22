import { it, expect } from 'vitest';
import {
  friendParamsSchema,
  friendListQuerySchema,
  friendRequestsQuerySchema,
  friendRequestsSchema,
  friendListSchema,
  sendFriendRequestSchema,
  sentFriendRequestSchema,
  acceptedFriendSchema,
} from '../index.js';

it('should_distinguish_when_parsing_relation_payloads', () => {
  expect(friendParamsSchema.parse({ userId: '3' })).toEqual({ userId: 3 });
  expect(sendFriendRequestSchema.safeParse({ recipientId: '3' }).success).toBe(
    false,
  );
  expect(friendListQuerySchema.parse({})).toEqual({ limit: 20 });
  expect(friendRequestsQuerySchema.parse({})).toEqual({
    limit: 20,
    type: 'incoming',
  });
  const requestedAt = '2026-12-19T16:50:00.000Z';
  const member = { username: 'test', avatarUrl: null };
  expect(
    friendListSchema.safeParse({
      items: [{ ...member, id: 3 }],
      nextCursor: null,
    }).success,
  ).toBe(true);
  expect(
    friendRequestsSchema.safeParse({
      items: [{ ...member, userId: 3, requestedAt }],
      nextCursor: null,
    }).success,
  ).toBe(true);
  expect(
    sentFriendRequestSchema.safeParse({
      recipientId: 3,
      status: 'pending',
      requestedAt,
    }).success,
  ).toBe(true);
  expect(
    acceptedFriendSchema.safeParse({ friendId: 3, status: 'accepted' }).success,
  ).toBe(true);
});
