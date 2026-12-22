/**
 * @fileoverview Express session store persisted in the SQLite `sessions` table.
 */

import { sessions } from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import session from 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    createdAtMs?: number;
  }
}

export const SESSION_COOKIE_NAME = '2stagram.sid';
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const ABSOLUTE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function lifetimeMs(data: session.SessionData): number {
  const started = data.createdAtMs;
  if (typeof started !== 'number' || !Number.isFinite(started)) return 0;
  return Math.min(
    SESSION_MAX_AGE_MS,
    started + ABSOLUTE_MAX_AGE_MS - Date.now(),
  );
}

function computeExpiresAt(data: session.SessionData): string {
  return new Date(Date.now() + lifetimeMs(data)).toISOString();
}

/**
 * `express-session` store backed by `better-sqlite3` and Drizzle.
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
      const parsed = JSON.parse(row.data) as session.SessionData;
      const remaining = lifetimeMs(parsed);
      if (Date.parse(row.expiresAt) <= Date.now() || remaining <= 0) {
        this.db.delete(sessions).where(eq(sessions.sid, sid)).run();
        callback(null, null);
        return;
      }
      // express-session uses originalMaxAge to renew the browser cookie.
      parsed.cookie.originalMaxAge = remaining;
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
    callback?: (err?: unknown) => void,
  ): void {
    try {
      const expiresAt = computeExpiresAt(sessionData);
      this.db
        .update(sessions)
        .set({ expiresAt })
        .where(eq(sessions.sid, sid))
        .run();
    } catch (error) {
      callback?.(error);
      return;
    }
    callback?.();
  }
}
