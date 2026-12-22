import { messageAttachmentSchema } from './message-write.js';
import { z } from 'zod';
import { postIdSchema as id } from './publications.js';
import { publicUserSchema } from './auth.js';

const username = publicUserSchema.shape.username;
const date = z.iso.datetime();
const name = z
  .string()
  .trim()
  .min(1)
  .refine((v) => !v.includes('\0') && [...v].length <= 100)
  .meta({ maxLength: 100 });
export const renameConversationSchema = z.strictObject({ name });
export const createConversationSchema = z.union([
  z.strictObject({ recipientId: id }),
  renameConversationSchema.extend({
    memberIds: z
      .array(id)
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]);
export const conversationCreatedSchema = z.strictObject({
  id,
  name: name.nullable(),
  isGroup: z.boolean(),
  createdAt: date,
});
export const renamedConversationSchema = z.strictObject({
  id,
  name,
  updatedAt: date,
});
export const addMemberSchema = z.strictObject({ userId: id });
export const addedMemberSchema = addMemberSchema.extend({
  conversationId: id,
  addedAt: date,
});
export const conversationMemberSchema = addMemberSchema.extend({
  username: username.nullable(),
  addedAt: date,
});
const base = z.strictObject({
  messageId: id,
  mine: z.boolean(),
  sentAt: date,
  attachment: z.null(),
});
export const conversationMessageSchema = z
  .discriminatedUnion('unavailable', [
    base.extend({
      unavailable: z.literal(true),
      isDeleted: z.boolean(),
      isMasked: z.boolean(),
      author: z.null(),
      body: z.null(),
    }),
    base.extend({
      unavailable: z.literal(false),
      isDeleted: z.literal(false),
      isMasked: z.literal(false),
      author: z.strictObject({ id, username }),
      body: z.string().nullable(),
      attachment: messageAttachmentSchema.nullable(),
    }),
  ])
  .refine(
    (row) =>
      row.unavailable ||
      (row.attachment === null
        ? row.body !== null
        : row.attachment.url.endsWith(
            '/messages/' + row.messageId + '/attachment',
          )),
  );
export const conversationSummarySchema = z
  .strictObject({
    id,
    conversationId: id,
    username,
    name: name.nullable(),
    isGroup: z.boolean(),
    createdById: id,
    members: z.array(conversationMemberSchema),
    lastMessage: conversationMessageSchema.nullable(),
    unreadCount: z.number().int().nonnegative(),
  })
  .refine(
    (row) =>
      !row.lastMessage?.attachment ||
      row.lastMessage.attachment.url ===
        '/api/v1/conversations/' +
          row.conversationId +
          '/messages/' +
          row.lastMessage.messageId +
          '/attachment',
  );
const nextCursor = z.string().min(1).max(256).nullable();
export const conversationPageSchema = z.strictObject({
  items: z.array(conversationSummarySchema),
  nextCursor,
});
export const messagePageSchema = z.strictObject({
  items: z.array(conversationMessageSchema),
  nextCursor,
});
export type CreateConversation = z.infer<typeof createConversationSchema>;
export type ConversationCreated = z.infer<typeof conversationCreatedSchema>;
export type ConversationMember = z.infer<typeof conversationMemberSchema>;
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;
export type ConversationPage = z.infer<typeof conversationPageSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type MessagePage = z.infer<typeof messagePageSchema>;
export type RenamedConversation = z.infer<typeof renamedConversationSchema>;
export type AddedMember = z.infer<typeof addedMemberSchema>;
