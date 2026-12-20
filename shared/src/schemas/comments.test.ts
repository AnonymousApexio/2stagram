import { expect, it } from 'vitest';
import {
  threadQuerySchema,
  newCommentSchema,
  commentVoteSchema,
  commentPageSchema,
} from './comments.js';
import { encodePostCursor } from './publications.js';
const at = '2026-12-20T12:00:00.000Z';
it('should_count_code_points_when_parsing_a_comment', () => {
  expect(newCommentSchema.parse({ content: ' É🙂 ' })).toEqual({
    content: 'É🙂',
  });
  expect(newCommentSchema.safeParse({ content: 'a\0b' }).success).toBe(false);
  expect(
    newCommentSchema.safeParse({ content: '🙂'.repeat(2200) + 'a' }).success,
  ).toBe(false);
  expect(
    newCommentSchema.safeParse({ content: 'ok', parentId: 0 }).success,
  ).toBe(false);
});
it('should_validate_numeric_positions_when_using_a_comment_cursor', () => {
  expect(threadQuerySchema.parse({})).toEqual({ limit: 20 });
  expect(
    threadQuerySchema.parse({ cursor: encodePostCursor({ at, id: 2 }) }).cursor,
  ).toEqual({ at, id: 2 });
  expect(
    threadQuerySchema.safeParse({ cursor: encodePostCursor({ at, id: 'bad' }) })
      .success,
  ).toBe(false);
});
it('should_refuse_unknown_fields_when_describing_votes_and_replies', () => {
  expect(
    commentVoteSchema.safeParse({ reactionType: 'like', userId: 1 }).success,
  ).toBe(false);
  const row = {
    commentId: 1,
    postId: 1,
    parentId: null,
    author: null,
    deleted: true,
    content: null,
    likeCount: 0,
    dislikeCount: 0,
    myReaction: null,
    createdAt: at,
    updatedAt: at,
    replies: [],
  };
  const page = { items: [row], nextCursor: null };
  expect(commentPageSchema.parse(page)).toEqual(page);
  expect(
    commentPageSchema.safeParse({
      ...page,
      items: [{ ...row, email: 'private' }],
    }).success,
  ).toBe(false);
});
