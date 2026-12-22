import { notifyMessage } from './message-alerts.ts';
import { consumeStaging, mediaFields } from './staged-media.ts';
import type { StoredMedia } from '../services/publication-types.ts';
import type Database from 'better-sqlite3';
import {
  and,
  or,
  gte,
  desc,
  eq,
  inArray,
  isNull,
  isNotNull,
} from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  conversations,
  conversationMembers as members,
  messageAttachments as files,
  mediaStaging,
  messages,
  users,
} from '@2stagram/shared/db';
import { memberAccess } from './profile.ts';

/** Supplies synchronous reads and writes sharing one SQLite connection. */
export function createMessageWriteRepository(connection: Database.Database) {
  const db = drizzle({ client: connection });
  const { active, visible } = memberAccess(db);
  function participants(conversationId: number) {
    return db
      .select({
        id: members.userId,
        isGroup: conversations.isGroup,
        addedAt: members.addedAt,
        readAt: members.lastReadAt,
      })
      .from(members)
      .innerJoin(conversations, eq(members.conversationId, conversations.id))
      .where(eq(members.conversationId, conversationId))
      .all();
  }
  function account(id: number, viewer?: number) {
    return db
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, id), viewer === undefined ? active : visible(viewer)),
      )
      .get();
  }
  function latest(conversationId: number) {
    return db
      .select({ at: messages.sentAt })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(1)
      .get()?.at;
  }
  function target(
    conversationId: number,
    viewer: number,
    scope: { since?: string; authors?: number[] },
    id?: number,
  ) {
    return db
      .select({
        at: messages.sentAt,
        authorId: messages.authorId,
        file: {
          key: files.filePath,
          format: files.fileFormat,
          size: files.sizeBytes,
        },
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.authorId))
      .leftJoin(files, eq(files.messageId, messages.id))
      .where(
        and(
          eq(messages.conversationId, conversationId),
          visible(viewer),
          scope.authors && inArray(messages.authorId, scope.authors),
          scope.since ? gte(messages.sentAt, scope.since) : undefined,
          isNull(messages.deletedAt),
          or(isNotNull(messages.body), isNotNull(files.id)),
          id === undefined ? undefined : eq(messages.id, id),
        ),
      )
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(1)
      .get();
  }
  function erase(id: number) {
    const removed = db
      .delete(files)
      .where(eq(files.messageId, id))
      .returning({ key: files.filePath })
      .get();
    if (removed)
      db.insert(mediaStaging)
        .values({ filePath: removed.key, state: 'orphaned' })
        .onConflictDoUpdate({
          target: mediaStaging.filePath,
          set: { state: 'orphaned' },
        })
        .run();
    db.update(messages)
      .set({ body: null, deletedAt: new Date().toISOString() })
      .where(eq(messages.id, id))
      .run();
    return removed?.key;
  }
  function attach(messageId: number, file: StoredMedia, createdAt: string) {
    db.insert(files)
      .values({
        messageId,
        filePath: file.key,
        ...mediaFields(file),
        createdAt,
      })
      .run();
    consumeStaging(db, file.key);
  }
  function insert(row: typeof messages.$inferInsert) {
    const id = Number(db.insert(messages).values(row).run().lastInsertRowid);
    notifyMessage(connection, row.conversationId, id, row.authorId);
    return id;
  }
  function mark(conversationId: number, viewer: number, at: string) {
    db.update(members)
      .set({ lastReadAt: at })
      .where(
        and(
          eq(members.conversationId, conversationId),
          eq(members.userId, viewer),
        ),
      )
      .run();
  }
  function immediate<T>(operation: () => T) {
    return connection.transaction(operation).immediate();
  }
  return {
    attach,
    erase,
    participants,
    account,
    latest,
    target,
    insert,
    mark,
    immediate,
  };
}
