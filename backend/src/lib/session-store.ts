/**
 * @fileoverview Store express-session persisté dans la table SQLite `sessions`.
 */

import { sessions } from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import session from 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
  }
}

const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function computeExpiresAt(sessionData: session.SessionData): string {
  const rawExpires = sessionData.cookie?.expires;
  if (rawExpires instanceof Date) {
    return rawExpires.toISOString();
  }
  if (typeof rawExpires === 'string') {
    const parsed = Date.parse(rawExpires);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  const maxAge = sessionData.cookie?.maxAge;
  const ttl =
    typeof maxAge === 'number' && Number.isFinite(maxAge)
      ? maxAge
      : DEFAULT_SESSION_TTL_MS;
  return new Date(Date.now() + ttl).toISOString();
}

/**
 * Store `express-session` adossé à `better-sqlite3` et Drizzle.
 */
export class SqliteSessionStore extends session.Store {
  private readonly db;

  constructor(database: Database.Database) {
    super();
    this.db = drizzle({ client: database });
  }

  override get(
    sid: string,
    callback: (err?: unknown, sessionData?: session.SessionData | null) => void,
  ): void {
    try {
      const row =
        this.db
          .select({ data: sessions.data, expiresAt: sessions.expiresAt })
          .from(sessions)
          .where(eq(sessions.sid, sid))
          .all()[0] ?? null;

      if (!row) {
        callback(null, null);
        return;
      }
      if (Date.parse(row.expiresAt) <= Date.now()) {
        this.db.delete(sessions).where(eq(sessions.sid, sid)).run();
        callback(null, null);
        return;
      }
      const parsed = JSON.parse(row.data) as session.SessionData;
      callback(null, parsed);
    } catch (error) {
      callback(error);
    }
  }

  override set(
    sid: string,
    sessionData: session.SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    try {
      const serialized = JSON.stringify(sessionData);
      const expiresAt = computeExpiresAt(sessionData);
      this.db
        .insert(sessions)
        .values({ sid, data: serialized, expiresAt })
        .onConflictDoUpdate({
          target: sessions.sid,
          set: { data: serialized, expiresAt },
        })
        .run();
      callback?.(null);
    } catch (error) {
      callback?.(error);
    }
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    try {
      this.db.delete(sessions).where(eq(sessions.sid, sid)).run();
      callback?.(null);
    } catch (error) {
      callback?.(error);
    }
  }

  override touch(
    sid: string,
    sessionData: session.SessionData,
    callback?: () => void,
  ): void {
    try {
      const expiresAt = computeExpiresAt(sessionData);
      this.db
        .update(sessions)
        .set({ expiresAt })
        .where(eq(sessions.sid, sid))
        .run();
    } finally {
      callback?.();
    }
  }
}
