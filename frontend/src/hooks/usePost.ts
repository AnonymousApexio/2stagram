import { postPathIdSchema, type Post } from '@2stagram/shared';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ApiError } from '../services/api-client';
import { getPost, type listPosts } from '../services/post-service';

export const feedKey = ['posts', 'feed'] as const;
const detailKey = (id: number) => ['posts', 'detail', id] as const;
type Feed = InfiniteData<Awaited<ReturnType<typeof listPosts>>>;

/** Checks whether a post may no longer be displayed. */
export function isUnavailable(error: unknown) {
  return error instanceof ApiError && [403, 404].includes(error.status);
}

/** Reconciles all loaded pages without changing their opaque cursor chain. */
async function reconcileFeed(client: QueryClient, id: number, revision?: Post) {
  // The new caption can change which galleries include this post.
  client.removeQueries({ queryKey: ['posts', 'hashtag'], type: 'inactive' });
  client.removeQueries({ queryKey: ['hashtags'], type: 'inactive' });
  await client.cancelQueries({ queryKey: feedKey, exact: true });
  client.setQueryData<Feed>(
    feedKey,
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: revision
            ? page.items.map((item) =>
                item.id === id && item.version <= revision.version
                  ? revision
                  : item,
              )
            : page.items.filter((item) => item.id !== id),
        })),
      },
  );
}

/** Clears the cached detail after deletion or loss of access. */
export async function forgetPost(client: QueryClient, id: number) {
  await client.cancelQueries({ queryKey: detailKey(id) });
  client.setQueryData(detailKey(id), null);
  await reconcileFeed(client, id);
}

/** Publishes a confirmed revision to the cache and schedules a fresh feed. */
export async function cachePost(client: QueryClient, post: Post) {
  await client.cancelQueries({ queryKey: detailKey(post.id) });
  client.setQueryData<Post | null>(detailKey(post.id), (previous) =>
    previous && previous.version > post.version ? previous : post,
  );
  await reconcileFeed(client, post.id, post);
  await client.invalidateQueries({ queryKey: feedKey });
}

/** Loads a numeric route id. Missing ids identify the creation route. */
export function usePost() {
  const { postId } = useParams();
  const id = postPathIdSchema.safeParse(postId).data;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: detailKey(id ?? 0),
    enabled: id !== undefined,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      if (!id) throw new Error('Identifiant invalide.');
      try {
        return await getPost(id);
      } catch (error) {
        if (isUnavailable(error)) {
          await reconcileFeed(client, id);
          return null;
        }
        throw error;
      }
    },
  });
  return { isEditing: postId !== undefined, isInvalid: !id, query };
}
