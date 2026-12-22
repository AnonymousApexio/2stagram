import {
  createConversationSchema,
  conversationCreatedSchema,
  renameConversationSchema,
  renamedConversationSchema,
  addMemberSchema,
  addedMemberSchema,
  type CreateConversation,
} from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';

export type ConversationAction =
  | { kind: 'create'; input: CreateConversation }
  | { kind: 'rename'; id: number; name: string }
  | { kind: 'add' | 'remove'; id: number; userId: number }
  | { kind: 'leave'; id: number }
  | { kind: 'delete'; id: number; messageId: number };

function invalid(): never {
  throw new ApiError(200, 'INVALID_RESPONSE', 'Action non confirmée.');
}

/** Checks each acknowledgement before refreshing the authorized views. */
export async function changeConversation(action: ConversationAction) {
  const base = '/conversations';
  if (action.kind === 'create') {
    const body = createConversationSchema.parse(action.input);
    const result = await apiRequest(base, {
      method: 'POST',
      body,
      schema: conversationCreatedSchema,
    });
    if (result?.isGroup !== 'name' in body) invalid();
    return result.id;
  }
  const path = base + '/' + action.id;
  if (action.kind === 'rename') {
    const body = renameConversationSchema.parse({ name: action.name });
    const result = await apiRequest(path, {
      method: 'PATCH',
      body,
      schema: renamedConversationSchema,
    });
    if (result?.id !== action.id || result.name !== body.name) invalid();
    return;
  }
  if (action.kind === 'add') {
    const body = addMemberSchema.parse({ userId: action.userId });
    const result = await apiRequest(path + '/members', {
      method: 'POST',
      body,
      schema: addedMemberSchema,
    });
    if (result?.conversationId !== action.id || result.userId !== action.userId)
      invalid();
    return;
  }
  const suffix =
    action.kind === 'delete'
      ? '/messages/' + action.messageId
      : '/members/' + (action.kind === 'leave' ? 'me' : action.userId);
  if (
    (await apiRequest<unknown>(path + suffix, { method: 'DELETE' })) !==
    undefined
  )
    invalid();
}
