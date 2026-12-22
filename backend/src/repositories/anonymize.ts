import type Database from 'better-sqlite3';
import { and, or, eq, ne, isNull, inArray, asc, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  users,
  friendships,
  blocks,
  passwordResetTokens,
  savedPosts,
  postReactions,
  commentReactions,
  comments,
  posts,
  reports,
  media,
  mediaStaging,
  messages,
  messageAttachments,
  conversations,
  conversationMembers as members,
  notifications,
} from '@2stagram/shared/db';
import { createPublicationPersistence } from './publication-persistence.ts';

/** Records unreferenced storage keys before their post-commit removal. */
export function orphan(connection: Database.Database, filePath: string) {
  drizzle(connection)
    .insert(mediaStaging)
    .values({ filePath, state: 'orphaned' })
    .onConflictDoUpdate({
      target: mediaStaging.filePath,
      set: { state: 'orphaned' },
    })
    .run();
}

function leaveGroups(connection: Database.Database, id: number) {
  const db = drizzle(connection);
  const groups = db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.createdById, id), eq(conversations.isGroup, true)),
    )
    .all();
  for (const group of groups) {
    const next = db
      .select({ id: members.userId })
      .from(members)
      .where(and(eq(members.conversationId, group.id), ne(members.userId, id)))
      .orderBy(asc(members.addedAt), asc(members.userId))
      .get();
    if (next)
      db.update(conversations)
        .set({ createdById: next.id })
        .where(eq(conversations.id, group.id))
        .run();
  }
  db.delete(members).where(eq(members.userId, id)).run();
}

function removeContents(connection: Database.Database, id: number, at: string) {
  const db = drizzle(connection);
  const persistence = createPublicationPersistence(connection);
  const ownPosts = db
    .select({ id: posts.id, version: posts.version })
    .from(posts)
    .where(and(eq(posts.userId, id), isNull(posts.deletedAt)))
    .all();
  for (const row of ownPosts) {
    if (
      !persistence.deleteOriginal({
        postId: row.id,
        userId: id,
        expectedVersion: row.version,
        deletedAt: at,
      })
    )
      throw new Error('Post removal failed');
  }
  const authored = db
    .select({ id: comments.id })
    .from(comments)
    .where(eq(comments.userId, id));
  db.delete(commentReactions)
    .where(
      or(
        eq(commentReactions.userId, id),
        inArray(commentReactions.commentId, authored),
      ),
    )
    .run();
  db.update(comments)
    .set({ body: null, deletedAt: at, deletedById: id })
    .where(and(eq(comments.userId, id), isNull(comments.deletedAt)))
    .run();
  const sent = db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.authorId, id));
  const removed = db
    .delete(messageAttachments)
    .where(inArray(messageAttachments.messageId, sent))
    .returning({ key: messageAttachments.filePath })
    .all();
  db.update(messages)
    .set({ body: null, deletedAt: at })
    .where(and(eq(messages.authorId, id), isNull(messages.deletedAt)))
    .run();
  return removed.map((row) => row.key);
}

/**
 * Anonymizes the current account within the caller's locked session transaction.
 * @param connection - Application connection.
 * @param id - Verified member.
 * @param avatar - Previous private avatar key.
 * @returns Keys to clean after commit.
 */
export function anonymize(
  connection: Database.Database,
  id: number,
  avatar: string | null,
) {
  const db = drizzle(connection),
    at = new Date().toISOString();
  const authored = db
    .select({ id: comments.id })
    .from(comments)
    .where(eq(comments.userId, id));
  const ownPosts = db
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.userId, id));
  const files = db
    .select({ a: media.displayPath, b: media.sanitizedPath })
    .from(media)
    .where(inArray(media.postId, ownPosts))
    .all();
  db.update(reports)
    .set({ targetSnapshot: null })
    .where(
      and(
        ne(reports.status, 'pending'),
        or(
          eq(reports.reportedUserId, id),
          inArray(reports.postId, ownPosts),
          inArray(reports.commentId, authored),
          sql`case when json_valid(${reports.targetSnapshot}) then json_extract(${reports.targetSnapshot}, '$.author.id') = ${id} else 0 end`,
        ),
      ),
    )
    .run();
  db.update(reports)
    .set({ reportedUserId: null })
    .where(eq(reports.reportedUserId, id))
    .run();
  db.update(reports)
    .set({ commentId: null })
    .where(inArray(reports.commentId, authored))
    .run();
  db.update(notifications)
    .set({ actorId: null })
    .where(eq(notifications.actorId, id))
    .run();
  db.delete(passwordResetTokens)
    .where(eq(passwordResetTokens.userId, id))
    .run();
  db.delete(friendships)
    .where(or(eq(friendships.lowUserId, id), eq(friendships.highUserId, id)))
    .run();
  db.delete(blocks)
    .where(or(eq(blocks.blockerId, id), eq(blocks.blockedId, id)))
    .run();
  db.delete(savedPosts).where(eq(savedPosts.userId, id)).run();
  db.delete(postReactions).where(eq(postReactions.userId, id)).run();
  leaveGroups(connection, id);
  const keys = removeContents(connection, id, at);
  if (avatar) keys.push(avatar);
  for (const key of keys) orphan(connection, key);
  db.update(users)
    .set({
      username: 'deleted_user_' + id,
      email: null,
      phone: null,
      passwordHash: '',
      avatarPath: null,
      bio: null,
      deletedAt: at,
    })
    .where(eq(users.id, id))
    .run();
  return [...new Set([...keys, ...files.flatMap((row) => [row.a, row.b])])];
}
