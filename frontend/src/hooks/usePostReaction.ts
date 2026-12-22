import { useEffect } from 'react';
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { CommentVote } from '@2stagram/shared';
import {
  getPostReaction,
  setPostReaction,
} from '../services/post-reaction-service';
import { ApiError } from '../services/api-client';
import { useCurrentUser } from './useCurrentUser';

function message(error: Error | null) {
  if (error instanceof ApiError) {
    if (error.status === 404)
      return 'Votes indisponibles pour cette publication.';
    if (error.status === 403) return 'Vote non autorisé.';
  }
  return 'Vote non confirmé. Réessayez.';
}

/** Shares the last confirmed state across feed and detail for this viewer only.
 * @param postId - Original publication identifier.
 * @param visible - Enables reads for the detail or a visible feed card.
 * @returns Confirmed counts, pending state, retry and explicit vote controls.
 */
export function usePostReaction(postId: number, visible: boolean) {
  const client = useQueryClient();
  const { data: user } = useCurrentUser();
  const key = ['posts', 'reaction', user?.id, postId] as const;
  const busy = useIsMutating({ mutationKey: key }) > 0;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getPostReaction(postId, signal),
    enabled: !!user && visible && !busy,
    staleTime: 30000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    // Leave the request alone if another visible view still needs it.
    if (!visible)
      void client.cancelQueries({
        queryKey: ['posts', 'reaction', user?.id, postId],
        exact: true,
        type: 'inactive',
        fetchStatus: 'fetching',
      });
  }, [visible, client, postId, user?.id]);
  const write = useMutation({
    mutationKey: key,
    mutationFn: (vote: CommentVote | null) => setPostReaction(postId, vote),
    retry: false,
    onMutate: () => client.getQueryCache().find({ queryKey: key }),
    onSuccess: async (counts, vote, original) => {
      if (
        !original ||
        client.getQueryCache().find({ queryKey: key }) !== original
      )
        return;
      await client.cancelQueries({ queryKey: key });
      if (client.getQueryCache().find({ queryKey: key }) === original)
        client.setQueryData(key, counts);
    },
  });
  function choose(vote: CommentVote) {
    if (
      !query.data ||
      query.isFetching ||
      client.isMutating({ mutationKey: key })
    )
      return;
    write.mutate(query.data.myReaction === vote ? null : vote);
  }
  return {
    query,
    choose,
    busy,
    error: write.isError ? message(write.error) : null,
  };
}
