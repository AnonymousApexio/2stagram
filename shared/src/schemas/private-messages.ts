import { conversationPageSchema, messagePageSchema } from './conversations.js';
import { z } from 'zod';
import {
  commentQuerySchema,
  postIdSchema,
  postPathIdSchema,
} from './publications.js';
import { publicUserSchema } from './auth.js';

// Consumers only forward opaque strings. The server validates the signed request.
const nextCursor = z.string().min(1).max(256).nullable();
const cursor = z
  .string()
  .max(256)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
export const privatePageQuerySchema = commentQuerySchema.extend({
  cursor: cursor.optional(),
});
export const privateConversationParamsSchema = z.strictObject({
  conversationId: postPathIdSchema,
});
const legacyConversations = z.strictObject({
  items: z.array(
    z.strictObject({
      conversationId: postIdSchema,
      username: publicUserSchema.shape.username,
      unreadCount: z.number().int().nonnegative(),
    }),
  ),
  nextCursor,
});
const base = z.strictObject({
  messageId: postIdSchema,
  sentAt: z.iso.datetime(),
  mine: z.boolean(),
});
const legacyMessages = z.strictObject({
  items: z.array(
    z.discriminatedUnion('unavailable', [
      base.extend({ unavailable: z.literal(true), body: z.null() }),
      base.extend({ unavailable: z.literal(false), body: z.string() }),
    ]),
  ),
  nextCursor,
});
export const privateConversationPageSchema = z.union([
  conversationPageSchema,
  legacyConversations,
]);
export const privateMessagePageSchema = z.union([
  messagePageSchema,
  legacyMessages,
]);
export type PrivatePageQuery = z.infer<typeof privatePageQuerySchema>;
export type PrivateMessage = z.infer<
  typeof privateMessagePageSchema
>['items'][number];
