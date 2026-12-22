import type Database from 'better-sqlite3';
import type { MemberSearchQuery, PatchProfile } from '@2stagram/shared';
import { users, friendships, blocks, userSanctions } from '@2stagram/shared/db';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  and,
  or,
  eq,
  gt,
  ne,
  isNull,
  notExists,
  count,
  sql,
} from 'drizzle-orm';

// Project a guarded HTTP path, never a storage key.
export const avatarUrlSql = sql<
  string | null
>`case when ${users.avatarPath} is not null then '/api/v1/users/' || ${users.username} || '/avatar' end`;
const member = {
  id: users.id,
  username: users.username,
  avatarUrl: avatarUrlSql,
};
const basic = { ...member, bio: users.bio, createdAt: users.createdAt };
const byName = sql<string>`${users.username} COLLATE NOCASE`;

/**
 * Projects accessible members and updates the current account atomically.
 * @param connection - Same SQLite connection as the publication settings.
 * @returns Synchronous profile and member search operations.
 */
export function createProfileRepository(connection: Database.Database) {
  const db = drizzle({ client: connection });
  const { active, visible } = memberAccess(db);
  function find(username: string, viewer: number | null) {
    return db
      .select(basic)
      .from(users)
      .where(and(eq(byName, username), visible(viewer)))
      .get();
  }
  function friendsCount(id: number) {
    return (
      db
        .select({ total: count() })
        .from(friendships)
        .innerJoin(
          users,
          or(
            and(
              eq(friendships.lowUserId, id),
              eq(users.id, friendships.highUserId),
            ),
            and(
              eq(friendships.highUserId, id),
              eq(users.id, friendships.lowUserId),
            ),
          ),
        )
        .where(and(eq(friendships.status, 'accepted'), active))
        .get()?.total ?? 0
    );
  }
  function search(viewer: number, { q, limit, cursor }: MemberSearchQuery) {
    const prefix = q.replace(/[!%_]/g, '!$&') + '%';
    const after =
      cursor &&
      or(
        gt(byName, cursor[0]),
        and(eq(byName, cursor[0]), gt(users.id, cursor[1])),
      );
    return db
      .select(member)
      .from(users)
      .where(
        and(
          ne(users.id, viewer),
          visible(viewer),
          sql`${users.username} LIKE ${prefix} ESCAPE '!'`,
          after,
        ),
      )
      .orderBy(byName, users.id)
      .limit(limit + 1)
      .all();
  }
  function mine(id: number) {
    return db
      .select({
        ...basic,
        email: users.email,
        phone: users.phone,
        role: users.role,
        postVisibility: users.postVisibility,
        groupInvitePolicy: users.groupInvitePolicy,
      })
      .from(users)
      .where(and(eq(users.id, id), active))
      .get();
  }
  function update(
    id: number,
    patch: PatchProfile,
    writeVisibility: (
      value: NonNullable<PatchProfile['postVisibility']>,
    ) => void,
  ) {
    return db.transaction((tx) => {
      // Recheck the actor after asynchronous session and CSRF checks.
      if (!mine(id)) return undefined;
      const { postVisibility, bio, groupInvitePolicy } = patch;
      if (postVisibility !== undefined) writeVisibility(postVisibility);
      if (bio !== undefined || groupInvitePolicy !== undefined)
        tx.update(users)
          .set({ bio, groupInvitePolicy })
          .where(and(eq(users.id, id), active))
          .run();
      return mine(id);
    });
  }
  return { find, search, friendsCount, mine, update };
}

/**
 * Shares active account and bilateral block predicates across member lists.
 * @param db - Current SQLite database.
 * @returns Predicates for active and visible members.
 */
export function memberAccess(db: ReturnType<typeof drizzle>) {
  const active = and(
    isNull(users.deletedAt),
    notExists(
      db
        .select({ id: userSanctions.id })
        .from(userSanctions)
        .where(
          and(
            eq(userSanctions.userId, users.id),
            eq(userSanctions.sanctionType, 'ban'),
            isNull(userSanctions.liftedAt),
          ),
        ),
    ),
  );
  function visible(viewer: number | null) {
    if (viewer === null) return active;
    return and(
      active,
      notExists(
        db
          .select({ id: blocks.blockedId })
          .from(blocks)
          .where(
            or(
              and(eq(blocks.blockerId, viewer), eq(blocks.blockedId, users.id)),
              and(eq(blocks.blockedId, viewer), eq(blocks.blockerId, users.id)),
            ),
          ),
      ),
    );
  }
  return { active, visible };
}
