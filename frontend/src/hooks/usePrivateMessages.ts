import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import {
  listPrivateConversations,
  listPrivateMessages,
} from '../services/private-message-service';
import { ApiError } from '../services/api-client';

type Lists = InfiniteData<Awaited<ReturnType<typeof listPrivateConversations>>>;
export const listKey = (viewer: number) =>
  ['private-messages', viewer, 'list'] as const;
/** Removes a denied pair from every page without reopening its history. */
export async function hideConversation(
  client: QueryClient,
  viewer: number,
  id: number,
) {
  // A stale list must not immediately reopen a denied conversation.
  await client.cancelQueries({ queryKey: listKey(viewer) });
  client.setQueryData<Lists>(
    listKey(viewer),
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.filter((item) => item.conversationId !== id),
        })),
      },
  );
}
const options = {
  initialPageParam: null as string | null,
  retry: false,
  gcTime: 0,
} as const;

/** Scopes private lists to the authenticated viewer and releases inactive data. */
export function usePrivateConversations(viewer: number) {
  const client = useQueryClient();
  const queryKey = listKey(viewer);
  const query = useInfiniteQuery({
    ...options,
    queryKey,
    queryFn: ({ pageParam }) => listPrivateConversations(pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, restart: () => void client.resetQueries({ queryKey }) };
}

/** Evicts stale conversations on denial and never reuses a previous member's page. */
export function usePrivateMessages(viewer: number, id: number) {
  const client = useQueryClient();
  const queryKey = ['private-messages', viewer, 'history', id] as const;
  const query = useInfiniteQuery({
    ...options,
    queryKey,
    queryFn: async ({ pageParam }) => {
      try {
        return await listPrivateMessages(id, pageParam);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          await hideConversation(client, viewer, id);
        }
        throw error;
      }
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, restart: () => void client.resetQueries({ queryKey }) };
}
