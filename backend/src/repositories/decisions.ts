import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import {
  notifications,
  reports,
  users,
  userSanctions as sanctions,
} from '@2stagram/shared/db';
import {
  encodePostCursor,
  profilePostsQuerySchema,
  type Decision,
  type ReportDetail,
} from '@2stagram/shared';
import { destroyByUserIdSync } from '../lib/sessions.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import { pendingRecipients } from './activity.ts';

/** Restricts account decisions to the current target of an open case. */
export function decisions(
  connection: Database.Database,
  now: () => Date,
  authorize: (viewer: number, review: boolean) => void,
  detail: (viewer: number, id: number) => ReportDetail,
) {
  const db = drizzle(connection);
  function notify(
    recipientId: number,
    target: { reportId: number } | { sanctionId: number },
  ) {
    db.insert(notifications)
      .values({
        recipientId,
        notificationType: 'moderation',
        isRead: false,
        ...target,
      })
      .run();
    pendingRecipients.getStore()?.add(recipientId);
  }
  function decide(viewer: number, id: number, input: Decision) {
    const report = detail(viewer, id);
    const instant = now().toISOString();
    if (input.action !== 'dismiss') {
      const account = report.target?.author.id ?? report.snapshot?.author.id;
      if (
        !account ||
        account === viewer ||
        !db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.id, account),
              eq(users.role, 'user'),
              isNull(users.deletedAt),
            ),
          )
          .get()
      )
        throw new PublicationError(403, 'FORBIDDEN', 'Action non autorisée.');
      if (
        input.action === 'ban' &&
        db
          .select({ id: sanctions.id })
          .from(sanctions)
          .where(
            and(
              eq(sanctions.userId, account),
              eq(sanctions.sanctionType, 'ban'),
              isNull(sanctions.liftedAt),
            ),
          )
          .get()
      )
        throw new PublicationError(
          409,
          'ALREADY_BANNED',
          'Compte déjà suspendu.',
        );
      const result = db
        .insert(sanctions)
        .values({
          userId: account,
          moderatorId: viewer,
          sanctionType: input.action,
          reason: input.reason,
          createdAt: instant,
        })
        .returning({ id: sanctions.id })
        .get();
      if (input.action === 'ban') destroyByUserIdSync(connection, account);
      notify(account, { sanctionId: result.id });
    }
    const row = db
      .update(reports)
      .set({
        status: input.action === 'dismiss' ? 'dismissed' : 'resolved',
        resolvedAt: instant,
        moderatorId: viewer,
      })
      .where(and(eq(reports.id, id), eq(reports.status, 'pending')))
      .returning({ reporter: reports.reporterId })
      .get();
    notify(row.reporter, { reportId: id });
  }
  function active(viewer: number, input: unknown) {
    authorize(viewer, true);
    const { limit, cursor } = profilePostsQuerySchema.parse(input);
    const rows = db
      .select({
        id: sanctions.id,
        username: users.username,
        type: sanctions.sanctionType,
        reason: sanctions.reason,
        createdAt: sanctions.createdAt,
      })
      .from(sanctions)
      .innerJoin(users, eq(users.id, sanctions.userId))
      .where(
        and(
          isNull(sanctions.liftedAt),
          isNull(users.deletedAt),
          cursor &&
            or(
              lt(sanctions.createdAt, cursor.at),
              and(
                eq(sanctions.createdAt, cursor.at),
                lt(sanctions.id, Number(cursor.id)),
              ),
            ),
        ),
      )
      .orderBy(desc(sanctions.createdAt), desc(sanctions.id))
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit),
      last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? encodePostCursor({ at: last.createdAt, id: last.id })
          : null,
    };
  }
  function lift(viewer: number, id: number) {
    authorize(viewer, true);
    const row = db
      .update(sanctions)
      .set({ liftedAt: now().toISOString(), liftedById: viewer })
      .where(and(eq(sanctions.id, id), isNull(sanctions.liftedAt)))
      .returning({ id: sanctions.userId })
      .get();
    if (!row)
      throw new PublicationError(
        404,
        'SANCTION_NOT_FOUND',
        'Sanction introuvable.',
      );
    if (row.id === viewer)
      throw new PublicationError(403, 'FORBIDDEN', 'Action non autorisée.');
    notify(row.id, { sanctionId: id });
  }
  return {
    decide: connection.transaction(decide).immediate,
    active: connection.transaction(active),
    lift: connection.transaction(lift).immediate,
  };
}
