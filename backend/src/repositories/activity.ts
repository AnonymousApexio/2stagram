import type Database from 'better-sqlite3';
import { AsyncLocalStorage } from 'node:async_hooks';
import { notifications } from '@2stagram/shared/db';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { and, eq } from 'drizzle-orm';

/** Request-local recipients. The HTTP observer flushes these only after success. */
export const pendingRecipients = new AsyncLocalStorage<Set<number>>();
type Target =
  { postId: number; commentId?: never } | { commentId: number; postId?: never };

/** Writes a notification inside the calling mutation's transaction. */
export function recordActivity(
  connection: Database.Database,
  actorId: number,
  recipientId: number,
  notificationType: 'like' | 'comment' | 'reply',
  target: Target,
) {
  if (actorId === recipientId) return;
  const db = drizzle(connection);
  if (notificationType === 'like') {
    const liked = db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.actorId, actorId),
          eq(notifications.recipientId, recipientId),
          eq(notifications.notificationType, 'like'),
          target.postId !== undefined
            ? eq(notifications.postId, target.postId)
            : eq(notifications.commentId, target.commentId),
        ),
      )
      .get();
    if (liked) return;
  }
  db.insert(notifications)
    .values({
      actorId,
      recipientId,
      notificationType,
      isRead: false,
      ...target,
    })
    .run();
  pendingRecipients.getStore()?.add(recipientId);
}
