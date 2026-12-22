import { createCollections } from './post-collections.ts';
import { mediaFields } from './staged-media.ts';
import { createFrameReader } from './reshare-reads.ts';
import { createReshareWriter } from './reshares.ts';
import { serializePost } from '../services/publication-access.ts';
import {
  friendships,
  messageAttachments,
  media,
  mediaStaging,
  users,
} from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type {
  FeedQuery,
  PublicationRepository,
  StoredPost,
} from '../services/publication-types.ts';
import { createPublicationClaims } from './publication-claims.ts';
import { createPublicationPersistence } from './publication-persistence.ts';

const STAGING_DELAY_MS = 3_600_000;
const iso = (time: number) => new Date(time).toISOString();
type Row = NonNullable<
  ReturnType<ReturnType<typeof createPublicationPersistence>['findForAccess']>
>;

function stored(row: Row): StoredPost {
  return {
    id: row.post.id,
    user_id: String(row.post.userId),
    author: row.author,
    caption: row.post.caption,
    visibility: row.visibility,
    createdAt: row.post.publishedAt,
    updatedAt: row.post.updatedAt ?? row.post.publishedAt,
    version: row.post.version,
    media: {
      key: row.media.displayPath,
      size: row.media.sizeBytes,
      mimeType: row.media.fileFormat === 'mp4' ? 'video/mp4' : 'image/webp',
      width: row.media.width,
      height: row.media.height,
    },
  };
}

/** Adapts the publication service to the migrated SQLite database. */
export function createPublicationRepository(
  connection: Database.Database,
  now: () => Date,
) {
  const db = drizzle({ client: connection });
  const persistence = createPublicationPersistence(connection);
  const claims = createPublicationClaims(connection);
  const reader = createFrameReader(connection, (row) =>
    serializePost(stored(row)),
  );
  const repository: PublicationRepository = {
    collections: createCollections(
      connection,
      now,
      acceptedFriendIds,
      reader,
      (row) => serializePost(stored(row)),
    ),
    reshare: createReshareWriter(connection, now, acceptedFriendIds),
    findFrame(id, viewerId) {
      return reader.frames(
        { viewerId, friendIds: acceptedFriendIds(viewerId), limit: 1 },
        id,
      )[0];
    },
    getPublicationVisibility(userId) {
      return (
        db
          .select({ visibility: users.postVisibility })
          .from(users)
          .where(eq(users.id, Number(userId)))
          .get()?.visibility ?? 'public'
      );
    },
    updatePublicationVisibility({ userId, visibility }) {
      db.update(users)
        .set({ postVisibility: visibility })
        .where(and(eq(users.id, Number(userId)), isNull(users.deletedAt)))
        .run();
    },
    find(id, viewerId) {
      const row = persistence.findForAccess(id, Number(viewerId));
      return row && stored(row);
    },
    trending: persistence.trending,
    searchHashtags(query, prefix) {
      return persistence.searchHashtags(
        {
          viewerId: Number(query.viewerId),
          acceptedFriendIds: query.friendIds.map(Number),
          limit: query.limit,
        },
        prefix,
      );
    },
    list: connection.transaction((query: FeedQuery) => {
      const originals = persistence
        .listVisible({
          hashtag: query.hashtag,
          viewerId: query.viewerId === null ? null : Number(query.viewerId),
          acceptedFriendIds: query.friendIds.map(Number),
          authorId:
            query.user_id === undefined ? undefined : Number(query.user_id),
          after: query.after
            ? { id: Number(query.after.id), publishedAt: query.after.at }
            : undefined,
          limit: query.limit,
        })
        .map(stored);
      return reader.merge(query, originals);
    }),
    comments: () => [],
    claimCreation: claims.claimCreation,
    refreshCreation: claims.refreshCreation,
    releaseCreation: claims.releaseCreation,
    completeCreation(claim, post) {
      return claims.complete(claim, () => {
        const userId = Number(claim.userId);
        const id = persistence.createOriginal({
          userId,
          caption: post.caption,
          publishedAt: post.createdAt,
          filePath: post.media.key,
          file: mediaFields(post.media),
        });
        const row = persistence.findForAccess(id, userId);
        if (!row) throw new Error('Committed publication is unavailable.');
        return { id, value: stored(row) };
      });
    },
    update(post, expectedVersion, obsoleteKey) {
      const input = {
        postId: post.id,
        userId: Number(post.user_id),
        expectedVersion,
        updatedAt: post.updatedAt,
      };
      return obsoleteKey
        ? persistence.replaceMedia({
            ...input,
            filePath: post.media.key,
            file: mediaFields(post.media),
          })
        : persistence.updateCaption({ ...input, caption: post.caption });
    },
    delete(postId, userId, expectedVersion) {
      return persistence.deleteOriginal({
        postId,
        userId: Number(userId),
        expectedVersion,
        deletedAt: now().toISOString(),
      });
    },
    queueCleanup(job) {
      db.insert(mediaStaging)
        .values({
          filePath: job.key,
          state: 'staged',
          createdAt: iso(job.notBefore - STAGING_DELAY_MS),
        })
        .run();
    },
    pendingCleanup(at, limit) {
      return db
        .select()
        .from(mediaStaging)
        .where(
          or(
            and(
              eq(mediaStaging.state, 'orphaned'),
              lte(mediaStaging.createdAt, iso(at)),
            ),
            and(
              eq(mediaStaging.state, 'staged'),
              lte(mediaStaging.createdAt, iso(at - STAGING_DELAY_MS)),
            ),
          ),
        )
        .orderBy(asc(mediaStaging.createdAt))
        .limit(limit)
        .all()
        .map((row) => ({
          key: row.filePath,
          notBefore:
            Date.parse(row.createdAt) +
            (row.state === 'staged' ? STAGING_DELAY_MS : 0),
        }));
    },
    finishCleanup(key) {
      db.delete(mediaStaging).where(eq(mediaStaging.filePath, key)).run();
    },
    isMediaReferenced(key) {
      return (
        db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.avatarPath, key))
          .get() !== undefined ||
        db
          .select({ id: media.id })
          .from(media)
          .where(or(eq(media.sanitizedPath, key), eq(media.displayPath, key)))
          .get() !== undefined ||
        db
          .select({ id: messageAttachments.id })
          .from(messageAttachments)
          .where(eq(messageAttachments.filePath, key))
          .get() !== undefined
      );
    },
  };
  function acceptedFriendIds(viewerId: string): string[] {
    const viewer = Number(viewerId);
    return db
      .select({ low: friendships.lowUserId, high: friendships.highUserId })
      .from(friendships)
      .where(
        and(
          eq(friendships.status, 'accepted'),
          or(
            eq(friendships.lowUserId, viewer),
            eq(friendships.highUserId, viewer),
          ),
        ),
      )
      .all()
      .map((row) => String(row.low === viewer ? row.high : row.low));
  }
  return { repository, acceptedFriendIds };
}
