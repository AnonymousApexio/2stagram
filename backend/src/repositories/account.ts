import type Database from 'better-sqlite3';
import { and, eq, gt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { sessions, users, passwordResetTokens } from '@2stagram/shared/db';
import type { CredentialsPatch } from '@2stagram/shared';
import { destroyByUserIdSync } from '../lib/sessions.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import { consumeStaging } from './staged-media.ts';
import { memberAccess } from './profile.ts';
import { anonymize, orphan } from './anonymize.ts';

export type Owner = { id: number; sid: string };
/** Uniform failure for invalidated sessions and rejected password proofs. */
export function denied() {
  return new PublicationError(
    401,
    'AUTHENTICATION_FAILED',
    'Vérification impossible.',
  );
}

/** Creates profile operations sharing the session store connection. */
export function createAccountRepository(connection: Database.Database) {
  const db = drizzle(connection);
  const access = memberAccess(db);
  function current({ id, sid }: Owner) {
    const row = db
      .select({
        hash: users.passwordHash,
        avatar: users.avatarPath,
        username: users.username,
      })
      .from(users)
      .innerJoin(
        sessions,
        and(
          eq(sessions.sid, sid),
          eq(sql`json_extract(${sessions.data}, '$.userId')`, id),
          gt(sessions.expiresAt, new Date().toISOString()),
        ),
      )
      .where(and(eq(users.id, id), access.active))
      .get();
    if (!row) throw denied();
    return row;
  }
  function credentials(owner: Owner, patch: CredentialsPatch) {
    current(owner);
    try {
      const row = db
        .update(users)
        .set(patch)
        .where(eq(users.id, owner.id))
        .returning({
          username: users.username,
          email: users.email,
          phone: users.phone,
        })
        .get();
      db.delete(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, owner.id))
        .run();
      destroyByUserIdSync(connection, owner.id);
      return row;
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'SQLITE_CONSTRAINT_UNIQUE'
      )
        throw new PublicationError(
          409,
          'IDENTITY_UNAVAILABLE',
          'Identifiant indisponible.',
        );
      throw error;
    }
  }
  function secure(owner: Owner, expected: string, next?: string) {
    const user = current(owner);
    if (user.hash !== expected) throw denied();
    let files: string[] = [];
    if (next) {
      db.update(users)
        .set({ passwordHash: next })
        .where(eq(users.id, owner.id))
        .run();
      db.delete(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, owner.id))
        .run();
    } else files = anonymize(connection, owner.id, user.avatar);
    destroyByUserIdSync(connection, owner.id);
    return files;
  }
  function changeAvatar(owner: Owner, key: string | null) {
    const { avatar, username } = current(owner);
    if (key) consumeStaging(db, key);
    db.update(users)
      .set({ avatarPath: key })
      .where(eq(users.id, owner.id))
      .run();
    if (avatar) orphan(connection, avatar);
    return { avatar, username };
  }
  function avatar(username: string, viewer: number | null) {
    return db
      .select({ key: users.avatarPath })
      .from(users)
      .where(
        and(
          eq(sql`${users.username} COLLATE NOCASE`, username),
          access.visible(viewer),
        ),
      )
      .get()?.key;
  }
  return {
    current,
    avatar,
    credentials: connection.transaction(credentials).immediate,
    secure: connection.transaction(secure).immediate,
    changeAvatar: connection.transaction(changeAvatar).immediate,
  };
}
