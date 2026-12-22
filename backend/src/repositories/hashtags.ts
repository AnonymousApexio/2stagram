import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  media,
  hashtags,
  postHashtags,
  hashtagTrends,
  posts,
  users,
} from '@2stagram/shared/db';
import { extractHashtags } from '../services/hashtags.ts';

const REFRESH_INTERVAL_MS = 60_000;
const TREND_WINDOW_MS = 7 * 86_400_000;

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
 * Maintains a single global snapshot on demand, even for an empty ranking.
 * @param db - Publication database.
 * @param active - Shared active author and post predicate without viewer filters.
 * @returns A reader ordered by descending count and normalized name.
 */
export function createTrendReader(
  db: BetterSQLite3Database,
  active: SQL | undefined,
) {
  let refreshedAt: number | undefined;
  return (now: Date, limit: number) => {
    const time = now.getTime();
    if (
      refreshedAt === undefined ||
      time < refreshedAt ||
      time - refreshedAt >= REFRESH_INTERVAL_MS
    ) {
      const cutoff = new Date(time - TREND_WINDOW_MS).toISOString();
      db.transaction((tx) => {
        tx.delete(hashtagTrends).where(eq(hashtagTrends.period, '7d')).run();
        tx.insert(hashtagTrends)
          .select(
            tx
              .select({
                hashtagId: postHashtags.hashtagId,
                period: sql<'7d'>`'7d'`.as('period'),
                postCount: sql<number>`count(*)`.as('post_count'),
                computedAt: sql<string>`${now.toISOString()}`.as('computed_at'),
              })
              .from(postHashtags)
              .innerJoin(posts, eq(posts.id, postHashtags.postId))
              .innerJoin(users, eq(users.id, posts.userId))
              .where(
                and(
                  active,
                  isNull(posts.sourcePostId),
                  eq(users.postVisibility, 'public'),
                  gt(posts.publishedAt, cutoff),
                  lte(posts.publishedAt, now.toISOString()),
                ),
              )
              .groupBy(postHashtags.hashtagId),
          )
          .run();
      });
      refreshedAt = time;
    }
    return db
      .select({ name: hashtags.name, postCount: hashtagTrends.postCount })
      .from(hashtagTrends)
      .innerJoin(hashtags, eq(hashtags.id, hashtagTrends.hashtagId))
      .where(eq(hashtagTrends.period, '7d'))
      .orderBy(desc(hashtagTrends.postCount), hashtags.name)
      .limit(limit)
      .all();
  };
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
