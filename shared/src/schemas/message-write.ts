import { z } from 'zod';
import { MAX_MEDIA_BYTES, postIdSchema } from './publications.js';

/** SQLite counts code points, not UTF-16 code units. */
export const messageTextSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0') && Array.from(value).length <= 5000);
export const sendMessageSchema = z.strictObject({ body: messageTextSchema });
export const readMessagesSchema = z.strictObject({
  lastMessageId: postIdSchema.optional(),
});
export const messageAttachmentSchema = z.strictObject({
  url: z
    .string()
    .regex(
      /^\/api\/v1\/conversations\/[1-9]\d{0,15}\/messages\/[1-9]\d{0,15}\/attachment$/,
    )
    .refine((url) => {
      const parts = url.split('/');
      return (
        Number.isSafeInteger(Number(parts[4])) &&
        Number.isSafeInteger(Number(parts[6]))
      );
    }),
  mimeType: z.enum(['image/webp', 'video/mp4']),
  size: z.number().int().positive().max(MAX_MEDIA_BYTES),
});
export type MessageAttachment = z.infer<typeof messageAttachmentSchema>;
const sent = z.strictObject({
  id: postIdSchema,
  conversationId: postIdSchema,
  authorId: postIdSchema,
  body: messageTextSchema,
  attachment: z.null(),
  sentAt: z.iso.datetime(),
});
export const sentMessageSchema = z
  .union([
    sent,
    sent.extend({ body: z.null(), attachment: messageAttachmentSchema }),
  ])
  .refine(
    (row) =>
      row.attachment === null ||
      row.attachment.url ===
        `/api/v1/conversations/${row.conversationId}/messages/${row.id}/attachment`,
  );
export type SendMessage = z.infer<typeof sendMessageSchema>;
export type SentMessage = z.infer<typeof sentMessageSchema>;
