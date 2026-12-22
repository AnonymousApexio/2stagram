import { useRef } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import {
  getUnreadCount,
  listNotifications,
  markNotificationRead,
} from '../services/notification-service';
import { ApiError } from '../services/api-client';
import { useCurrentUser } from './useCurrentUser';

type Pages = InfiniteData<Awaited<ReturnType<typeof listNotifications>>>;
const countKey = (viewer?: number) =>
  ['notifications', viewer, 'unread-count'] as const;

/** Shares the authoritative unread count between the navigation and page. */
export function useUnreadCount() {
  const { data: user } = useCurrentUser();
  return useQuery({
    queryKey: countKey(user?.id),
    queryFn: getUnreadCount,
    enabled: !!user,
    retry: false,
    gcTime: 0,
  });
}

/** Keeps server ordering and updates only the acknowledged row.
 * @returns Paginated data and a guarded, non-optimistic read action.
 */
export function useNotifications() {
  const client = useQueryClient();
  const { data: user } = useCurrentUser();
  const key = ['notifications', user?.id, 'list'] as const;
  const query = useInfiniteQuery({
    queryKey: key,
    enabled: !!user,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listNotifications(pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    gcTime: 0,
  });
  const lock = useRef(false);
  const read = useMutation({
    mutationFn: markNotificationRead,
    retry: false,
    onSuccess: async (response, id) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<Pages>(
        key,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.id === id ? { ...item, isRead: true } : item,
              ),
            })),
          },
      );
      // An already-read row also returns 204, so a local decrement would be unsafe.
      await client.resetQueries({ queryKey: countKey(user?.id) });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 404)
        await client.resetQueries({ queryKey: ['notifications', user?.id] });
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  function mark(id: number, done?: () => void) {
    if (lock.current) return;
    lock.current = true;
    read.mutate(id, { onSuccess: done });
  }
  return { query, mark, read };
}
