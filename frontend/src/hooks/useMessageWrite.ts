import { useRef } from 'react';
import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type {
  SendMessage,
  SentMessage,
  ConversationMessage,
} from '@2stagram/shared';
import {
  sendPrivateMessage,
  markPrivateMessages,
  type listPrivateMessages,
  type listPrivateConversations,
} from '../services/private-message-service';
import { useCurrentUser } from './useCurrentUser';
import { ApiError } from '../services/api-client';
import { listKey, hideConversation } from './usePrivateMessages';

type History = InfiniteData<Awaited<ReturnType<typeof listPrivateMessages>>>;

type Submission = SendMessage | File | number;
function prepend(
  history: History,
  sent: SentMessage,
  username: string,
): History {
  if (
    history.pages.some((page) =>
      page.items.some((item) => item.messageId === sent.id),
    )
  )
    return history;
  const item: ConversationMessage = {
    author: { id: sent.authorId, username },
    isDeleted: false,
    isMasked: false,
    ...(sent.attachment
      ? { body: null, attachment: sent.attachment }
      : { body: sent.body, attachment: null }),
    messageId: sent.id,
    sentAt: sent.sentAt,
    mine: true,
    unavailable: false,
  };
  return {
    ...history,
    pages: history.pages.map((page, index) =>
      index ? page : { ...page, items: [item, ...page.items] },
    ),
  };
}

/** Serializes deliberate actions and disables retries, including offline replay. */
export function useMessageWrite(viewer: number, id: number) {
  const client = useQueryClient();
  const user = useCurrentUser().data;
  const key = ['private-messages', viewer, 'history', id] as const;
  const lock = useRef(false);
  const mutation = useMutation<SentMessage | void, Error, Submission>({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (action: Submission) =>
      typeof action === 'number'
        ? markPrivateMessages(id, action)
        : sendPrivateMessage(id, viewer, action),
    onSuccess: async (sent) => {
      if (!sent) {
        await Promise.all([
          client.invalidateQueries({ queryKey: listKey(viewer) }),
          client.invalidateQueries({
            queryKey: ['private-messages', viewer, 'unread-count'],
          }),
        ]);
        return;
      }
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<History>(key, (data) =>
        data && user?.id === viewer ? prepend(data, sent, user.username) : data,
      );
      const list = client.getQueryData<
        InfiniteData<Awaited<ReturnType<typeof listPrivateConversations>>>
      >(listKey(viewer));
      if (
        list?.pages.some((page) =>
          page.items.some(
            (item) => item.conversationId === id && 'lastMessage' in item,
          ),
        )
      )
        await client.invalidateQueries({ queryKey: listKey(viewer) });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 404) {
        if (error.code === 'MESSAGE_NOT_FOUND')
          await client.invalidateQueries({ queryKey: key });
        else await hideConversation(client, viewer, id);
      }
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  function run(action: Submission, done?: () => void) {
    if (lock.current) return;
    lock.current = true;
    mutation.mutate(action, {
      onSuccess: () => {
        if (action instanceof File) mutation.reset();
        done?.();
      },
    });
  }
  return {
    run,
    reset: mutation.reset,
    pending: mutation.isPending,
    failed: mutation.isError,
    reading: typeof mutation.variables === 'number',
  };
}
