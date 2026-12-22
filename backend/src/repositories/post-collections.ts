import type Database from 'better-sqlite3';
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { posts, users, savedPosts, media } from '@2stagram/shared/db';
import type { FeedPost, Post } from '@2stagram/shared';
import { createPublicationPersistence } from './publication-persistence.ts';
import type { createFrameReader } from './reshare-reads.ts';
import type { PageQuery } from '../services/publication-types.ts';
import { buildPage } from '../services/publication-page.ts';
import { createMissingPostError } from '../lib/publication-errors.ts';
type Original = NonNullable<
  ReturnType<ReturnType<typeof createPublicationPersistence>['findVisible']>
>;

/** Reads private bookmarks and owned frames using current session visibility. */
export function createCollections(
  connection: Database.Database,
  now: () => Date,
  friends: (viewer: string) => string[],
  reader: ReturnType<typeof createFrameReader>,
  project: (row: Original) => Post,
) {
  const db = drizzle(connection),
    access = createPublicationPersistence(connection);
  function mark(viewer: string, items: FeedPost[]) {
    if (!items.length) return items;
    const ids = new Set(
      db
        .select({ id: savedPosts.postId })
        .from(savedPosts)
        .where(
          and(
            eq(savedPosts.userId, Number(viewer)),
            inArray(
              savedPosts.postId,
              items.map((p) => p.id),
            ),
          ),
        )
        .all()
        .map((row) => row.id),
    );
    return items.map((item) =>
      ids.has(item.id) ? { ...item, saved: true } : item,
    );
  }
  function visible(viewer: string, friendIds: string[]) {
    return and(
      access.visibleTo({
        viewerId: Number(viewer),
        acceptedFriendIds: friendIds.map(Number),
      }),
      or(isNotNull(posts.sourcePostId), isNotNull(media.id)),
    );
  }
  function save(viewer: string, postId: number, enabled: boolean) {
    const userId = Number(viewer);
    const target = db
      .select({ id: posts.id })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .leftJoin(media, eq(media.postId, posts.id))
      .where(and(eq(posts.id, postId), visible(viewer, friends(viewer))))
      .get();
    if (!target) throw createMissingPostError();
    if (enabled)
      db.insert(savedPosts)
        .values({ userId, postId, savedAt: now().toISOString() })
        .onConflictDoNothing()
        .run();
    else
      db.delete(savedPosts)
        .where(
          and(eq(savedPosts.userId, userId), eq(savedPosts.postId, postId)),
        )
        .run();
  }
  function list(
    viewer: string,
    kind: 'saved' | 'reposts',
    { limit, after }: PageQuery,
  ) {
    const friendIds = friends(viewer),
      userId = Number(viewer);
    const query = { viewerId: viewer, friendIds, limit: limit + 1 };
    if (kind === 'reposts') {
      const frames = reader.frames({ ...query, user_id: viewer, after });
      const page = buildPage(
        frames.map((frame) => ({
          id: frame.id,
          createdAt: frame.publishedAt,
          frame,
        })),
        limit,
      );
      return {
        items: mark(
          viewer,
          page.items.map((row) => row.frame),
        ),
        nextCursor: page.nextCursor,
      };
    }
    const rows = db
      .select({ id: posts.id, createdAt: savedPosts.savedAt })
      .from(savedPosts)
      .innerJoin(posts, eq(posts.id, savedPosts.postId))
      .innerJoin(users, eq(users.id, posts.userId))
      .leftJoin(media, eq(media.postId, posts.id))
      .where(
        and(
          eq(savedPosts.userId, userId),
          visible(viewer, friendIds),
          after &&
            or(
              lt(savedPosts.savedAt, after.at),
              and(
                eq(savedPosts.savedAt, after.at),
                lt(posts.id, Number(after.id)),
              ),
            ),
        ),
      )
      .orderBy(desc(savedPosts.savedAt), desc(posts.id))
      .limit(limit + 1)
      .all();
    const page = buildPage(rows, limit);
    const ids = page.items.map((row) => row.id);
    const originals = access
      .selectOriginals()
      .where(and(inArray(posts.id, ids), isNull(posts.sourcePostId)))
      .all()
      .map(project);
    const byId = new Map(
      [...originals, ...reader.frames(query, ids)].map((post) => [
        post.id,
        post,
      ]),
    );
    return {
      items: ids.map((id) => {
        const post = byId.get(id);
        if (!post) throw createMissingPostError();
        return { ...post, saved: true };
      }),
      nextCursor: page.nextCursor,
    };
  }
  function edit(
    id: number,
    userId: number,
    version: number,
    caption: string | null,
  ) {
    return (
      db
        .update(posts)
        .set({
          caption,
          updatedAt: now().toISOString(),
          version: sql`${posts.version}+1`,
        })
        .where(
          and(
            eq(posts.id, id),
            eq(posts.userId, userId),
            eq(posts.version, version),
            isNotNull(posts.sourcePostId),
            isNull(posts.deletedAt),
          ),
        )
        .run().changes === 1
    );
  }
  return {
    save: connection.transaction(save).immediate,
    list: connection.transaction(list).deferred,
    mark,
    edit,
  };
}
