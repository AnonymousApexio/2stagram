import { z } from 'zod';
import { postIdSchema } from './publications.js';
import { publicUserSchema } from './auth.js';
const reason = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\0]+$/);
const type = z.enum(['warning', 'ban']);
export const decisionSchema = z.union([
  z.strictObject({ action: z.literal('dismiss') }),
  z.strictObject({ action: type, reason }),
]);
export type Decision = z.infer<typeof decisionSchema>;
export const sanctionsSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      id: postIdSchema,
      username: publicUserSchema.shape.username,
      type,
      reason,
      createdAt: z.iso.datetime(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
