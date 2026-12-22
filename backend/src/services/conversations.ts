import type { CreateConversation } from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createConversationStore } from '../repositories/conversations.ts';
import type { createMessageWriteRepository } from '../repositories/message-write.ts';
import { nextMessageTime } from './message-write.ts';

function missing() {
  return new PublicationError(
    404,
    'CONVERSATION_NOT_FOUND',
    'Conversation indisponible.',
  );
}
function invalid() {
  return new PublicationError(400, 'VALIDATION_ERROR', 'Cible invalide.');
}

/**
 * Serializes direct lookup and creation, invitations, removal and succession.
 * @param store - Group and pair persistence.
 * @param writes - Account checks and transaction owner on the same connection.
 * @returns Membership operations with permission checks inside the write lock.
 */
export function createConversationService(
  store: ReturnType<typeof createConversationStore>,
  writes: ReturnType<typeof createMessageWriteRepository>,
) {
  function active(id: number) {
    if (!writes.account(id))
      throw new PublicationError(
        401,
        'AUTHENTICATION_FAILED',
        'Connexion requise.',
      );
  }
  function checkInvite(viewer: number, targets: number[], others: number[]) {
    if (!store.eligible(viewer, targets, others))
      throw new PublicationError(
        403,
        'USER_CANNOT_BE_ADDED',
        'Ajout impossible.',
      );
  }
  function create(viewer: number, input: CreateConversation) {
    return writes.immediate(() => {
      active(viewer);
      const now = new Date().toISOString();
      if ('recipientId' in input) {
        const peer = input.recipientId;
        if (peer === viewer) throw invalid();
        if (!writes.account(peer, viewer))
          throw new PublicationError(
            404,
            'USER_NOT_FOUND',
            'Compte inexistant.',
          );
        const existing = store.direct(viewer, peer);
        if (existing) return { status: 200, body: existing };
        const body = store.insert(viewer, null, now);
        store.add(body.id, viewer, viewer, now);
        store.add(body.id, peer, viewer, now);
        return { status: 201, body };
      }
      if (input.memberIds.includes(viewer)) throw invalid();
      const ids = [viewer, ...input.memberIds];
      checkInvite(viewer, input.memberIds, ids);
      const body = store.insert(viewer, input.name, now);
      for (const id of ids) store.add(body.id, id, viewer, now);
      return { status: 201, body };
    });
  }
  function group(viewer: number, id: number, creatorOnly = false) {
    active(viewer);
    const rows = store.participants(id);
    const self = rows.find((row) => row.userId === viewer);
    if (!self) throw missing();
    if (creatorOnly && self.creator !== viewer)
      throw new PublicationError(
        403,
        'CREATOR_ONLY',
        'Action réservée au créateur.',
      );
    return { rows, creator: self.creator };
  }
  function rename(viewer: number, id: number, name: string) {
    return writes.immediate(() => {
      group(viewer, id, true);
      store.update(id, { name });
      return { id, name, updatedAt: new Date().toISOString() };
    });
  }
  function add(viewer: number, id: number, userId: number) {
    return writes.immediate(() => {
      const { rows } = group(viewer, id);
      const ids = rows.map((row) => row.userId);
      if (ids.includes(userId))
        throw new PublicationError(
          409,
          'USER_ALREADY_MEMBER',
          'Membre déjà présent.',
        );
      checkInvite(viewer, [userId], ids);
      return store.add(
        id,
        userId,
        viewer,
        nextMessageTime(new Date(), [writes.latest(id)]),
      );
    });
  }
  function remove(viewer: number, id: number, target?: number) {
    return writes.immediate(() => {
      const { rows, creator } = group(viewer, id, target !== undefined);
      if (target === viewer) throw invalid();
      const leaving = target ?? viewer;
      if (!rows.some((row) => row.userId === leaving)) throw missing();
      const next = rows.find((row) => row.userId !== leaving);
      if (creator === leaving && next)
        store.update(id, { createdById: next.userId });
      store.remove(id, leaving);
    });
  }
  return { create, rename, add, remove };
}
