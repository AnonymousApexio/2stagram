import {
  friendListQuerySchema,
  friendRequestsQuerySchema,
  encodePostCursor,
  type FriendList,
  type FriendRequests,
  type AcceptedFriend,
  type SentFriendRequest,
} from '@2stagram/shared';
import type { createFriendsRepository } from '../repositories/friends.ts';
import { PublicationError } from '../lib/publication-errors.ts';

type Decision = 'accept' | 'decline' | 'cancel';
type Action = Decision | 'remove' | 'block' | 'unblock';
type Relation = ReturnType<typeof orderedPair> & {
  status: 'pending' | 'accepted';
};

/**
 * Keeps the requester while canonicalizing the unique pair.
 * @param requesterId - Acting member.
 * @param other - Other member.
 * @returns Canonical key and requester.
 */
export function orderedPair(requesterId: number, other: number) {
  return {
    lowUserId: Math.min(requesterId, other),
    highUserId: Math.max(requesterId, other),
    requesterId,
  };
}
/**
 * Checks both membership and direction before processing a request.
 * @param row - Stored pair, if present.
 * @param actor - Current member.
 * @param action - Requested transition.
 * @throws PublicationError 404 for absent, processed or unauthorized requests.
 */
export function requirePending(
  row: Relation | undefined,
  actor: number,
  action: Decision,
) {
  if (
    row?.status !== 'pending' ||
    (actor !== row.lowUserId && actor !== row.highUserId) ||
    (row.requesterId === actor) !== (action === 'cancel')
  )
    throw new PublicationError(
      404,
      'FRIEND_REQUEST_NOT_FOUND',
      'Demande introuvable.',
    );
}
function missing() {
  return new PublicationError(404, 'USER_NOT_FOUND', 'Compte inexistant');
}

/**
 * Coordinates relationship changes and notifications under one write lock.
 * @param repo - SQLite operations.
 * @param now - Trusted UTC clock.
 * @param limitPerMinute - Demo quota for successful sends per member.
 * @returns Authenticated relationship operations.
 */
export function createFriendsService(
  repo: ReturnType<typeof createFriendsRepository>,
  now: () => Date,
  limitPerMinute = 10,
) {
  function check(actor: number, target: number, unblocking = false) {
    if (!repo.isActive(actor))
      throw new PublicationError(
        401,
        'AUTHENTICATION_FAILED',
        'Connexion requise.',
      );
    if (actor === target)
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Cible invalide.');
    if (!unblocking && !repo.canSee(actor, target)) throw missing();
  }
  function send(actor: number, recipientId: number): SentFriendRequest {
    return repo.atomic(() => {
      check(actor, recipientId);
      const pair = orderedPair(actor, recipientId);
      if (repo.find(pair))
        throw new PublicationError(
          409,
          'RELATION_ALREADY_EXISTS',
          'Relation déjà existante.',
        );
      const time = now();
      const cutoff = new Date(time.getTime() - 60_000).toISOString();
      if (repo.sentSince(actor, cutoff) >= limitPerMinute)
        throw new PublicationError(429, 'RATE_LIMITED', 'Trop de demandes.');
      const requestedAt = time.toISOString();
      repo.insert(pair, requestedAt);
      repo.notify(actor, recipientId, 'friend_request', requestedAt);
      return { recipientId, requestedAt, status: 'pending' as const };
    });
  }
  function change(
    actor: number,
    target: number,
    action: Action,
  ): AcceptedFriend | undefined {
    return repo.atomic(() => {
      check(actor, target, action === 'unblock');
      if (action === 'unblock') {
        if (!repo.unblock(actor, target)) throw missing();
        return;
      }

      const pair = orderedPair(actor, target);
      if (action === 'block') {
        repo.remove(pair);
        repo.block(actor, target, now().toISOString());
        return;
      }
      const row = repo.find(pair);
      if (action === 'remove') {
        if (row?.status !== 'accepted') throw missing();
      } else requirePending(row, actor, action);
      if (action === 'accept') {
        repo.accept(pair);
        repo.notify(actor, target, 'friend_accepted', now().toISOString());
        return { friendId: target, status: 'accepted' as const };
      }
      repo.remove(pair);
    });
  }
  function list(
    actor: number,
    kind: 'friends' | 'blocks',
    input: unknown,
  ): FriendList {
    const query = friendListQuerySchema.parse(input);
    const rows = repo.list(actor, kind, query);
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? last.username + '|' + last.id
          : null,
    };
  }
  function requests(actor: number, input: unknown): FriendRequests {
    const query = friendRequestsQuerySchema.parse(input);
    const rows = repo.requests(actor, query);
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodePostCursor({ at: last.requestedAt, id: last.userId })
          : null,
    };
  }
  return { send, change, list, requests };
}
