import type { CommentVote } from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { Actor } from './publication-types.ts';

interface Reservation {
  fingerprint: string;
  commentId: number;
}
/** Both calls must use the same SQLite transaction as the comment insert. */
export interface CommentReservations {
  find(userId: number, key: string): Reservation | undefined;
  save(userId: number, key: string, entry: Reservation): void;
}

/** Replies to a reply stay under the first comment. */
export function rootId(row: { id: number; parentCommentId: number | null }) {
  return row.parentCommentId ?? row.id;
}

/** Hide deleted text and remove account information after account deletion. */
export function publicComment(
  row: {
    userId: number;
    body: string | null;
    username: string;
    avatarUrl?: string | null;
  },
  removed: boolean,
  accountDeleted: boolean,
) {
  const deleted = removed || accountDeleted;
  return {
    deleted,
    content: deleted ? null : row.body,
    author: accountDeleted
      ? null
      : {
          id: row.userId,
          username: row.username,
          avatarUrl: row.avatarUrl ?? null,
        },
  };
}

/** Only the author can edit. Moderators may also delete. */
export function checkAuthor(
  actor: Actor,
  userId: number,
  action: 'edit' | 'delete',
) {
  if (Number(actor.id) === userId) return;
  if (action === 'delete' && actor.role !== 'user') return;
  throw new PublicationError(403, 'FORBIDDEN', 'Action non autorisée.');
}

/** Combine grouped vote totals without exposing the voters. */
export function counts(
  rows: readonly { reactionType: CommentVote; total: number; mine: number }[],
  viewerId: number,
) {
  const result: {
    likeCount: number;
    dislikeCount: number;
    myReaction: CommentVote | null;
  } = { likeCount: 0, dislikeCount: 0, myReaction: null };
  for (const row of rows) {
    if (row.reactionType === 'like') result.likeCount = row.total;
    else result.dislikeCount = row.total;
    if (row.mine === viewerId) result.myReaction = row.reactionType;
  }
  return result;
}
