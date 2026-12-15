import { z } from 'zod';

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = 26 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const postIdSchema = z.number().int().positive();
export const postPathIdSchema = z.union([
  postIdSchema,
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(postIdSchema),
]);
export const memberIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const visibilitySchema = z.enum(['public', 'friends']);
export const publicationSettingSchema = z.strictObject({
  postVisibility: visibilitySchema,
});
export const captionSchema = z
  .string()
  .max(8800)
  .trim()
  .min(1)
  .refine((value) => [...value].length <= 2200, 'Description trop longue.');
export const createPostSchema = z.strictObject({
  caption: captionSchema.optional().transform((value) => value ?? null),
});
export const patchPostSchema = z
  .strictObject({
    caption: captionSchema.nullable().optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    'Au moins un champ modifiable est requis.',
  );

const positionSchema = z.strictObject({
  at: z.iso.datetime(),
  id: z.union([z.coerce.number().int().positive(), memberIdSchema]),
});
export const cursorSchema = z
  .string()
  .min(1)
  .max(512)
  .transform((value, ctx) => {
    try {
      const parts = decodeURIComponent(value).split('|');
      const position = positionSchema.safeParse({ at: parts[0], id: parts[1] });
      if (parts.length === 2 && position.success) return position.data;
    } catch {
      /* Invalid percent encoding is handled as a validation error. */
    }
    ctx.addIssue({ code: 'custom', message: 'Curseur invalide.' });
    return z.NEVER;
  });
const limitSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]?$/)
      .transform(Number),
  ])
  .pipe(z.number().int().min(1).max(50))
  .default(20);
export const commentQuerySchema = z.strictObject({
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export const postQuerySchema = commentQuerySchema.extend({
  userId: postPathIdSchema.optional(),
});

export const mediaSchema = z.strictObject({
  url: z.string(),
  mimeType: z.enum(['image/webp', 'video/mp4']),
  size: z.number().int().positive(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});
export const postSchema = z.strictObject({
  id: postIdSchema,
  userId: postIdSchema,
  author: z.strictObject({
    id: postIdSchema,
    username: z.string(),
    avatarUrl: z.string().nullable(),
  }),
  caption: captionSchema.nullable(),
  publishedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  version: z.number().int().positive(),
  media: mediaSchema,
});
export const commentSchema = z.strictObject({
  id: memberIdSchema,
  postId: postIdSchema,
  user_id: memberIdSchema,
  content: z.string(),
  parentId: memberIdSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const postPageSchema = z.strictObject({
  items: z.array(postSchema),
  nextCursor: z.string().nullable(),
});
export const commentPageSchema = z.strictObject({
  items: z.array(commentSchema),
  nextCursor: z.string().nullable(),
});
export const postDetailSchema = z.strictObject({
  post: postSchema,
});
export const publicationErrorSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
  details: z.null(),
});

export type Post = z.infer<typeof postSchema>;
export type PostComment = z.infer<typeof commentSchema>;
export type CreatePost = z.infer<typeof createPostSchema>;
export type PatchPost = z.infer<typeof patchPostSchema>;
export type PublicationVisibility = z.infer<typeof visibilitySchema>;
export type PublicationSetting = z.infer<typeof publicationSettingSchema>;
export type CursorPosition = z.infer<typeof positionSchema>;

/**
 * Encodes a trusted stable pagination position for client round trips.
 * @param position - Validated UTC timestamp and record identifier.
 * @returns An opaque cursor string without a storage path.
 */
export function encodePostCursor(position: CursorPosition): string {
  return encodeURIComponent(`${position.at}|${position.id}`);
}
