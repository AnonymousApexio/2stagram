import type Database from 'better-sqlite3';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { commentIdempotencyReservations as claims } from '@2stagram/shared/db';
import { PublicationError } from '../lib/publication-errors.ts';
import type { CommentReservations } from '../services/comments.ts';

const dayMs = 24 * 60 * 60 * 1000;

/** Binds the replay lookup and completion to the same locked transaction and instant. */
export function commentReservations(
  connection: Database.Database,
  now: Date,
): CommentReservations {
  const db = drizzle(connection);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + dayMs).toISOString();
  return {
    find(userId, key) {
      return db
        .select({
          commentId: claims.commentId,
          fingerprint: claims.requestHash,
        })
        .from(claims)
        .where(
          and(
            eq(claims.userId, userId),
            eq(claims.key, key),
            gt(claims.expiresAt, createdAt),
          ),
        )
        .get();
    },
    save(userId, key, { fingerprint, commentId }) {
      const completed = {
        commentId,
        requestHash: fingerprint,
        createdAt,
        expiresAt,
      };
      const result = db
        .insert(claims)
        .values({ userId, key, ...completed })
        .onConflictDoUpdate({
          target: [claims.userId, claims.key],
          set: completed,
          setWhere: lte(claims.expiresAt, sql`excluded.created_at`),
        })
        .run();
      // An unexpected conflict must roll back the comment as well.
      if (result.changes !== 1)
        throw new PublicationError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Clé déjà utilisée.',
        );
    },
  };
}

/** A pre-migration connection must not allow unprotected inserts. */
export function hasCommentStorage(connection: Database.Database) {
  return !!drizzle(connection).get(
    sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'comment_idempotency_reservations'`,
  );
}
