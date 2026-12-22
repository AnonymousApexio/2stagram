import { recordActivity } from './activity.ts';
import {
  commentReservations,
  hasCommentStorage,
} from './comment-reservations.ts';
import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  blocks,
  comments,
  commentReactions as votes,
  posts as publications,
  reports,
  users,
  userSanctions,
} from '@2stagram/shared/db';
import {
  encodePostCursor,
  type NewComment,
  type ThreadQuery,
  type CommentVote,
  type CommentView,
} from '@2stagram/shared';
import {
  PublicationError,
  createMissingPostError,
} from '../lib/publication-errors.ts';
import {
  checkAuthor,
  counts,
  publicComment,
  rootId,
} from '../services/comments.ts';
import type { Actor } from '../services/publication-types.ts';
import { createPublicationPersistence } from './publication-persistence.ts';
import { createPublicationRepository } from './publication-repository.ts';
import { avatarUrlSql } from './profile.ts';

function missing(): never {
  throw new PublicationError(
    404,
    'COMMENT_NOT_FOUND',
    'Commentaire introuvable.',
  );
}

const mine = alias(votes, 'viewer_vote');
// D34: soft-deleted posts can still have comments containing their original text.
const activePost = and(
  eq(publications.id, comments.postId),
  isNull(publications.deletedAt),
);

const currentTime = () => new Date();

