import { decisions } from './decisions.ts';
import type Database from 'better-sqlite3';
import { and, asc, eq, gt, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { reports, users } from '@2stagram/shared/db';
import {
  reportTargetSchema,
  type CreateReport,
  type ReportCreated,
  type ReportTarget,
  type profilePostsQuerySchema,
} from '@2stagram/shared';
import { memberAccess } from './profile.ts';
import { reportTargets } from './report-targets.ts';
import { PublicationError } from '../lib/publication-errors.ts';

const summary = {
  reportId: reports.id,
  targetType: reports.targetType,
  reason: reports.reason,
  reportedAt: reports.reportedAt,
};
const pending = eq(reports.status, 'pending');
function evidence(
  raw: string | null,
  type: ReportTarget['targetType'],
  id: number | null,
) {
  if (!raw) return null;
  try {
    const value = reportTargetSchema.parse(JSON.parse(raw));
    return value.targetType === type && (id === null || value.targetId === id)
      ? value
      : null;
  } catch {
    return null;
  }
}
/**
 * Restricts review to pending reports and their immediate context.
 * @param connection - Migrated SQLite database.
 * @param now - Server UTC clock.
 * @returns Atomic submission and read-only review operations.
 */
export function createReportRepository(
  connection: Database.Database,
  now: () => Date,
) {
  const db = drizzle(connection);
  const { active } = memberAccess(db);
  const targets = reportTargets(connection, now);
  function authorize(viewer: number, review = false) {
    const user = db
      .select({ role: users.role })
      .from(users)
      .where(and(eq(users.id, viewer), active))
      .get();
    if (!user)
      throw new PublicationError(
        401,
        'AUTHENTICATION_FAILED',
        'Connexion requise.',
      );
    if (review && user.role !== 'moderator' && user.role !== 'admin')
      throw new PublicationError(403, 'FORBIDDEN', 'Accès refusé.');
  }
  function create(
    reporterId: number,
    { targetType, targetId, reason, details }: CreateReport,
  ): ReportCreated {
    authorize(reporterId);
    const target = targets.target({ targetType, targetId }, reporterId);
    if (!target)
      throw new PublicationError(
        404,
        'REPORT_TARGET_NOT_FOUND',
        'Cible introuvable.',
      );
    const row = db
      .insert(reports)
      .values({
        reporterId,
        targetType,
        reason,
        details,
        postId: targetType === 'post' ? targetId : null,
        commentId: targetType === 'comment' ? targetId : null,
        reportedUserId: targetType === 'user' ? targetId : null,
        targetSnapshot: JSON.stringify(reportTargetSchema.parse(target)),
        reportedAt: now().toISOString(),
        status: 'pending',
      })
      .onConflictDoNothing()
      .returning({ reportId: reports.id, reportedAt: reports.reportedAt })
      .get();
    if (!row)
      throw new PublicationError(
        409,
        'REPORT_ALREADY_EXISTS',
        'Signalement déjà enregistré.',
      );
    return { ...row, status: 'pending' };
  }
  function list(
    viewer: number,
    { cursor, limit }: ReturnType<typeof profilePostsQuerySchema.parse>,
  ) {
    authorize(viewer, true);
    const after =
      cursor &&
      or(
        gt(reports.reportedAt, cursor.at),
        and(eq(reports.reportedAt, cursor.at), gt(reports.id, cursor.id)),
      );
    return db
      .select(summary)
      .from(reports)
      .where(and(pending, after))
      .orderBy(asc(reports.reportedAt), asc(reports.id))
      .limit(limit + 1)
      .all();
  }
  function detail(viewer: number, id: number) {
    authorize(viewer, true);
    const row = db
      .select({
        ...summary,
        details: reports.details,
        raw: reports.targetSnapshot,
        postId: reports.postId,
        commentId: reports.commentId,
        userId: reports.reportedUserId,
      })
      .from(reports)
      .where(and(pending, eq(reports.id, id)))
      .get();
    if (!row)
      throw new PublicationError(
        404,
        'REPORT_NOT_FOUND',
        'Signalement introuvable.',
      );
    const { raw, postId, commentId, userId, ...result } = row;
    const targetId = postId ?? commentId ?? userId;
    const target =
      targetId === null
        ? null
        : targets.target({ targetType: row.targetType, targetId }, 'review');
    return {
      ...result,
      snapshot: evidence(raw, row.targetType, targetId),
      target,
      context: commentId !== null && target ? targets.context(commentId) : null,
    };
  }
  return {
    ...decisions(connection, now, authorize, detail),
    create: connection.transaction(create).immediate,
    list: connection.transaction(list),
    detail: connection.transaction(detail),
  };
}
