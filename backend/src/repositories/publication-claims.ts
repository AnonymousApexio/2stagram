import { idempotencyReservations as reservations } from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type {
  CreationClaim,
  CreationInput,
} from '../services/publication-types.ts';

const iso = (time: number) => new Date(time).toISOString();
const ownerKey = (input: Pick<CreationInput, 'userId' | 'key'>) =>
  and(
    eq(reservations.userId, Number(input.userId)),
    eq(reservations.key, input.key),
  );
const pendingClaim = (claim: CreationClaim) =>
  and(
    ownerKey(claim),
    isNull(reservations.postId),
    eq(reservations.heartbeatAt, claim.token),
  );

/** Provides synchronous, conditional leases for publication creation. */
export function createPublicationClaims(connection: Database.Database) {
  const db = drizzle({ client: connection });
  return {
    claimCreation(input: CreationInput) {
      return db.transaction(
        (tx) => {
          const row = tx
            .select()
            .from(reservations)
            .where(ownerKey(input))
            .get();
          const now = iso(input.now);
          const live =
            row?.postId === null &&
            Date.parse(row.heartbeatAt) >= input.now - 30_000;
          if (row && (live || (row.postId !== null && row.expiresAt > now))) {
            if (row.requestHash !== input.fingerprint)
              return { state: 'conflict' } as const;
            if (row.postId === null) return { state: 'busy' } as const;
            return { state: 'replay', postId: row.postId } as const;
          }
          if (row && row.expiresAt > now) {
            tx.update(reservations)
              .set({ requestHash: input.fingerprint, heartbeatAt: now })
              .where(
                and(
                  ownerKey(input),
                  eq(reservations.heartbeatAt, row.heartbeatAt),
                  isNull(reservations.postId),
                ),
              )
              .run();
          } else {
            if (row) tx.delete(reservations).where(ownerKey(input)).run();
            tx.insert(reservations)
              .values({
                userId: Number(input.userId),
                key: input.key,
                requestHash: input.fingerprint,
                createdAt: now,
                heartbeatAt: now,
                expiresAt: iso(input.expiresAt),
              })
              .run();
          }
          return {
            state: 'claimed',
            claim: { ...input, token: now, state: 'pending' },
          } as const;
        },
        { behavior: 'immediate' },
      );
    },
    refreshCreation(claim: CreationClaim, now: number) {
      const token = iso(Math.max(now, Date.parse(claim.token) + 1));
      const result = db
        .update(reservations)
        .set({ heartbeatAt: token })
        .where(pendingClaim(claim))
        .run();
      return result.changes === 1 ? { ...claim, token } : undefined;
    },
    releaseCreation(claim: CreationClaim) {
      db.delete(reservations).where(pendingClaim(claim)).run();
    },
    complete<T>(
      claim: CreationClaim,
      create: () => { id: number; value: T },
    ): T | false {
      return db.transaction(
        (tx) => {
          if (
            !tx
              .select({ key: reservations.key })
              .from(reservations)
              .where(pendingClaim(claim))
              .get()
          )
            return false;
          const { id, value } = create();
          const result = tx
            .update(reservations)
            .set({ postId: id })
            .where(pendingClaim(claim))
            .run();
          if (result.changes !== 1)
            throw new Error('Publication reservation was lost.');
          return value;
        },
        { behavior: 'immediate' },
      );
    },
  };
}
