import type Database from 'better-sqlite3';
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  blocks,
  media,
  mediaStaging,
  postHashtags,
  postReactions,
  posts,
  savedPosts,
  users,
  userSanctions,
} from '@2stagram/shared/db';

import { searchVisibleTags, syncHashtags } from './hashtags.ts';
type OriginalPublication = {
  userId: number;
  caption: string | null;
  publishedAt: string;
  filePath: string;
  file: Pick<
    typeof media.$inferInsert,
    'fileFormat' | 'mediaType' | 'sizeBytes' | 'width' | 'height'
  >;
};

type PublicationRead = {
  postId: number;
  viewerId: number;
  acceptedFriendIds: readonly number[];
};
type PublicationFeed = Omit<PublicationRead, 'postId'> & {
  authorId?: number;
  limit: number;
  after?: { publishedAt: string; id: number };
};

type OwnedVersion = {
  postId: number;
  userId: number;
  expectedVersion: number;
};
type CaptionUpdate = OwnedVersion & {
  caption: string | null;
  updatedAt: string;
};
type MediaReplacement = OwnedVersion &
  Pick<OriginalPublication, 'file' | 'filePath'> & { updatedAt: string };
type PublicationDeletion = OwnedVersion & { deletedAt: string };

/**
 * Provides the publication operations supported by the current migrations.
 * @param connection - Migrated SQLite connection with foreign keys enabled.
 * @returns Synchronous operations for original posts and their single medium.
 */
