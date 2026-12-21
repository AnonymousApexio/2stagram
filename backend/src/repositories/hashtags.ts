import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  media,
  hashtags,
  postHashtags,
  posts,
  users,
} from '@2stagram/shared/db';
import { extractHashtags } from '../services/hashtags.ts';

/**
 * Replaces links inside the caller's original post transaction.
 * @param tx - Active transaction.
 * @param postId - Original post identifier.
 * @param caption - New caption or null to clear links.
 * @throws On database failure, rolling back the enclosing mutation.
 */
export function syncHashtags(
  tx: BetterSQLite3Database,
  postId: number,
  caption: string | null,
) {
  tx.delete(postHashtags).where(eq(postHashtags.postId, postId)).run();
  const names = extractHashtags(caption, null);
  if (!names.length) return;
  tx.insert(hashtags)
    .values(names.map((name) => ({ name })))
    .onConflictDoNothing()
    .run();
  tx.insert(postHashtags)
    .select(
      tx
        .select({
          postId: sql<number>`${postId}`.as('post_id'),
          hashtagId: hashtags.id,
        })
        .from(hashtags)
        .where(inArray(hashtags.name, names)),
    )
    .run();
}

/**
 * Searches literal prefixes among visible originals with media.
 * @param db - Publication database.
 * @param visibility - Feed visibility predicate for the current member.
 * @param prefix - Normalized literal prefix.
 * @param limit - Maximum number of distinct names.
 * @returns Matching names in ascending order.
 */
export function searchVisibleTags(
  db: BetterSQLite3Database,
  visibility: SQL | undefined,
  prefix: string,
  limit: number,
) {
  // Only originals own media (D19). U+10FFFF sorts after all valid tag characters.
  return db
    .selectDistinct({ name: hashtags.name })
    .from(hashtags)
    .innerJoin(postHashtags, eq(postHashtags.hashtagId, hashtags.id))
    .innerJoin(posts, eq(posts.id, postHashtags.postId))
    .innerJoin(users, eq(users.id, posts.userId))
    .innerJoin(media, eq(media.postId, posts.id))
    .where(
      and(
        sql`${hashtags.name} >= ${prefix}`,
        sql`${hashtags.name} < ${prefix} || char(1114111)`,
        visibility,
      ),
    )
    .orderBy(hashtags.name)
    .limit(limit)
    .all();
}
