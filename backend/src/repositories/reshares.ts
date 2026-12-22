import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { posts, users } from '@2stagram/shared/db';
import {
  createMissingPostError,
  PublicationError,
} from '../lib/publication-errors.ts';
import { checkChain } from '../services/reshares.ts';
import { createPublicationClaims } from './publication-claims.ts';
import { createPublicationPersistence } from './publication-persistence.ts';

function conflict(): never {
  throw new PublicationError(
    409,
    'POST_CONFLICT',
    'Repartage déjà présent ou clé indisponible.',
  );
}

/**
 * Serializes chain validation, durable reservation and frame creation.
 * @param connection - Migrated database shared with publication writes.
 * @param now - Trusted UTC clock.
 * @param friends - Current accepted friendships, resolved inside the write lock.
 * @returns A transactional creator that also checks visibility before replay.
 */
export function createReshareWriter(
  connection: Database.Database,
  now: () => Date,
  friends: (id: string) => string[],
) {
  const db = drizzle(connection);
  const claims = createPublicationClaims(connection);
  const access = createPublicationPersistence(connection);
  function root(viewerId: number, source: number) {
    const visibility = {
      viewerId,
      acceptedFriendIds: friends(String(viewerId)).map(Number),
    };
    const chain = [];
    const seen = new Set<number>();
    let current = source;
    while (!seen.has(current)) {
      seen.add(current);
      const link = db
        .select({
          userId: posts.userId,
          visibility: users.postVisibility,
          source: posts.sourcePostId,
          root: posts.rootPostId,
        })
        .from(posts)
        .innerJoin(users, eq(users.id, posts.userId))
        .where(and(eq(posts.id, current), access.visibleTo(visibility)))
        .get();
      if (!link) throw createMissingPostError();
      chain.push(link);
      if (link.source === null) {
        if (
          chain.some((row) => row.root !== null && row.root !== current) ||
          !access.findVisible({ ...visibility, postId: current })
        )
          throw createMissingPostError();
        checkChain(viewerId, chain);
        return current;
      }
      current = link.source;
    }
    throw createMissingPostError();
  }
  function create(
    userId: number,
    sourcePostId: number,
    key: string,
    caption?: string,
  ) {
    const rootPostId = root(userId, sourcePostId);
    const timestamp = now();
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify(
          caption === undefined
            ? ['reshare', sourcePostId]
            : ['reshare', sourcePostId, caption],
        ),
      )
      .digest('hex');
    const reservation = claims.claimCreation({
      userId: String(userId),
      key,
      fingerprint,
      now: timestamp.getTime(),
      expiresAt: timestamp.getTime() + 86_400_000,
    });
    const existing = db
      .select({ id: posts.id })
      .from(posts)
      .where(
        and(
          eq(posts.userId, userId),
          eq(posts.sourcePostId, sourcePostId),
          isNull(posts.deletedAt),
        ),
      )
      .get();
    if (reservation.state === 'replay') {
      if (existing?.id !== reservation.postId) throw createMissingPostError();
      return { postId: existing.id, replayed: true };
    }
    if (reservation.state !== 'claimed' || existing) return conflict();
    const postId = claims.complete(reservation.claim, () => {
      const { id } = db
        .insert(posts)
        .values({
          userId,
          sourcePostId,
          rootPostId,
          caption,
          publishedAt: timestamp.toISOString(),
        })
        .returning({ id: posts.id })
        .get();
      return { id, value: id };
    });
    if (!postId) return conflict();
    return { postId, replayed: false };
  }
  return connection.transaction(create).immediate;
}
