import type Database from 'better-sqlite3';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { users, passwordResetTokens as tokens } from '@2stagram/shared/db';
import { destroyByUserIdSync } from '../lib/sessions.ts';
import { memberAccess } from './profile.ts';

const LIFETIME_MS = 10 * 60 * 1000;

/** Shares the application connection so token consumption and D64 roll back together. */
export function createResetStore(connection: Database.Database) {
  const db = drizzle(connection);
  const { active } = memberAccess(db);
  function clear(id: number) {
    db.delete(tokens).where(eq(tokens.userId, id)).run();
  }
  function issue(email: string, tokenHash: string) {
    const user = db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, email), active))
      .get();
    if (!user) return false;
    const now = Date.now();
    clear(user.id);
    db.insert(tokens)
      .values({
        userId: user.id,
        tokenHash,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + LIFETIME_MS).toISOString(),
      })
      .run();
    return true;
  }
  function find(email: string, digest: string) {
    return db
      .select({ id: users.id })
      .from(tokens)
      .innerJoin(users, eq(users.id, tokens.userId))
      .where(
        and(
          eq(tokens.tokenHash, digest),
          eq(users.email, email),
          active,
          isNull(tokens.usedAt),
          gt(tokens.expiresAt, new Date().toISOString()),
        ),
      )
      .get();
  }
  function consume(email: string, digest: string, passwordHash: string) {
    const user = find(email, digest);
    if (!user) return false;
    clear(user.id);
    db.update(users).set({ passwordHash }).where(eq(users.id, user.id)).run();
    destroyByUserIdSync(connection, user.id);
    return true;
  }
  function discard(digest: string) {
    // A delayed failure must never revoke a newer request.
    db.delete(tokens).where(eq(tokens.tokenHash, digest)).run();
  }
  return {
    issue: connection.transaction(issue).immediate,
    find,
    consume: connection.transaction(consume).immediate,
    discard,
  };
}
