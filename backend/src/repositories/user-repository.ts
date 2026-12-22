/**
 * @fileoverview Accès aux comptes utilisateurs et à leurs sanctions actives.
 */

import type { UserRole } from '@2stagram/shared';
import { userSanctions, users } from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';

/** Enregistrement complet d'un compte lu en base. */
export interface UserRecord {
  id: number;
  username: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  role: UserRole;
  deletedAt: string | null;
  avatarPath?: string | null;
}

/** Données nécessaires à la création d'un compte. */
export interface CreateUserInput {
  username: string;
  email: string;
  phone: string | null;
  passwordHash: string;
}

/** Opérations de persistance sur les comptes utilisateurs. */
export interface UserRepository {
  create(input: CreateUserInput): UserRecord;
  findById(id: number): UserRecord | null;
  findByUsername(username: string): UserRecord | null;
  findByEmail(email: string): UserRecord | null;
  findByPhone(phone: string): UserRecord | null;
  hasActiveBan(userId: number): boolean;
  updatePasswordHash(userId: number, passwordHash: string): void;
}

function mapUserRow(
  row: typeof users.$inferSelect | undefined,
): UserRecord | null {
  if (!row || row.email === null) {
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    phone: row.phone,
    passwordHash: row.passwordHash,
    role: row.role,
    deletedAt: row.deletedAt,
    avatarPath: row.avatarPath,
  };
}

/**
 * Crée un dépôt utilisateurs adossé à SQLite.
 */
export function createUserRepository(
  database: Database.Database,
): UserRepository {
  const db = drizzle({ client: database });

  return {
    create(input) {
      const inserted = db
        .insert(users)
        .values({
          username: input.username,
          email: input.email,
          phone: input.phone,
          passwordHash: input.passwordHash,
          role: 'user',
          postVisibility: 'public',
          groupInvitePolicy: 'friends',
        })
        .returning()
        .all()[0];

      const mapped = mapUserRow(inserted);
      if (!mapped) {
        throw new Error('Échec de lecture du compte créé.');
      }
      return mapped;
    },

    findById(id) {
      const row = db.select().from(users).where(eq(users.id, id)).all()[0];
      return mapUserRow(row);
    },

    findByUsername(username) {
      const row = db
        .select()
        .from(users)
        .where(eq(sql`${users.username} COLLATE NOCASE`, username))
        .all()[0];
      return mapUserRow(row);
    },

    findByEmail(email) {
      const row = db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .all()[0];
      return mapUserRow(row);
    },

    findByPhone(phone) {
      const row = db
        .select()
        .from(users)
        .where(eq(users.phone, phone))
        .all()[0];
      return mapUserRow(row);
    },

    hasActiveBan(userId) {
      const ban = db
        .select({ id: userSanctions.id })
        .from(userSanctions)
        .where(
          and(
            eq(userSanctions.userId, userId),
            eq(userSanctions.sanctionType, 'ban'),
            isNull(userSanctions.liftedAt),
          ),
        )
        .all()[0];
      return ban !== undefined;
    },

    updatePasswordHash(userId, passwordHash) {
      db.update(users).set({ passwordHash }).where(eq(users.id, userId)).run();
    },
  };
}
