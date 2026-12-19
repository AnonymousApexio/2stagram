import { z } from 'zod';
import { commentQuerySchema } from './publications.js';

const normalize = (value: string) => value.normalize('NFC').toLowerCase();
const validSize = (value: string) => Array.from(value).length <= 100;
export const hashtagNameSchema = z
  .string()
  .transform(normalize)
  .pipe(
    z
      .string()
      .regex(/^[\p{L}\p{Nd}_]+$/u)
      .regex(/[\p{L}\p{Nd}]/u)
      .refine(validSize),
  );
export const hashtagParamsSchema = z.strictObject({
  hashtag: hashtagNameSchema,
});
export const hashtagPostsQuerySchema = commentQuerySchema;
export const hashtagTrendingQuerySchema = commentQuerySchema.pick({
  limit: true,
});
export const hashtagSearchQuerySchema = hashtagTrendingQuerySchema.extend({
  q: z
    .string()
    .transform((value) => normalize(value.trim().replace(/^#/, '')))
    .pipe(
      z
        .string()
        .min(1)
        .refine(validSize)
        .refine((value) => !value.includes('\0')),
    ),
});
const item = z.strictObject({ name: hashtagNameSchema });
export const hashtagSearchResponseSchema = z.strictObject({
  items: z.array(item),
});
export const hashtagTrendingResponseSchema = z.strictObject({
  items: z.array(item.extend({ postCount: z.number().int().nonnegative() })),
});
export type HashtagSearchResponse = z.infer<typeof hashtagSearchResponseSchema>;
export type HashtagTrendingResponse = z.infer<
  typeof hashtagTrendingResponseSchema
>;
