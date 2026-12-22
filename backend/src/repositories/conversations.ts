import type Database from 'better-sqlite3';
import { and, exists, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  blocks,
  users,
  friendships,
  conversations as rooms,
  conversationMembers as members,
} from '@2stagram/shared/db';
import { memberAccess } from './profile.ts';

const second = alias(members, 'second');
const summary = {
  id: rooms.id,
  name: rooms.name,
  isGroup: rooms.isGroup,
  createdAt: rooms.createdAt,
};

/**
 * Supplies transaction-bound lookups for direct pairs and group membership.
 * @param connection - Migrated SQLite connection.
 * @returns Synchronous queries and changes for the conversation service.
 */
export function createConversationStore(connection: Database.Database) {
  const db = drizzle(connection);
  const { visible } = memberAccess(db);
  function direct(viewer: number, target: number) {
    return db
      .select(summary)
      .from(rooms)
      .innerJoin(members, eq(members.conversationId, rooms.id))
      .innerJoin(second, eq(second.conversationId, rooms.id))
      .where(
        and(
          eq(rooms.isGroup, false),
          eq(members.userId, viewer),
          eq(second.userId, target),
          sql`(select count(*) from ${members} as pair where pair.conversation_id=${rooms.id})=2`,
        ),
      )
      .orderBy(rooms.id)
      .get();
  }
  function participants(id: number) {
    return db
      .select({ userId: members.userId, creator: rooms.createdById })
      .from(rooms)
      .innerJoin(members, eq(rooms.id, members.conversationId))
      .where(and(eq(rooms.id, id), eq(rooms.isGroup, true)))
      .orderBy(asc(members.addedAt), asc(members.userId))
      .all();
  }

  function eligible(viewer: number, targets: number[], participants: number[]) {
    // Bound parameter count regardless of group size. Existing blocked pairs
    // may stay in a group, but no new blocked pair may be introduced.
    const invited = sql`(select value from json_each(${JSON.stringify(targets)}))`;
    const all = sql`(select value from json_each(${JSON.stringify(participants)}))`;
    const friendship = db
      .select({ id: friendships.lowUserId })
      .from(friendships)
      .where(
        and(
          eq(friendships.status, 'accepted'),
          or(
            and(
              eq(friendships.lowUserId, viewer),
              eq(friendships.highUserId, users.id),
            ),
            and(
              eq(friendships.highUserId, viewer),
              eq(friendships.lowUserId, users.id),
            ),
          ),
        ),
      );
    const accepted = db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          inArray(users.id, invited),
          visible(viewer),
          or(eq(users.groupInvitePolicy, 'public'), exists(friendship)),
        ),
      )
      .all();
    if (accepted.length !== targets.length) return false;
    const conflict = db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(
            inArray(blocks.blockerId, invited),
            inArray(blocks.blockedId, all),
          ),
          and(
            inArray(blocks.blockedId, invited),
            inArray(blocks.blockerId, all),
          ),
        ),
      )
      .get();
    return !conflict;
  }
  function insert(createdById: number, name: string | null, createdAt: string) {
    return db
      .insert(rooms)
      .values({ createdById, name, isGroup: name !== null, createdAt })
      .returning(summary)
      .get();
  }
  function add(
    conversationId: number,
    userId: number,
    addedById: number,
    addedAt: string,
  ) {
    db.insert(members)
      .values({ conversationId, userId, addedById, addedAt })
      .run();
    return { conversationId, userId, addedAt };
  }
  function remove(id: number, user: number) {
    db.delete(members)
      .where(and(eq(members.conversationId, id), eq(members.userId, user)))
      .run();
  }
  function update(
    id: number,
    fields: { name: string } | { createdById: number },
  ) {
    db.update(rooms).set(fields).where(eq(rooms.id, id)).run();
  }
  return {
    direct,
    participants,
    eligible,
    insert,
    add,
    remove,
    update,
  };
}
