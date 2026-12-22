import {
  commentPageSchema,
  commentSchema,
  commentCountsSchema,
  type NewComment,
  type CommentVote,
} from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';

const thread = (postId: number) => '/posts/' + postId + '/comments';

/** Reads one chronological page, including the visible replies to each root. */
export async function listComments(postId: number, cursor: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  const page = await apiRequest(thread(postId) + '?' + params, {
    schema: commentPageSchema,
  });
  if (
    page.items.some(
      (root) =>
        root.postId !== postId ||
        root.parentId !== null ||
        root.replies.some(
          (child) =>
            child.postId !== postId || child.parentId !== root.commentId,
        ),
    )
  ) {
    throw new ApiError(200, 'INVALID_RESPONSE', 'Discussion invalide.');
  }
  return page;
}

export type CommentAction =
  | { kind: 'add'; body: NewComment; key: string }
  | { kind: 'edit'; id: number; content: string }
  | { kind: 'remove'; id: number }
  | { kind: 'vote'; id: number; vote: CommentVote | null };

/** Validates the server acknowledgement before returning a cache change.
 * @param postId - Currently visible publication.
 * @param action - Explicit user action, including the retry key for creation.
 * @throws ApiError when refused, unavailable or inconsistent with the target.
 */
export async function changeComment(postId: number, action: CommentAction) {
  if (action.kind === 'add') {
    const comment = await apiRequest(thread(postId), {
      method: 'POST',
      headers: { 'Idempotency-Key': action.key },
      body: action.body,
      schema: commentSchema,
    });
    if (comment.postId !== postId)
      throw new ApiError(200, 'INVALID_RESPONSE', 'Publication inattendue.');
    return { kind: action.kind, comment };
  }
  const { id } = action;
  const path = '/comments/' + id;
  if (action.kind === 'vote') {
    const counts = await apiRequest(path + '/reaction', {
      method: action.vote ? 'PUT' : 'DELETE',
      body: action.vote ? { reactionType: action.vote } : undefined,
      schema: commentCountsSchema,
    });
    if (!counts || counts.myReaction !== action.vote)
      throw new ApiError(200, 'INVALID_RESPONSE', 'Vote non confirmé.');
    return { kind: action.kind, id, counts };
  }
  if (action.kind === 'remove') {
    await apiRequest(path, { method: 'DELETE' });
    return { kind: action.kind, id };
  }
  const comment = await apiRequest(path, {
    method: 'PATCH',
    body: { content: action.content },
    schema: commentSchema,
  });
  if (comment.postId !== postId || comment.commentId !== id)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Commentaire inattendu.');
  return { kind: action.kind, id, comment };
}
