import { it, expect } from 'vitest';
import { newCommentSchema } from '@2stagram/shared';
import { rootId, publicComment, checkAuthor, counts } from './comments.ts';

it('should_accept_unicode_when_content_is_within_bounds', () => {
  for (const content of ['é', '🙂'.repeat(2200), 'été\n🙂'])
    expect(newCommentSchema.parse({ content }).content).toBe(content);
});
it('should_reject_invalid_content_when_parsing', () => {
  for (const value of [
    {},
    { content: null },
    { content: '' },
    { content: '  ' },
    { content: '🙂'.repeat(2201) },
    { content: 'ok', userId: 1 },
    { content: 'a\0b' },
  ])
    expect(newCommentSchema.safeParse(value).success).toBe(false);
});
it('should_use_root_when_reply_targets_a_reply', () => {
  expect(rootId({ id: 3, parentCommentId: 2 })).toBe(2);
  expect(rootId({ id: 3, parentCommentId: null })).toBe(3);
});
it('should_hide_text_when_comment_or_account_is_deleted', () => {
  const row = { body: 'secret', username: 'alice', userId: 4 };
  expect(publicComment(row, true, false)).toMatchObject({
    content: null,
    deleted: true,
    author: { username: 'alice' },
  });
  expect(publicComment(row, false, true)).toMatchObject({
    content: null,
    deleted: true,
    author: null,
  });
});
it('should_deny_edit_when_actor_is_not_author', () => {
  for (const role of ['moderator', 'user'] as const)
    expect(() => checkAuthor({ id: '3', role }, 2, 'edit')).toThrow();
});
it('should_return_zero_counts_when_reactions_are_empty', () => {
  expect(counts([], 2)).toEqual({
    likeCount: 0,
    dislikeCount: 0,
    myReaction: null,
  });
});
it('should_only_allow_moderation_for_removal', () => {
  const member = { id: '8', role: 'user' } as const;
  expect(() => checkAuthor(member, 8, 'edit')).not.toThrow();
  expect(() => checkAuthor(member, 7, 'delete')).toThrow();
  expect(() =>
    checkAuthor({ ...member, role: 'moderator' }, 7, 'delete'),
  ).not.toThrow();
  expect(
    publicComment({ body: 'ok', userId: 8, username: 'member' }, false, false),
  ).toEqual({
    deleted: false,
    content: 'ok',
    author: { id: 8, username: 'member', avatarUrl: null },
  });
});
it('should_report_only_the_current_members_vote_when_both_groups_exist', () => {
  expect(
    counts(
      [
        { reactionType: 'like', total: 3, mine: 0 },
        { reactionType: 'dislike', total: 2, mine: 8 },
      ],
      8,
    ),
  ).toEqual({ likeCount: 3, dislikeCount: 2, myReaction: 'dislike' });
});
