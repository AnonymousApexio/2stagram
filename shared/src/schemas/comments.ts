import { z } from 'zod';
import {
  postIdSchema,
  postSchema,
  commentQuerySchema,
} from './publications.js';

export const commentContentSchema = z
  .string()
  .max(4400)
  .trim()
  .min(1)
  .refine((text) => !text.includes('\0') && Array.from(text).length <= 2200);
export const editCommentSchema = z.strictObject({
  content: commentContentSchema,
});
export const newCommentSchema = editCommentSchema.extend({
  parentId: postIdSchema.nullable().optional(),
});
export const threadQuerySchema = commentQuerySchema.refine(
  (q) => !q.cursor || typeof q.cursor.id === 'number',
);
const reaction = z.enum(['like', 'dislike']);
export const commentVoteSchema = z.strictObject({ reactionType: reaction });
export const commentCountsSchema = z.strictObject({
  likeCount: z.number().int().nonnegative(),
  dislikeCount: z.number().int().nonnegative(),
  myReaction: reaction.nullable(),
});
export const commentSchema = commentCountsSchema.extend({
  commentId: postIdSchema,
  postId: postIdSchema,
  parentId: postIdSchema.nullable(),
  author: postSchema.shape.author.nullable(),
  content: z.string().nullable(),
  deleted: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const commentPageSchema = z.strictObject({
  items: z.array(commentSchema.extend({ replies: z.array(commentSchema) })),
  nextCursor: z.string().nullable(),
});
export type CommentView = z.infer<typeof commentSchema>;
export type NewComment = z.infer<typeof newCommentSchema>;
export type CommentVote = z.infer<typeof reaction>;
export type ThreadQuery = z.infer<typeof threadQuerySchema>;
