import type { StoredMedia } from './publication-types.ts';
import { attachmentView } from './message-attachment.ts';
import { sentMessageSchema, type SendMessage } from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createMessageWriteRepository } from '../repositories/message-write.ts';

/** Advances by a millisecond when the clock would tie or precede a thread boundary. */
export function nextMessageTime(
  now: Date,
  bounds: (string | null | undefined)[],
) {
  let time = now.getTime();
  for (const bound of bounds)
    if (bound) time = Math.max(time, Date.parse(bound) + 1);
  return new Date(time).toISOString();
}

function missing() {
  return new PublicationError(
    404,
    'CONVERSATION_NOT_FOUND',
    'Conversation indisponible.',
  );
}

/** Rechecks membership, both accounts and blocks inside each immediate transaction. */
export function createMessageWriteService(
  store: ReturnType<typeof createMessageWriteRepository>,
) {
  function access(viewer: number, id: number, operation: 'send' | 'read') {
    if (!store.account(viewer))
      throw new PublicationError(
        401,
        'AUTHENTICATION_FAILED',
        'Connexion requise.',
      );
    const rows = store.participants(id);
    const self = rows.find((user) => user.id === viewer);
    const peer = rows.find((user) => user.id !== viewer);
    if (!self) throw missing();
    if (self.isGroup) return { self, rows, scope: { since: self.addedAt } };
    if (rows.length !== 2 || !peer) throw missing();
    if (!store.account(peer.id, viewer)) {
      if (operation === 'read') throw missing();
      throw new PublicationError(404, 'USER_NOT_FOUND', 'Compte inexistant.');
    }
    return { self, rows, scope: { authors: [viewer, peer.id] } };
  }
  function send(
    authorId: number,
    conversationId: number,
    input: SendMessage | StoredMedia,
  ) {
    return store.immediate(() => {
      const { rows } = access(authorId, conversationId, 'send');
      const sentAt = nextMessageTime(new Date(), [
        ...rows.flatMap((row) => [row.addedAt, row.readAt]),
        store.latest(conversationId),
      ]);
      const row = {
        authorId,
        conversationId,
        body: 'body' in input ? input.body : null,
        sentAt,
      };
      const id = store.insert(row);
      if ('body' in input)
        return sentMessageSchema.parse({ id, ...row, attachment: null });
      store.attach(id, input, sentAt);
      return sentMessageSchema.parse({
        id,
        ...row,
        attachment: attachmentView(conversationId, id, {
          format: input.mimeType === 'video/mp4' ? 'mp4' : 'webp',
          size: input.size,
        }),
      });
    });
  }
  function read(viewer: number, id: number, lastMessageId?: number) {
    store.immediate(() => {
      const { self, scope } = access(viewer, id, 'read');
      const at = store.target(id, viewer, scope, lastMessageId)?.at;
      if (!at) {
        if (lastMessageId !== undefined)
          throw new PublicationError(
            404,
            'MESSAGE_NOT_FOUND',
            'Message indisponible.',
          );
        return;
      }
      // D16 has a date marker only: tied historical messages are indivisible.
      if (at > (self.readAt ?? self.addedAt)) store.mark(id, viewer, at);
    });
  }
  function erase(viewer: number, id: number, messageId: number) {
    return store.immediate(() => {
      const { scope } = access(viewer, id, 'read');
      const message = store.target(id, viewer, scope, messageId);
      if (!message)
        throw new PublicationError(
          404,
          'MESSAGE_NOT_FOUND',
          'Message indisponible.',
        );
      if (message.authorId !== viewer)
        throw new PublicationError(403, 'FORBIDDEN', 'Action non autorisée.');
      return store.erase(messageId);
    });
  }
  function attachment(viewer: number, id: number, messageId: number) {
    const { scope } = access(viewer, id, 'read');
    const file = store.target(id, viewer, scope, messageId)?.file;
    if (!file)
      throw new PublicationError(
        404,
        'MESSAGE_NOT_FOUND',
        'Message indisponible.',
      );
    return { key: file.key, ...attachmentView(id, messageId, file) };
  }
  return {
    send,
    read,
    erase,
    attachment,
    authorizeUpload: (viewer: number, id: number) => access(viewer, id, 'send'),
  };
}
