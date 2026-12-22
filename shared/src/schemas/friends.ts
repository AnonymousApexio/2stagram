import { z } from 'zod';
import {
  memberSearchQuerySchema,
  memberSearchResponseSchema,
  profilePostsQuerySchema,
} from './profile.js';
import { postPathIdSchema } from './publications.js';
import { publicUserSchema } from './auth.js';

const id = publicUserSchema.shape.id;
export const friendParamsSchema = z.strictObject({ userId: postPathIdSchema });
export const sendFriendRequestSchema = z.strictObject({ recipientId: id });
export const sentFriendRequestSchema = sendFriendRequestSchema.extend({
  status: z.literal('pending'),
  requestedAt: z.iso.datetime(),
});
export const acceptedFriendSchema = z.strictObject({
  friendId: id,
  status: z.literal('accepted'),
});
export const friendListQuerySchema = memberSearchQuerySchema.omit({ q: true });
export const friendListSchema = memberSearchResponseSchema;
export const friendRequestsQuerySchema = profilePostsQuerySchema.extend({
  type: z.enum(['incoming', 'outgoing']).default('incoming'),
});
export const friendRequestsSchema = friendListSchema.extend({
  items: z.array(
    z.strictObject({
      userId: id,
      username: z.string(),
      avatarUrl: z.string().nullable(),
      requestedAt: z.iso.datetime(),
    }),
  ),
});
export type FriendListQuery = z.infer<typeof friendListQuerySchema>;
export type FriendRequestsQuery = z.infer<typeof friendRequestsQuerySchema>;
export type FriendList = z.infer<typeof friendListSchema>;
export type FriendRequests = z.infer<typeof friendRequestsSchema>;
export type SentFriendRequest = z.infer<typeof sentFriendRequestSchema>;
export type AcceptedFriend = z.infer<typeof acceptedFriendSchema>;
