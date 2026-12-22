import { attachmentView } from './message-attachment.ts';
import { createConversationService } from './conversations.ts';
import { createMessageWriteService } from './message-write.ts';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  ConversationMessage,
  PrivateMessage,
  PrivatePageQuery,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createPrivateMessageRepository } from '../repositories/private-messages.ts';

export interface Position {
  at: string;
  id: number;
}
interface Row {
  messageId: number;
  sentAt: string;
  authorId: number;
  body: string | null;
  deletedAt: string | null;
}

/** Projects an authorized row, including a placeholder for deleted or textless messages. */
export function presentMessage(row: Row, viewer: number): PrivateMessage {
  const common = {
    messageId: row.messageId,
    sentAt: row.sentAt,
    mine: row.authorId === viewer,
  };
  return row.deletedAt !== null || row.body === null
    ? { ...common, unavailable: true, body: null }
    : { ...common, unavailable: false, body: row.body };
}

function project(
  row: Row & {
    username: string | null;
    conversationId: number;
    file: { format: string; size: number } | null;
  },
  viewer: number,
): ConversationMessage {
  const data = presentMessage(row, viewer);
  if (
    row.deletedAt !== null ||
    row.username === null ||
    (data.unavailable && !row.file)
  )
    return {
      ...data,
      unavailable: true,
      body: null,
      isMasked: row.username === null,
      isDeleted: row.deletedAt !== null,
      author: null,
      attachment: null,
    };
  return {
    ...data,
    unavailable: false,
    isMasked: false,
    isDeleted: false,
    author: { id: row.authorId, username: row.username },
    attachment: row.file
      ? attachmentView(row.conversationId, row.messageId, row.file)
      : null,
  };
}

// Cursors are ephemeral. A restart invalidates them without storing session data.
const key = randomBytes(32);
function sign(viewer: number, collection: number, payload: string) {
  return createHmac('sha256', key)
    .update(JSON.stringify([viewer, collection, payload]))
    .digest('base64url');
}

function pagination(
  viewer: number,
  collection: number,
  query: PrivatePageQuery,
) {
  const { cursor, limit } = query;
  let after: Position | undefined;
  if (cursor) {
    const splitAt = cursor.indexOf('.');
    const payload = cursor.slice(0, splitAt);
    // The parsed query guarantees fixed-width base64url tags.
    if (
      !timingSafeEqual(
        Buffer.from(cursor.slice(splitAt + 1)),
        Buffer.from(sign(viewer, collection, payload)),
      )
    )
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Curseur invalide.');
    const point = Buffer.from(payload, 'base64url').toString();
    const split = point.lastIndexOf('|');
    after = { at: point.slice(0, split), id: Number(point.slice(split + 1)) };
  }
  function next(
    length: number,
    at: string | undefined,
    id: number | undefined,
  ) {
    if (length <= limit) return null;
    const payload = Buffer.from(at + '|' + id).toString('base64url');
    return payload + '.' + sign(viewer, collection, payload);
  }
  return { after, limit, next };
}

/** Binds pagination to the viewer and collection. Zero denotes the conversation list. */
export function createPrivateMessageService(
  store: ReturnType<typeof createPrivateMessageRepository>,
) {
  function list(viewer: number, query: PrivatePageQuery) {
    const { after, limit, next } = pagination(viewer, 0, query);
    const rows = store.list(viewer, limit + 1, after);
    const last = rows.at(limit - 1);
    return {
      items: rows
        .slice(0, limit)
        .map(
          ({
            conversationId,
            members,
            name,
            isGroup,
            createdById,
            last,
            unreadCount,
          }) => ({
            id: conversationId,
            conversationId,
            members,
            name,
            isGroup,
            createdById,
            unreadCount,
            username: isGroup
              ? (name ?? 'Groupe')
              : (members.find((m) => m.userId !== viewer)?.username ?? ''),
            lastMessage: last ? project(last, viewer) : null,
          }),
        ),
      nextCursor: next(rows.length, last?.createdAt, last?.conversationId),
    };
  }
  function history(viewer: number, id: number, query: PrivatePageQuery) {
    const { after, limit, next } = pagination(viewer, id, query);
    const rows = store.history(viewer, id, limit + 1, after);
    if (!rows)
      throw new PublicationError(
        404,
        'CONVERSATION_NOT_FOUND',
        'Conversation indisponible.',
      );
    const last = rows.at(limit - 1);
    return {
      items: rows.slice(0, limit).map((row) => project(row, viewer)),
      nextCursor: next(rows.length, last?.sentAt, last?.messageId),
    };
  }
  return {
    unread: store.unread,
    list,
    history,
    ...createMessageWriteService(store.writes),
    ...createConversationService(store.rooms, store.writes),
  };
}
