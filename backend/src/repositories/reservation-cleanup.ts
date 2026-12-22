import type Database from 'better-sqlite3';
import { and, isNotNull, lt, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  commentIdempotencyReservations as comments,
  idempotencyReservations as posts,
} from '@2stagram/shared/db';

/** Removes expired D65 and D23 keys, retaining uploads with a recent heartbeat. */
export function purgeExpiredReservations(
  connection: Database.Database,
  now: Date,
) {
  const cutoff = now.toISOString();
  const stale = new Date(now.getTime() - 30_000).toISOString();
  drizzle(connection).transaction(
    (tx) => {
      tx.delete(comments).where(lt(comments.expiresAt, cutoff)).run();
      tx.delete(posts)
        .where(
          and(
            lt(posts.expiresAt, cutoff),
            or(isNotNull(posts.postId), lt(posts.heartbeatAt, stale)),
          ),
        )
        .run();
    },
    { behavior: 'immediate' },
  );
}
