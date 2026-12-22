import { z } from 'zod';
import { postIdSchema as id } from './publications.js';
import { publicUserSchema } from './auth.js';

const targetType = z.enum(['post', 'comment', 'user']);
const reason = z.enum(['spam', 'harassment', 'offensive_content', 'other']);
const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0') && Array.from(value).length <= 2000)
  .meta({ maxLength: 2000 });
export const createReportSchema = z
  .strictObject({ targetType, targetId: id, reason, details: text.optional() })
  .refine((value) => value.reason !== 'other' || value.details !== undefined, {
    path: ['details'],
  });
export const reportCreatedSchema = z.strictObject({
  reportId: id,
  status: z.literal('pending'),
  reportedAt: z.iso.datetime(),
});
export const reportSummarySchema = reportCreatedSchema
  .omit({ status: true })
  .extend({ targetType, reason });
export const reportPageSchema = z.strictObject({
  items: z.array(reportSummarySchema),
  nextCursor: z.string().nullable(),
});
export const reportTargetSchema = z.strictObject({
  targetType,
  targetId: id,
  author: z.strictObject({ id, username: publicUserSchema.shape.username }),
  text: z.string().nullable(),
  createdAt: z.iso.datetime(),
  mediaType: z.enum(['photo', 'video']).nullable(),
});
export const reportDetailSchema = reportSummarySchema.extend({
  details: z.string().nullable(),
  snapshot: reportTargetSchema.nullable(),
  target: reportTargetSchema.nullable(),
  context: z
    .strictObject({ postId: id, caption: z.string().nullable() })
    .nullable(),
});
export type CreateReport = z.infer<typeof createReportSchema>;
export type ReportCreated = z.infer<typeof reportCreatedSchema>;
export type ReportSummary = z.infer<typeof reportSummarySchema>;
export type ReportPage = z.infer<typeof reportPageSchema>;
export type ReportTarget = z.infer<typeof reportTargetSchema>;
export type ReportDetail = z.infer<typeof reportDetailSchema>;
