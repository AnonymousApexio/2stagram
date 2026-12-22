import type Database from 'better-sqlite3';
import { and, eq, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { conversationMembers, notifications, users } from '@2stagram/shared/db';
import { memberAccess } from './profile.ts';
import { pendingRecipients } from './activity.ts';

/** Records message alerts for current recipients without copying any private text. */
export function notifyMessage(
  connection: Database.Database,
  conversationId: number,
  messageId: number,
  actorId: number,
) {
  const db = drizzle(connection);
  const rows = db
    .select({ id: users.id })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        ne(users.id, actorId),
        memberAccess(db).visible(actorId),
      ),
    )
    .all();
  for (const { id: recipientId } of rows) {
    db.insert(notifications)
      .values({
        actorId,
        recipientId,
        notificationType: 'message',
        messageId,
        isRead: false,
      })
      .run();
    pendingRecipients.getStore()?.add(recipientId);
  }
}
