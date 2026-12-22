import type Database from 'better-sqlite3';
import { and, eq, isNull, isNotNull, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { comments, media, posts, users } from '@2stagram/shared/db';
import type { CreateReport, ReportTarget } from '@2stagram/shared';
import { memberAccess } from './profile.ts';
import { createPublicationPersistence } from './publication-persistence.ts';
import { createPublicationRepository } from './publication-repository.ts';

type Target = Pick<CreateReport, 'targetType' | 'targetId'>;
const author = { id: users.id, username: users.username };

/**
 * Keeps ordinary submission checks separate from the pending report projection.
 * @param connection - Same connection as the report transaction.
 * @param now - Publication adapter clock.
 * @returns Submission and review target readers, internal to the report store.
 */
export function reportTargets(connection: Database.Database, now: () => Date) {
  const db = drizzle(connection);
  const members = memberAccess(db);
  const access = createPublicationPersistence(connection);
  const { acceptedFriendIds } = createPublicationRepository(connection, now);
  function post(id: number, viewer: number | 'review') {
    const scope =
      viewer === 'review'
        ? isNull(posts.deletedAt)
        : access.visibleTo({
            viewerId: viewer,
            acceptedFriendIds: acceptedFriendIds(String(viewer)).map(Number),
          });
    return db
      .select({
        author,
        text: posts.caption,
        createdAt: posts.publishedAt,
        mediaType: media.mediaType,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .leftJoin(media, eq(media.postId, posts.id))
      .where(
        and(
          eq(posts.id, id),
          scope,
          isNull(users.deletedAt),
          viewer === 'review'
            ? undefined
            : or(isNotNull(posts.sourcePostId), isNotNull(media.id)),
        ),
      )
      .get();
  }
  function comment(id: number, viewer: number | 'review') {
    return db
      .select({
        author,
        text: comments.body,
        createdAt: comments.createdAt,
        postId: comments.postId,
        parentId: comments.parentCommentId,
      })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.userId))
      .where(
        and(
          eq(comments.id, id),
          isNull(comments.deletedAt),
          viewer === 'review'
            ? isNull(users.deletedAt)
            : members.visible(viewer),
        ),
      )
      .get();
  }
  function target(
    input: Target,
    viewer: number | 'review',
  ): ReportTarget | null {
    const { targetType, targetId } = input;
    if (targetType === 'post') {
      const row = post(targetId, viewer);
      return row ? { ...input, ...row } : null;
    }
    if (targetType === 'user') {
      const row = db
        .select({ author, text: users.bio, createdAt: users.createdAt })
        .from(users)
        .where(
          and(
            eq(users.id, targetId),
            viewer === 'review'
              ? isNull(users.deletedAt)
              : members.visible(viewer),
          ),
        )
        .get();
      return row ? { ...input, ...row, mediaType: null } : null;
    }
    const row = comment(targetId, viewer);
    if (!row) return null;
    if (viewer !== 'review') {
      if (!post(row.postId, viewer)) return null;
      if (
        row.parentId !== null &&
        comment(row.parentId, viewer)?.postId !== row.postId
      )
        return null;
    }
    return {
      ...input,
      author: row.author,
      text: row.text,
      createdAt: row.createdAt,
      mediaType: null,
    };
  }
  function context(commentId: number) {
    return (
      db
        .select({ postId: posts.id, caption: posts.caption })
        .from(comments)
        .innerJoin(posts, eq(posts.id, comments.postId))
        .where(and(eq(comments.id, commentId), isNull(posts.deletedAt)))
        .get() ?? null
    );
  }
  return { target, context };
}
