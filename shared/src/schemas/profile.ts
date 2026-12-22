import { z } from 'zod';
import {
  usernameSchema,
  publicUserSchema,
  RESERVED_USERNAME_PREFIX,
} from './auth.js';
import {
  commentQuerySchema,
  postPageSchema,
  publicationSettingSchema,
  visibilitySchema,
  postIdSchema,
} from './publications.js';

function hasSafeLinks(text: string) {
  for (const match of text.matchAll(
    /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*):[^\s]*/gi,
  )) {
    const link = match[0];
    if (
      link.endsWith(':') &&
      !/^(https?|javascript|data|vbscript):$/i.test(link)
    )
      continue;
    if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) return false;
  }
  return true;
}
const bioSchema = z
  .string()
  .max(2000)
  .trim()
  .refine(
    (value) =>
      !value.includes('\0') &&
      Array.from(value).length <= 500 &&
      hasSafeLinks(value),
  )
  .transform((value) => value || null)
  .nullable();
export const patchProfileSchema = publicationSettingSchema
  .extend({ bio: bioSchema, groupInvitePolicy: visibilitySchema })
  .partial()
  .refine((input) => Object.values(input).some((value) => value !== undefined));
const member = z.strictObject({
  id: publicUserSchema.shape.id,
  username: z.string(),
  avatarUrl: z.string().nullable(),
});
const basic = member.extend({
  bio: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const myProfileSchema = basic.extend({
  email: publicUserSchema.shape.email.nullable(),
  phone: z.string().nullable(),
  role: publicUserSchema.shape.role,
  postVisibility: visibilitySchema,
  groupInvitePolicy: visibilitySchema,
});
export const publicProfileSchema = basic.extend({
  friendsCount: z.number().int().nonnegative(),
  posts: postPageSchema.shape.items,
  nextCursor: postPageSchema.shape.nextCursor,
});
export const profilePostsQuerySchema = commentQuerySchema.extend({
  cursor: commentQuerySchema.shape.cursor
    .unwrap()
    .pipe(
      z.strictObject({ at: z.iso.datetime(), id: z.number().int().positive() }),
    )
    .optional(),
});
// Reserved anonymized names must reach the same opaque lookup as missing users.
export const profileParamsSchema = z.strictObject({
  username: usernameSchema.or(
    z.string().max(30).startsWith(RESERVED_USERNAME_PREFIX),
  ),
});
const memberCursor = z
  .string()
  .max(64)
  .transform((value) => value.split('|'))
  .pipe(
    z.tuple([
      usernameSchema,
      z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .transform(Number)
        .pipe(postIdSchema),
    ]),
  );
export const memberSearchQuerySchema = commentQuerySchema.extend({
  q: z
    .string()
    .trim()
    .min(1)
    .refine((value) => Array.from(value).length <= 30 && !value.includes('\0')),
  cursor: memberCursor.optional(),
});
export const memberSearchResponseSchema = postPageSchema.extend({
  items: z.array(member),
});
export type PatchProfile = z.infer<typeof patchProfileSchema>;
export type MyProfile = z.infer<typeof myProfileSchema>;
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type MemberSearchResponse = z.infer<typeof memberSearchResponseSchema>;
export type MemberSearchQuery = z.infer<typeof memberSearchQuerySchema>;
