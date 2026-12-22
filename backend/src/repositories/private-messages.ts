import type Database from 'better-sqlite3';
import {
  and,
  desc,
  eq,
  lt,
  ne,
  or,
  sql,
  exists,
  inArray,
  isNull,
  isNotNull,
  gt,
  gte,
  count,
  asc,
} from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  conversations as rooms,
  conversationMembers as members,
  messageAttachments as files,
  messages,
  users,
} from '@2stagram/shared/db';
import type { Position } from '../services/private-messages.ts';
import { memberAccess } from './profile.ts';
import { createConversationStore } from './conversations.ts';
import { createMessageWriteRepository } from './message-write.ts';

const peer = alias(members, 'peer');

/**
 * Reads one consistent membership snapshot, including private pairs and groups.
 * @param connection - Application database.
 * @returns Scoped pages and write adapters.
 */
export function createPrivateMessageRepository(connection: Database.Database) {
  const db = drizzle(connection);
  const { visible } = memberAccess(db);
  function allowed(viewer: number) {
    const other = db
      .select({ id: peer.userId })
      .from(peer)
      .innerJoin(users, eq(users.id, peer.userId))
      .where(
        and(
          eq(peer.conversationId, rooms.id),
          ne(peer.userId, viewer),
          visible(viewer),
        ),
      );
    return and(
      eq(members.userId, viewer),
      or(
        eq(rooms.isGroup, true),
        and(
          sql`(select count(*) from ${members} as participants where participants.conversation_id=${rooms.id})=2`,
          exists(other),
        ),
      ),
    );
  }
  function messageScope() {
    return or(
      and(eq(rooms.isGroup, true), gte(messages.sentAt, members.addedAt)),
      and(
        eq(rooms.isGroup, false),
        exists(
          db
            .select({ id: peer.userId })
            .from(peer)
            .where(
              and(
                eq(peer.conversationId, rooms.id),
                eq(peer.userId, messages.authorId),
              ),
            ),
        ),
      ),
    );
  }
  function messageRows(viewer: number) {
    return db
      .select({
        conversationId: messages.conversationId,
        messageId: messages.id,
        sentAt: messages.sentAt,
        authorId: messages.authorId,
        file: { format: files.fileFormat, size: files.sizeBytes },
        username: users.username,
        body: sql<
          string | null
        >`case when ${users.id} is not null and ${messages.deletedAt} is null then ${messages.body} end`,
        deletedAt: messages.deletedAt,
      })
      .from(messages)
      .innerJoin(rooms, eq(rooms.id, messages.conversationId))
      .innerJoin(
        members,
        and(eq(members.conversationId, rooms.id), eq(members.userId, viewer)),
      )
      .leftJoin(users, and(eq(users.id, messages.authorId), visible(viewer)))
      .leftJoin(files, eq(files.messageId, messages.id));
  }
  function unreadQuery(viewer: number, ids?: number[]) {
    return db
      .select({ id: messages.conversationId, total: count().as('total') })
      .from(messages)
      .innerJoin(rooms, eq(rooms.id, messages.conversationId))
      .innerJoin(
        members,
        and(eq(members.conversationId, rooms.id), eq(members.userId, viewer)),
      )
      .innerJoin(users, eq(users.id, messages.authorId))
      .leftJoin(files, eq(files.messageId, messages.id))
      .where(
        and(
          ids ? inArray(rooms.id, ids) : allowed(viewer),
          messageScope(),
          visible(viewer),
          ne(messages.authorId, viewer),
          isNull(messages.deletedAt),
          or(isNotNull(messages.body), isNotNull(files.id)),
          gt(
            messages.sentAt,
            sql`coalesce(${members.lastReadAt},${members.addedAt})`,
          ),
        ),
      )
      .groupBy(messages.conversationId);
  }
  function unread(viewer: number) {
    const summary = unreadQuery(viewer).as('unread_by_thread');
    return {
      unreadCount:
        db
          .select({ n: sql<number>`coalesce(sum(${summary.total}),0)` })
          .from(summary)
          .get()?.n ?? 0,
    };
  }
  function list(viewer: number, limit: number, after?: Position) {
    const boundary =
      after &&
      or(
        lt(rooms.createdAt, after.at),
        and(eq(rooms.createdAt, after.at), lt(rooms.id, after.id)),
      );
    const rows = db
      .select({
        conversationId: rooms.id,
        createdAt: rooms.createdAt,
        name: rooms.name,
        isGroup: rooms.isGroup,
        createdById: rooms.createdById,
      })
      .from(rooms)
      .innerJoin(members, eq(members.conversationId, rooms.id))
      .where(and(allowed(viewer), boundary))
      .orderBy(desc(rooms.createdAt), desc(rooms.id))
      .limit(limit)
      .all();
    if (!rows.length) return [];
    const ids = rows.map((row) => row.conversationId);
    const people = db
      .select({
        conversationId: members.conversationId,
        userId: members.userId,
        username: users.username,
        addedAt: members.addedAt,
      })
      .from(members)
      .leftJoin(users, and(eq(users.id, members.userId), visible(viewer)))
      .where(inArray(members.conversationId, ids))
      .orderBy(asc(members.addedAt), asc(members.userId))
      .all();
    const unread = unreadQuery(viewer, ids).all();
    const latest = db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.conversationId, rooms.id), messageScope()))
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(1);
    const previews = messageRows(viewer)
      .where(and(inArray(rooms.id, ids), eq(messages.id, latest)))
      .all();
    return rows.map((row) => ({
      ...row,
      unreadCount: unread.find((u) => u.id === row.conversationId)?.total ?? 0,
      members: people
        .filter((p) => p.conversationId === row.conversationId)
        .map(({ userId, username, addedAt }) => ({
          userId,
          username,
          addedAt,
        })),
      last: previews.find((p) => p.conversationId === row.conversationId),
    }));
  }
  function history(
    viewer: number,
    id: number,
    limit: number,
    after?: Position,
  ) {
    const room = db
      .select({ id: rooms.id })
      .from(rooms)
      .innerJoin(members, eq(members.conversationId, rooms.id))
      .where(and(allowed(viewer), eq(rooms.id, id)))
      .get();
    if (!room) return undefined;
    const boundary =
      after &&
      or(
        lt(messages.sentAt, after.at),
        and(eq(messages.sentAt, after.at), lt(messages.id, after.id)),
      );
    return messageRows(viewer)
      .where(and(eq(messages.conversationId, id), messageScope(), boundary))
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(limit)
      .all();
  }
  return {
    unread,
    list: connection.transaction(list),
    history: connection.transaction(history),
    writes: createMessageWriteRepository(connection),
    rooms: createConversationStore(connection),
  };
}
