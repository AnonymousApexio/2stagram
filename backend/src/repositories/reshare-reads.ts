import type Database from 'better-sqlite3';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { posts, users } from '@2stagram/shared/db';
import type { Post, Reshare } from '@2stagram/shared';
import type { FeedQuery, FeedRecord } from '../services/publication-types.ts';
import { createPublicationPersistence } from './publication-persistence.ts';
import { avatarUrlSql } from './profile.ts';

type Persistence = ReturnType<typeof createPublicationPersistence>;
type Original = NonNullable<ReturnType<Persistence['findVisible']>>;

/**
 * Projects only visible frames and independently authorized linked content.
 * @param connection - Database shared with the original post reader.
 * @param project - Existing public serializer for an authorized original.
 * @returns Keyset frame reads and single frame lookup.
 */
export function createFrameReader(
  connection: Database.Database,
  project: (row: Original) => Post,
) {
  const db = drizzle(connection);
  const persistence = createPublicationPersistence(connection);
  function frames(query: FeedQuery, id?: number | number[]) {
    const { viewerId, friendIds, after, user_id: author } = query;
    const visible = persistence.visibleTo({
      viewerId: viewerId === null ? null : Number(viewerId),
      acceptedFriendIds: friendIds.map(Number),
    });
    const rows = db
      .select({
        post: posts,
        username: users.username,
        avatarUrl: avatarUrlSql,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .where(
        and(
          visible,
          isNotNull(posts.sourcePostId),
          id === undefined
            ? undefined
            : Array.isArray(id)
              ? inArray(posts.id, id)
              : eq(posts.id, id),
          author === undefined ? undefined : eq(posts.userId, Number(author)),
          after &&
            or(
              lt(posts.publishedAt, after.at),
              and(
                eq(posts.publishedAt, after.at),
                lt(posts.id, Number(after.id)),
              ),
            ),
        ),
      )
      .orderBy(desc(posts.publishedAt), desc(posts.id))
      .limit(query.limit)
      .all();
    if (!rows.length) return [];
    return projectFrames(rows, visible);
  }
  function projectFrames(
    rows: {
      post: typeof posts.$inferSelect;
      username: string;
      avatarUrl: string | null;
    }[],
    visible: ReturnType<Persistence['visibleTo']>,
  ) {
    const sources = rows.map(({ post }) => Number(post.sourcePostId));
    const roots = rows.map(({ post }) => Number(post.rootPostId));
    const sourceRows = db
      .select({
        id: posts.id,
        userId: posts.userId,
        username: users.username,
        avatarUrl: avatarUrlSql,
        caption: posts.caption,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .where(
        and(visible, isNotNull(posts.sourcePostId), inArray(posts.id, sources)),
      )
      .all();
    const bySource = new Map<number, NonNullable<Reshare['source']>>(
      sourceRows.map((row) => [
        row.id,
        {
          id: row.id,
          author: {
            id: row.userId,
            username: row.username,
            avatarUrl: row.avatarUrl,
          },
          caption: row.caption,
        },
      ]),
    );
    const originals = persistence
      .selectOriginals()
      .where(and(visible, isNull(posts.sourcePostId), inArray(posts.id, roots)))
      .all();
    const byRoot = new Map(originals.map((row) => [row.post.id, project(row)]));
    // A direct source must pass the same media and visibility checks as the root.
    for (const { id, author, caption } of byRoot.values()) {
      bySource.set(id, { id, author, caption });
    }
    return rows.map(({ post, username, avatarUrl }): Reshare => {
      const sourcePostId = Number(post.sourcePostId),
        rootPostId = Number(post.rootPostId);
      return {
        id: post.id,
        userId: post.userId,
        caption: post.caption,
        author: { id: post.userId, username, avatarUrl },
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        version: post.version,
        media: null,
        sourcePostId,
        rootPostId,
        source: bySource.get(sourcePostId) ?? null,
        root: byRoot.get(rootPostId) ?? null,
      };
    });
  }
  function merge(query: FeedQuery, originals: FeedRecord[]) {
    if (query.hashtag !== undefined) return originals;
    const records = frames(query).map((frame) => ({
      frame,
      id: frame.id,
      createdAt: frame.publishedAt,
    }));
    return [...originals, ...records]
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? b.id - a.id
          : a.createdAt > b.createdAt
            ? -1
            : 1,
      )
      .slice(0, query.limit);
  }
  return { frames: connection.transaction(frames), merge };
}
