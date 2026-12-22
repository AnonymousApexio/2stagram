import type Database from 'better-sqlite3';
import {
  and,
  desc,
  eq,
  lt,
  or,
  notExists,
  exists,
  isNull,
  ne,
  sql,
  count,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  conversations,
  conversationMembers,
  messages,
  notifications as inbox,
  users,
  blocks,
  comments,
  posts,
  media,
  friendships,
} from '@2stagram/shared/db';
import type { profilePostsQuerySchema } from '@2stagram/shared';
import { memberAccess } from './profile.ts';

/**
 * Applies the same recipient and block checks before pagination, counting and updates.
 * @param connection - Migrated application database.
 * @returns Scoped notification queries and single-row read operation.
 */
export function createNotificationRepository(connection: Database.Database) {
  const db = drizzle(connection);
  const { active, visible } = memberAccess(db);
  function scope(viewer: number) {
    return and(
      eq(inbox.recipientId, viewer),
      exists(
        db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, viewer), active)),
      ),
      notExists(
        db
          .select({ id: blocks.blockerId })
          .from(blocks)
          .where(
            or(
              and(
                eq(blocks.blockerId, viewer),
                eq(blocks.blockedId, inbox.actorId),
              ),
              and(
                eq(blocks.blockedId, viewer),
                eq(blocks.blockerId, inbox.actorId),
              ),
            ),
          ),
      ),
    );
  }
  function accessiblePosts(viewer: number) {
    const friends = db
      .select({ id: friendships.lowUserId })
      .from(friendships)
      .where(
        and(
          eq(friendships.status, 'accepted'),
          or(
            and(
              eq(friendships.lowUserId, viewer),
              eq(friendships.highUserId, posts.userId),
            ),
            and(
              eq(friendships.highUserId, viewer),
              eq(friendships.lowUserId, posts.userId),
            ),
          ),
        ),
      );
    return db
      .select({ id: posts.id })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .innerJoin(media, eq(media.postId, posts.id))
      .where(
        and(
          isNull(posts.deletedAt),
          visible(viewer),
          or(
            eq(posts.userId, viewer),
            eq(users.postVisibility, 'public'),
            exists(friends),
          ),
        ),
      )
      .as('accessible_posts');
  }
  function visibleComments(viewer: number) {
    const root = alias(comments, 'root');
    const parent = db
      .select({ id: root.id })
      .from(root)
      .innerJoin(users, eq(users.id, root.userId))
      .where(
        and(
          eq(root.id, comments.parentCommentId),
          eq(root.postId, comments.postId),
          visible(viewer),
        ),
      );
    return db
      .select({ id: comments.id, postId: comments.postId })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.userId))
      .where(
        and(
          isNull(comments.deletedAt),
          visible(viewer),
          or(isNull(comments.parentCommentId), exists(parent)),
        ),
      )
      .as('visible_comments');
  }
  function list(
    viewer: number,
    { cursor, limit }: ReturnType<typeof profilePostsQuerySchema.parse>,
  ) {
    const after =
      cursor &&
      or(
        lt(inbox.createdAt, cursor.at),
        and(eq(inbox.createdAt, cursor.at), lt(inbox.id, cursor.id)),
      );
    const targets = accessiblePosts(viewer);
    const sources = visibleComments(viewer);
    return db
      .select({
        id: inbox.id,
        conversationId: conversationMembers.conversationId,
        type: inbox.notificationType,
        actor: { id: users.id, username: users.username },
        postId: targets.id,
        isRead: inbox.isRead,
        createdAt: inbox.createdAt,
      })
      .from(inbox)
      .leftJoin(
        users,
        and(
          eq(users.id, inbox.actorId),
          ne(inbox.notificationType, 'moderation'),
          eq(users.role, 'user'),
          active,
        ),
      )
      .leftJoin(
        messages,
        and(eq(inbox.messageId, messages.id), isNull(messages.deletedAt)),
      )
      .leftJoin(conversations, eq(conversations.id, messages.conversationId))
      .leftJoin(
        conversationMembers,
        and(
          eq(conversationMembers.conversationId, messages.conversationId),
          eq(conversationMembers.userId, viewer),
          or(
            eq(conversations.isGroup, false),
            sql`${messages.sentAt} >= ${conversationMembers.addedAt}`,
          ),
        ),
      )
      .leftJoin(sources, eq(sources.id, inbox.commentId))
      .leftJoin(
        targets,
        eq(targets.id, sql`coalesce(${inbox.postId},${sources.postId})`),
      )
      .where(and(scope(viewer), after))
      .orderBy(desc(inbox.createdAt), desc(inbox.id))
      .limit(limit + 1)
      .all();
  }
  function unread(viewer: number) {
    return db
      .select({ unreadCount: count() })
      .from(inbox)
      .where(and(scope(viewer), eq(inbox.isRead, false)))
      .get();
  }
  function mark(viewer: number, id: number) {
    return db
      .update(inbox)
      .set({ isRead: true })
      .where(and(scope(viewer), eq(inbox.id, id)))
      .run().changes;
  }
  return { list, unread, mark };
}
