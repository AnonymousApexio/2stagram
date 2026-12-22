import { recordActivity } from './activity.ts';
import type Database from 'better-sqlite3';
import { and, count, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { postReactions as votes } from '@2stagram/shared/db';
import type { CommentVote } from '@2stagram/shared';
import { createMissingPostError } from '../lib/publication-errors.ts';
import { counts } from '../services/comments.ts';
import { createPublicationPersistence } from './publication-persistence.ts';
import { createPublicationRepository } from './publication-repository.ts';

/**
 * Checks current visibility and returns the aggregate in the same transaction.
 * @param connection - Migrated SQLite database used by publications.
 * @param now - Server clock for the initial vote.
 * @returns A reader and an idempotent writer. Both throw 404 for hidden posts.
 */
export function createPostReactions(
  connection: Database.Database,
  now: () => Date,
) {
  const db = drizzle(connection);
  const posts = createPublicationPersistence(connection);
  const { acceptedFriendIds } = createPublicationRepository(connection, now);
  function check(viewer: number, postId: number) {
    const row = posts.findVisible({
      postId,
      viewerId: viewer,
      acceptedFriendIds: acceptedFriendIds(String(viewer)).map(Number),
    });
    if (!row || row.post.sourcePostId !== null) throw createMissingPostError();
    return row.post.userId;
  }
  function summary(viewer: number, postId: number) {
    const rows = db
      .select({
        reactionType: votes.reactionType,
        total: count(),
        mine: sql<number>`max(case when ${votes.userId} = ${viewer} then ${votes.userId} else 0 end)`,
      })
      .from(votes)
      .where(eq(votes.postId, postId))
      .groupBy(votes.reactionType)
      .all();
    return counts(rows, viewer);
  }
  function read(viewer: number, postId: number) {
    check(viewer, postId);
    return summary(viewer, postId);
  }
  function write(
    userId: number,
    postId: number,
    reactionType: CommentVote | null,
  ) {
    const recipient = check(userId, postId);
    if (reactionType === null) {
      db.delete(votes)
        .where(and(eq(votes.userId, userId), eq(votes.postId, postId)))
        .run();
    } else {
      const createdAt = now().toISOString();
      db.insert(votes)
        .values({ userId, postId, reactionType, createdAt })
        .onConflictDoUpdate({
          target: [votes.userId, votes.postId],
          set: { reactionType },
        })
        .run();
    }
    if (reactionType === 'like')
      recordActivity(connection, userId, recipient, 'like', { postId });
    return summary(userId, postId);
  }
  return {
    read: connection.transaction(read),
    write: connection.transaction(write).immediate,
  };
}