/** Scope every read and mutation to the current viewer inside a SQLite transaction. */
export function createCommentRepository(
  connection: Database.Database,
  now: () => Date = currentTime,
) {
  const db = drizzle(connection);
  const canReserve = hasCommentStorage(connection);
  const posts = createPublicationPersistence(connection);
  const { acceptedFriendIds } = createPublicationRepository(
    connection,
    currentTime,
  );

  function ensurePost(
    actor: Actor,
    postId: number,
    resource: 'post' | 'comment' = 'post',
  ) {
    const result = posts.findVisible({
      postId,
      viewerId: Number(actor.id),
      acceptedFriendIds: acceptedFriendIds(actor.id).map(Number),
    });
    if (!result) {
      // A comment lookup must not disclose whether its post exists.
      if (resource === 'comment') return missing();
      throw createMissingPostError();
    }
    return result.post.userId;
  }

  function selectVisible(viewer: number, filter: SQL | undefined) {
    const author = comments.userId;
    const blocked = db
      .select({ id: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, viewer), eq(blocks.blockedId, author)),
          and(eq(blocks.blockedId, viewer), eq(blocks.blockerId, author)),
        ),
      );
    const banned = db
      .select({ id: userSanctions.userId })
      .from(userSanctions)
      .where(
        and(
          eq(userSanctions.userId, author),
          eq(userSanctions.sanctionType, 'ban'),
          isNull(userSanctions.liftedAt),
        ),
      );
    return db
      .select({
        comment: comments,
        username: users.username,
        avatarUrl: avatarUrlSql,
        accountDeleted: users.deletedAt,
      })
      .from(comments)
      .innerJoin(publications, activePost)
      .innerJoin(users, eq(users.id, author))
      .where(and(filter, notExists(blocked), notExists(banned)))
      .orderBy(asc(comments.createdAt), asc(comments.id));
  }
  type Row = ReturnType<ReturnType<typeof selectVisible>['all']>[number];

  function findActive(actor: Actor, id: number) {
    const viewer = Number(actor.id);
    const row = selectVisible(viewer, eq(comments.id, id)).get();
    if (!row || row.comment.deletedAt || row.accountDeleted) return missing();
    ensurePost(actor, row.comment.postId, 'comment');
    if (row.comment.parentCommentId !== null) {
      const parent = selectVisible(
        viewer,
        and(
          eq(comments.id, row.comment.parentCommentId),
          eq(comments.postId, row.comment.postId),
        ),
      ).get();
      if (!parent) return missing();
    }
    return row;
  }

  function totals(viewer: number, ids: number[]) {
    // Bind one JSON array: only the number of roots is bounded, not the replies.
    const selected = sql`(select value from json_each(${JSON.stringify(ids)}))`;
    const grouped = db
      .select({
        id: comments.id,
        likeCount: sql<number>`coalesce(sum(${votes.reactionType} = 'like'), 0)`,
        dislikeCount: sql<number>`coalesce(sum(${votes.reactionType} = 'dislike'), 0)`,
        myReaction: mine.reactionType,
      })
      .from(comments)
      .innerJoin(publications, activePost)
      .leftJoin(
        mine,
        and(eq(mine.userId, viewer), eq(mine.commentId, comments.id)),
      )
      .leftJoin(votes, eq(votes.commentId, comments.id))
      // Deleted roots remain in the page for their replies, never in the vote set.
      .where(and(isNull(comments.deletedAt), inArray(comments.id, selected)))
      .groupBy(comments.id, mine.reactionType)
      .all();
    const byId = new Map(grouped.map(({ id, ...summary }) => [id, summary]));
    return (id: number) => byId.get(id) ?? counts([], viewer);
  }

  function present(row: Row, summary: ReturnType<typeof counts>): CommentView {
    const c = row.comment;
    const state = publicComment(
      { ...c, username: row.username, avatarUrl: row.avatarUrl },
      c.deletedAt !== null,
      row.accountDeleted !== null,
    );
    return {
      commentId: c.id,
      postId: c.postId,
      parentId: c.parentCommentId,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt ?? c.createdAt,
      ...state,
      ...(state.deleted ? counts([], 0) : summary),
    };
  }
  function get(actor: Actor, id: number) {
    return present(findActive(actor, id), totals(Number(actor.id), [id])(id));
  }
  function list(actor: Actor, postId: number, { cursor, limit }: ThreadQuery) {
    ensurePost(actor, postId);
    const viewer = Number(actor.id);
    const after =
      cursor &&
      or(
        gt(comments.createdAt, cursor.at),
        and(
          eq(comments.createdAt, cursor.at),
          gt(comments.id, Number(cursor.id)),
        ),
      );
    const page = selectVisible(
      viewer,
      and(eq(comments.postId, postId), isNull(comments.parentCommentId), after),
    )
      .limit(limit + 1)
      .all();
    const roots = page.slice(0, limit);
    const last = roots.at(-1)?.comment;
    if (!last) return { items: [], nextCursor: null };
    const ids = roots.map((r) => r.comment.id);
    const children = selectVisible(
      viewer,
      and(eq(comments.postId, postId), inArray(comments.parentCommentId, ids)),
    ).all();
    const summary = totals(viewer, [
      ...ids,
      ...children.map((r) => r.comment.id),
    ]);
    const replies = new Map<number, CommentView[]>();
    for (const row of children) {
      const key = Number(row.comment.parentCommentId);
      const group = replies.get(key) ?? [];
      group.push(present(row, summary(row.comment.id)));
      replies.set(key, group);
    }
    return {
      items: roots.map((r) => ({
        ...present(r, summary(r.comment.id)),
        replies: replies.get(r.comment.id) ?? [],
      })),
      nextCursor:
        page.length > limit
          ? encodePostCursor({ at: last.createdAt, id: last.id })
          : null,
    };
  }

  function create(
    actor: Actor,
    postId: number,
    input: NewComment,
    key: string,
  ) {
    let recipientId = ensurePost(actor, postId);
    const userId = Number(actor.id);
    let parentCommentId = null;
    if (input.parentId !== undefined && input.parentId !== null) {
      const parent = findActive(actor, input.parentId).comment;
      if (parent.postId !== postId)
        throw new PublicationError(
          422,
          'INVALID_PARENT',
          'Le commentaire appartient à une autre publication.',
        );
      parentCommentId = rootId(parent);
      recipientId = parent.userId;
    }
    if (!canReserve)
      throw new PublicationError(
        503,
        'COMMENTS_UNAVAILABLE',
        'Création temporairement indisponible.',
      );
    const reservations = commentReservations(connection, now());
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([postId, input.content, input.parentId ?? null]))
      .digest('hex');
    const prior = reservations.find(userId, key);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw new PublicationError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Clé déjà utilisée.',
        );
      return { status: 200, body: get(actor, prior.commentId) };
    }
    const { id } = db
      .insert(comments)
      .values({ userId, postId, parentCommentId, body: input.content })
      .returning({ id: comments.id })
      .get();
    const body = get(actor, id);
    reservations.save(userId, key, { fingerprint, commentId: id });
    recordActivity(
      connection,
      userId,
      recipientId,
      parentCommentId === null ? 'comment' : 'reply',
      { commentId: id },
    );
    return { status: 201, body };
  }
  function edit(actor: Actor, id: number, content: string) {
    const row = findActive(actor, id);
    checkAuthor(actor, row.comment.userId, 'edit');
    db.update(comments)
      .set({ body: content, updatedAt: currentTime().toISOString() })
      .where(eq(comments.id, id))
      .run();
    return get(actor, id);
  }
  function remove(actor: Actor, id: number) {
    const row = findActive(actor, id);
    checkAuthor(actor, row.comment.userId, 'delete');
    db.delete(votes).where(eq(votes.commentId, id)).run();
    db.update(reports)
      .set({ commentId: null })
      .where(eq(reports.commentId, id))
      .run();
    db.update(comments)
      .set({
        body: null,
        deletedAt: currentTime().toISOString(),
        deletedById: Number(actor.id),
      })
      .where(eq(comments.id, id))
      .run();
  }
  function react(actor: Actor, id: number, reactionType: CommentVote | null) {
    const target = findActive(actor, id);
    const userId = Number(actor.id);
    if (reactionType === null)
      db.delete(votes)
        .where(and(eq(votes.commentId, id), eq(votes.userId, userId)))
        .run();
    else
      db.insert(votes)
        .values({ userId, commentId: id, reactionType })
        .onConflictDoUpdate({
          target: [votes.userId, votes.commentId],
          set: { reactionType },
        })
        .run();
    if (reactionType === 'like')
      recordActivity(connection, userId, target.comment.userId, 'like', {
        commentId: id,
      });
    return totals(userId, [id])(id);
  }
  return {
    list: connection.transaction(list),
    create: connection.transaction(create).immediate,
    edit: connection.transaction(edit).immediate,
    remove: connection.transaction(remove).immediate,
    react: connection.transaction(react).immediate,
  };
}
