import { useRef } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type { CommentView } from '@2stagram/shared';
import { ApiError } from '../services/api-client';
import {
  listComments,
  changeComment,
  type CommentAction,
} from '../services/comment-service';
import { forgetPost } from './usePost';

type Thread = InfiniteData<Awaited<ReturnType<typeof listComments>>>;
type Change = Awaited<ReturnType<typeof changeComment>>;
const key = (id: number) => ['posts', 'comments', id] as const;

function update(item: CommentView, result: Change): CommentView {
  if (result.kind === 'add' || item.commentId !== result.id) return item;
  if (result.kind === 'edit') return result.comment;
  if (result.kind === 'vote') return { ...item, ...result.counts };
  return {
    ...item,
    deleted: true,
    content: null,
    myReaction: null,
    likeCount: 0,
    dislikeCount: 0,
  };
}

function reconcile(data: Thread, result: Change): Thread {
  const added = result.kind === 'add' ? result.comment : null;
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((root) => {
      const replies = root.replies.map((reply) => update(reply, result));
      if (
        added?.parentId === root.commentId &&
        !replies.some((reply) => reply.commentId === added.commentId)
      )
        replies.push(added);
      return { ...update(root, result), replies };
    }),
  }));
  const last = pages.at(-1);
  // A new root belongs after the unseen pages, never ahead of their cursor.
  if (
    added &&
    added.parentId === null &&
    last &&
    !last.nextCursor &&
    !pages.some((page) =>
      page.items.some((item) => item.commentId === added.commentId),
    )
  ) {
    last.items.push({ ...added, replies: [] });
  }
  return { ...data, pages };
}

function errorMessage(error: Error | null) {
  if (!error) return '';
  if (error instanceof ApiError) {
    if (error.status === 503)
      return 'Service des commentaires temporairement indisponible (503). Réessayez plus tard.';
    if (error.status === 403) return 'Action non autorisée.';
    if (error.status === 404 || error.status === 422)
      return 'Ce commentaire n’est plus disponible.';
    if (error.status === 409)
      return 'Envoi en conflit. Vérifiez la discussion avant de réessayer.';
    if (error.status === 429) return 'Trop de tentatives. Réessayez plus tard.';
  }
  return 'Action impossible. Réessayez.';
}

/** Reads the discussion and removes inaccessible media on loss of access. */
export function useComments(postId: number) {
  const client = useQueryClient();
  return useInfiniteQuery({
    queryKey: key(postId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      try {
        return await listComments(postId, pageParam);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          await forgetPost(client, postId);
        throw error;
      }
    },
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    gcTime: 0,
  });
}

/** Applies confirmed results only, keeping drafts available on failure. */
export function useCommentAction(postId: number) {
  const client = useQueryClient();
  const lock = useRef(false);
  const mutation = useMutation({
    mutationFn: (action: CommentAction) => changeComment(postId, action),
    retry: false,
    onSuccess: async (result) => {
      await client.cancelQueries({ queryKey: key(postId) });
      client.setQueryData<Thread>(
        key(postId),
        (data) => data && reconcile(data, result),
      );
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.code === 'POST_NOT_FOUND')
        await forgetPost(client, postId);
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  function run(action: CommentAction, done?: () => void) {
    if (lock.current) return;
    lock.current = true;
    mutation.mutate(action, { onSuccess: done });
  }
  return {
    run,
    pending: mutation.isPending,
    error: errorMessage(mutation.error),
    reset: mutation.reset,
    saved: mutation.isSuccess,
  };
}
