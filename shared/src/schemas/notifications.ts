import { z } from 'zod';
import { postIdSchema } from './publications.js';
import { publicUserSchema } from './auth.js';

const actor = z.strictObject({
  id: publicUserSchema.shape.id,
  username: publicUserSchema.shape.username,
});
const entry = z.strictObject({
  id: postIdSchema,
  isRead: z.boolean(),
  createdAt: z.iso.datetime(),
});
export const notificationSchema = z.discriminatedUnion('type', [
  entry.extend({
    type: z.enum([
      'like',
      'comment',
      'reply',
      'reshare',
      'friend_request',
      'friend_accepted',
    ]),
    actor: actor.nullable(),
    postId: postIdSchema.nullable(),
  }),
  entry.extend({
    type: z.literal('message'),
    actor: actor.nullable(),
    postId: z.null(),
    conversationId: postIdSchema.optional(),
  }),
  entry.extend({
    type: z.literal('moderation'),
    actor: z.null(),
    postId: z.null(),
  }),
]);
export const notificationPageSchema = z.strictObject({
  items: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
});
export const unreadCountSchema = z.strictObject({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationView = z.infer<typeof notificationSchema>;
