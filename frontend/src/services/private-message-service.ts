import {
  unreadCountSchema,
  type ConversationPage,
  type MessagePage,
  type ConversationSummary,
  type ConversationMessage,
  type PrivateMessage,
  conversationPageSchema,
  messagePageSchema,
  privateConversationPageSchema,
  sendMessageSchema,
  readMessagesSchema,
  sentMessageSchema,
  type SendMessage,
  privateMessagePageSchema,
} from '@2stagram/shared';
import type { infer as inferOutput } from 'zod';
import { API_PREFIX, apiRequest, ApiError } from './api-client';

function checkMedia(id: number, item: ConversationMessage) {
  if (
    item.attachment &&
    (item.unavailable ||
      item.isDeleted ||
      item.isMasked ||
      item.attachment.url !== attachmentPath(id, item.messageId))
  )
    throw new ApiError(200, 'INVALID_RESPONSE', 'Pièce jointe invalide.');
}

function attachmentPath(id: number, messageId: number) {
  return (
    API_PREFIX +
    '/conversations/' +
    id +
    '/messages/' +
    messageId +
    '/attachment'
  );
}

/** Sends exactly one text or file and verifies the acknowledgement before display. */
export async function sendPrivateMessage(
  id: number,
  viewer: number,
  input: SendMessage | File,
) {
  let body: FormData | SendMessage;
  if (input instanceof File) {
    body = new FormData();
    body.append('file', input);
  } else body = sendMessageSchema.parse(input);
  const sent = await apiRequest('/conversations/' + id + '/messages', {
    method: 'POST',
    body,
    schema: sentMessageSchema,
  });
  if (
    sent?.conversationId !== id ||
    sent.authorId !== viewer ||
    (body instanceof FormData
      ? sent.body !== null ||
        sent.attachment?.url !== attachmentPath(id, sent.id)
      : sent.body !== body.body || sent.attachment !== null)
  )
    throw new ApiError(201, 'INVALID_RESPONSE', 'Envoi non confirmé.');
  return sent;
}

/** Marks only the displayed boundary, never newer unseen messages. */
export async function markPrivateMessages(id: number, lastMessageId: number) {
  const result = await apiRequest<unknown>('/conversations/' + id + '/read', {
    method: 'POST',
    body: readMessagesSchema.parse({ lastMessageId }),
  });
  if (result !== undefined)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Lecture non confirmée.');
}

function page(cursor: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  return '?' + params;
}

// Preserve the original read-only payloads without synthesizing membership or authors.
type InboxRow =
  | ConversationSummary
  | inferOutput<typeof privateConversationPageSchema>['items'][number];
const inboxSchema = conversationPageSchema.or(privateConversationPageSchema);
const historySchema = messagePageSchema.or(privateMessagePageSchema);

/** Reads the viewer's conversations without acknowledging messages. */
export async function listPrivateConversations(cursor: string | null) {
  const result = await apiRequest<
    Pick<ConversationPage, 'nextCursor'> & { items: InboxRow[] }
  >('/conversations' + page(cursor), {
    schema: inboxSchema,
  });
  for (const item of result.items)
    if ('lastMessage' in item && item.lastMessage)
      checkMedia(item.conversationId, item.lastMessage);
  return result;
}

/** Reads one authorized page of history. No attachment URL is requested. */
export async function listPrivateMessages(id: number, cursor: string | null) {
  const result = await apiRequest<
    Pick<MessagePage, 'nextCursor'> & {
      items: (ConversationMessage | PrivateMessage)[];
    }
  >('/conversations/' + id + '/messages' + page(cursor), {
    schema: historySchema,
  });
  for (const item of result.items)
    if ('attachment' in item) checkMedia(id, item);
  return result;
}

/** Reads the session-wide total, independently of conversation pagination. */
export function unreadMessages() {
  return apiRequest('/conversations/unread-count', {
    schema: unreadCountSchema,
  });
}
