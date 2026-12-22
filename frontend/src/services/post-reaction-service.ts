import {
  commentCountsSchema,
  commentVoteSchema,
  type CommentVote,
} from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';

const path = (postId: number) => '/posts/' + postId + '/reaction';

// Reserve at most three reads for visible cards. Writes never queue behind reads.
const waiting: Array<() => void> = [];
let active = 0;

/** Reads the viewer's choice and global totals. Skips queued reads after unmount. */
export async function getPostReaction(postId: number, signal: AbortSignal) {
  if (active < 3) active++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    signal.throwIfAborted();
    return await apiRequest(path(postId), { schema: commentCountsSchema });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

/** Sends an absolute selection, never an implicit toggle.
 * @param postId - Authorized original post.
 * @param vote - Desired vote, or null to remove it.
 * @throws ApiError on HTTP failure or an inconsistent acknowledgement.
 */
export async function setPostReaction(
  postId: number,
  vote: CommentVote | null,
) {
  const counts = await apiRequest(path(postId), {
    method: vote === null ? 'DELETE' : 'PUT',
    body:
      vote === null
        ? undefined
        : commentVoteSchema.parse({ reactionType: vote }),
    schema: commentCountsSchema,
  });
  if (counts?.myReaction !== vote)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Vote non confirmé.');
  return counts;
}
