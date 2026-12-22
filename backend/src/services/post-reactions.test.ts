import { it, expect } from 'vitest';
import { commentVoteSchema, commentCountsSchema } from '@2stagram/shared';
import { counts } from './comments.ts';

it('should_validate_when_setting_post_reaction', () => {
  for (const reactionType of ['like', 'dislike'])
    expect(commentVoteSchema.parse({ reactionType })).toEqual({ reactionType });
  const long = 'x'.repeat(2201);
  const invalid = [undefined, null, '', 'unknown', long, '🙂', ['like']];
  for (const reactionType of invalid)
    expect(commentVoteSchema.safeParse({ reactionType }).success).toBe(false);
  expect(
    commentVoteSchema.safeParse({ reactionType: 'like', userId: 1 }).success,
  ).toBe(false);
});
it('should_return_zero_counts_when_no_post_votes_exist', () => {
  expect(commentCountsSchema.parse(counts([], 1))).toEqual({
    likeCount: 0,
    dislikeCount: 0,
    myReaction: null,
  });
});
