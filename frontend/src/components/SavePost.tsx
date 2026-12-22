import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FeedPost } from '@2stagram/shared';
import { setSaved } from '../services/collections';
import { forgetPost } from '../hooks/usePost';
import { ApiError } from '../services/api-client';
import { Button } from './ui/Button';

/** Refreshes the current list or detail after an acknowledged bookmark change. */
export function SavePost({ post }: { post: FeedPost }) {
  const client = useQueryClient();
  const key = ['save', post.id];
  const action = useMutation({
    mutationKey: key,
    retry: false,
    networkMode: 'always',
    mutationFn: () => setSaved(post.id, !post.saved),
    onSuccess: () => client.invalidateQueries({ queryKey: ['posts'] }),
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 404) {
        await forgetPost(client, post.id);
        await client.resetQueries({ queryKey: ['posts', 'collection'] });
      }
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        aria-pressed={!!post.saved}
        disabled={action.isPending}
        onClick={(event) => {
          if (event.detail <= 1 && !client.isMutating({ mutationKey: key }))
            action.mutate();
        }}
      >
        {post.saved
          ? 'Retirer des enregistrements'
          : 'Enregistrer la publication'}
      </Button>
      {action.isError && (
        <p role="alert">
          Modification des enregistrements impossible. Réessayez.
        </p>
      )}
    </>
  );
}