export function createPublicationPersistence(connection: Database.Database) {
  const db = drizzle({ client: connection });
  type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

  function consumeStaging(transaction: Transaction, filePath: string): void {
    const result = transaction
      .delete(mediaStaging)
      .where(
        and(
          eq(mediaStaging.filePath, filePath),
          eq(mediaStaging.state, 'staged'),
        ),
      )
      .run();
    if (result.changes !== 1) throw new Error('Media staging is missing.');
  }

  function ownedVersion(input: OwnedVersion) {
    return and(
      eq(posts.id, input.postId),
      eq(posts.userId, input.userId),
      eq(posts.version, input.expectedVersion),
      isNull(posts.deletedAt),
      isNull(posts.sourcePostId),
    );
  }

  function queueObsolete(
    transaction: Transaction,
    previous: typeof media.$inferSelect,
    timestamp: string,
  ): void {
    transaction
      .insert(mediaStaging)
      .values(
        [...new Set([previous.sanitizedPath, previous.displayPath])].map(
          (filePath) => ({
            filePath,
            state: 'orphaned' as const,
            createdAt: timestamp,
          }),
        ),
      )
      .onConflictDoUpdate({
        target: mediaStaging.filePath,
        set: { state: 'orphaned' },
      })
      .run();
  }

  /**
   * Attaches an already staged media object to a newly allocated post.
   * @param input - Validated content and a server-generated staged path.
   * @returns The post identifier assigned by SQLite.
   * @throws If staging is missing or any write fails. The transaction rolls back.
   */
  function createOriginal(input: OriginalPublication): number {
    return db.transaction((transaction) => {
      consumeStaging(transaction, input.filePath);

      const post = transaction
        .insert(posts)
        .values({
          userId: input.userId,
          caption: input.caption,
          publishedAt: input.publishedAt,
        })
        .returning({ id: posts.id })
        .get();
      transaction
        .insert(media)
        .values({
          ...input.file,
          postId: post.id,
          sanitizedPath: input.filePath,
          displayPath: input.filePath,
          createdAt: input.publishedAt,
        })
        .run();
      syncHashtags(transaction, post.id, input.caption);
      return post.id;
    });
  }

  function selectOriginals() {
    // Only originals own media (D19). A sourcePostId filter adds a sort.
    return db
      .select({
        post: posts,
        author: { id: users.id, username: users.username },
        visibility: users.postVisibility,
        media,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .innerJoin(media, eq(media.postId, posts.id));
  }

  function readableBy(viewerId: number) {
    return and(
      isNull(posts.deletedAt),
      isNull(users.deletedAt),
      notExists(
        db
          .select({ id: userSanctions.id })
          .from(userSanctions)
          .where(
            and(
              eq(userSanctions.userId, posts.userId),
              eq(userSanctions.sanctionType, 'ban'),
              isNull(userSanctions.liftedAt),
            ),
          ),
      ),
      notExists(
        db
          .select({ id: blocks.blockedId })
          .from(blocks)
          .where(
            or(
              and(
                eq(blocks.blockerId, viewerId),
                eq(blocks.blockedId, posts.userId),
              ),
              and(
                eq(blocks.blockedId, viewerId),
                eq(blocks.blockerId, posts.userId),
              ),
            ),
          ),
      ),
    );
  }

  function visibleTo(input: Omit<PublicationRead, 'postId'>) {
    return and(
      readableBy(input.viewerId),
      or(
        eq(posts.userId, input.viewerId),
        eq(users.postVisibility, 'public'),
        inArray(posts.userId, input.acceptedFriendIds),
      ),
    );
  }

  /** Reads the active post for a viewer before the service checks friendship. */
  function findForAccess(postId: number, viewerId: number) {
    return selectOriginals()
      .where(and(eq(posts.id, postId), readableBy(viewerId)))
      .get();
  }

  /**
   * Reads an original publication and its media under the account visibility.
   * @param input - Target, authenticated viewer and trusted accepted friends.
   * @returns The internal persistence record, or undefined if unavailable.
   */
  function findVisible(input: PublicationRead) {
    return selectOriginals()
      .where(and(visibleTo(input), eq(posts.id, input.postId)))
      .get();
  }

  /**
   * Applies visibility and a stable cursor before limiting the feed.
   * @param input - Trusted viewer and friends, validated filter, cursor and limit.
   * @returns A page ordered newest first, then by descending identifier.
   */
  function listVisible(input: PublicationFeed) {
    const { after, authorId } = input;
    return selectOriginals()
      .where(
        and(
          visibleTo(input),
          authorId === undefined ? undefined : eq(posts.userId, authorId),
          after &&
            or(
              lt(posts.publishedAt, after.publishedAt),
              and(
                eq(posts.publishedAt, after.publishedAt),
                lt(posts.id, after.id),
              ),
            ),
        ),
      )
      .orderBy(desc(posts.publishedAt), desc(posts.id))
      .limit(input.limit)
      .all();
  }

  /**
   * Writes a caption only for the current version of an active owned post.
   * @param input - Trusted actor, expected version and validated caption.
   * @returns Whether one row was updated.
   */
  function updateCaption(input: CaptionUpdate): boolean {
    return db.transaction((transaction) => {
      const result = transaction
        .update(posts)
        .set({
          caption: input.caption,
          updatedAt: input.updatedAt,
          version: sql`${posts.version} + 1`,
        })
        .where(ownedVersion(input))
        .run();
      if (result.changes !== 1) return false;
      syncHashtags(transaction, input.postId, input.caption);
      return true;
    });
  }

  /**
   * Attaches a new staged file and journals obsolete paths in one transaction.
   * @param input - Owner, expected version and validated replacement.
   * @returns False if the active owned version is no longer available.
   */
  function replaceMedia(input: MediaReplacement): boolean {
    return db.transaction((transaction) => {
      const changed = transaction
        .update(posts)
        .set({
          updatedAt: input.updatedAt,
          version: sql`${posts.version} + 1`,
        })
        .where(ownedVersion(input))
        .run();
      if (changed.changes !== 1) return false;
      const previous = transaction
        .select()
        .from(media)
        .where(eq(media.postId, input.postId))
        .get();
      if (!previous) throw new Error('Publication media is missing.');
      consumeStaging(transaction, input.filePath);
      transaction
        .update(media)
        .set({
          ...input.file,
          sanitizedPath: input.filePath,
          displayPath: input.filePath,
          transformParams: null,
          durationSeconds: null,
          createdAt: input.updatedAt,
        })
        .where(eq(media.postId, input.postId))
        .run();
      queueObsolete(transaction, previous, input.updatedAt);
      return true;
    });
  }

  /**
   * Soft deletes an original post and journals media removal atomically.
   * @param input - Owner, expected version and trusted deletion timestamp.
   * @returns False if the active owned version is no longer available.
   */
  function deleteOriginal(input: PublicationDeletion): boolean {
    return db.transaction((transaction) => {
      const changed = transaction
        .update(posts)
        .set({
          caption: null,
          deletedAt: input.deletedAt,
          deletedById: input.userId,
          version: sql`${posts.version} + 1`,
        })
        .where(ownedVersion(input))
        .run();
      if (changed.changes !== 1) return false;
      const previous = transaction
        .delete(media)
        .where(eq(media.postId, input.postId))
        .returning()
        .get();
      if (previous) queueObsolete(transaction, previous, input.deletedAt);
      transaction
        .delete(postHashtags)
        .where(eq(postHashtags.postId, input.postId))
        .run();
      transaction
        .delete(postReactions)
        .where(eq(postReactions.postId, input.postId))
        .run();
      transaction
        .delete(savedPosts)
        .where(eq(savedPosts.postId, input.postId))
        .run();
      return true;
    });
  }

  return {
    searchHashtags(input: PublicationFeed, prefix: string) {
      return searchVisibleTags(db, visibleTo(input), prefix, input.limit);
    },
    createOriginal,
    findVisible,
    findForAccess,
    listVisible,
    updateCaption,
    replaceMedia,
    deleteOriginal,
  };
}
