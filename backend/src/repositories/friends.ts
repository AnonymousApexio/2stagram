import type Database from 'better-sqlite3';
import type { FriendListQuery, FriendRequestsQuery } from '@2stagram/shared';
import {
  users,
  friendships as links,
  blocks,
  notifications,
} from '@2stagram/shared/db';
import { and, or, eq, ne, gt, lt, desc, sql, count } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { avatarUrlSql, memberAccess } from './profile.ts';

type Pair = Pick<
  typeof links.$inferInsert,
  'lowUserId' | 'highUserId' | 'requesterId'
>;
function matches(pair: Pair) {
  return and(
    eq(links.lowUserId, pair.lowUserId),
    eq(links.highUserId, pair.highUserId),
  );
}
function counterpart(actor: number) {
  return or(
    and(eq(links.lowUserId, actor), eq(links.highUserId, users.id)),
    and(eq(links.highUserId, actor), eq(links.lowUserId, users.id)),
  );
}
const name = sql<string>`${users.username} COLLATE NOCASE`;
const avatarUrl = avatarUrlSql;

/**
 * Binds relationship queries to the same SQLite connection as publications.
 * @param connection - Migrated database with foreign keys enabled.
 * @returns Keyset reads and synchronous transaction operations.
 */
export function createFriendsRepository(connection: Database.Database) {
  const db = drizzle({ client: connection });
  const { visible, active } = memberAccess(db);
  function list(
    actor: number,
    kind: 'friends' | 'blocks',
    { cursor, limit }: FriendListQuery,
  ) {
    const base = db
      .select({ id: users.id, username: users.username, avatarUrl })
      .from(users);
    const query =
      kind === 'blocks'
        ? base.innerJoin(
            blocks,
            and(eq(blocks.blockerId, actor), eq(blocks.blockedId, users.id)),
          )
        : base.innerJoin(
            links,
            and(counterpart(actor), eq(links.status, 'accepted')),
          );
    const after =
      cursor &&
      or(
        gt(name, cursor[0]),
        and(eq(name, cursor[0]), gt(users.id, cursor[1])),
      );
    return query
      .where(and(kind === 'blocks' ? active : visible(actor), after))
      .orderBy(name, users.id)
      .limit(limit + 1)
      .all();
  }
  function requests(
    actor: number,
    { cursor, limit, type }: FriendRequestsQuery,
  ) {
    const after =
      cursor &&
      or(
        lt(links.requestedAt, cursor.at),
        and(eq(links.requestedAt, cursor.at), lt(users.id, cursor.id)),
      );
    return db
      .select({
        userId: users.id,
        username: users.username,
        avatarUrl,
        requestedAt: links.requestedAt,
      })
      .from(users)
      .innerJoin(links, counterpart(actor))
      .where(
        and(
          visible(actor),
          eq(links.status, 'pending'),
          type === 'incoming'
            ? ne(links.requesterId, actor)
            : eq(links.requesterId, actor),
          after,
        ),
      )
      .orderBy(desc(links.requestedAt), desc(users.id))
      .limit(limit + 1)
      .all();
  }
  function canSee(actor: number, target: number) {
    return db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, target), visible(actor)))
      .get();
  }
  function sentSince(actor: number, cutoff: string) {
    return (
      db
        .select({ total: count() })
        .from(notifications)
        .where(
          and(
            eq(notifications.actorId, actor),
            eq(notifications.notificationType, 'friend_request'),
            gt(notifications.createdAt, cutoff),
          ),
        )
        .get()?.total ?? 0
    );
  }
  function notify(
    actorId: number,
    recipientId: number,
    notificationType: 'friend_request' | 'friend_accepted',
    createdAt: string,
  ) {
    db.insert(notifications)
      .values({
        actorId,
        recipientId,
        notificationType,
        createdAt,
        isRead: false,
      })
      .run();
  }
  return {
    list,
    requests,
    canSee,
    isActive: (actor: number) =>
      db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, actor), active))
        .get(),
    sentSince,
    notify,
    atomic: <T>(work: () => T) =>
      db.transaction(work, { behavior: 'immediate' }),
    find: (pair: Pair) => db.select().from(links).where(matches(pair)).get(),
    insert: (pair: Pair, requestedAt: string) =>
      db
        .insert(links)
        .values({ ...pair, status: 'pending', requestedAt })
        .run(),
    accept: (pair: Pair) =>
      db.update(links).set({ status: 'accepted' }).where(matches(pair)).run(),
    remove: (pair: Pair) => db.delete(links).where(matches(pair)).run(),
    block: (blockerId: number, blockedId: number, createdAt: string) =>
      db.insert(blocks).values({ blockerId, blockedId, createdAt }).run(),
    unblock: (actor: number, target: number) =>
      db
        .delete(blocks)
        .where(and(eq(blocks.blockerId, actor), eq(blocks.blockedId, target)))
        .run().changes,
  };
}
