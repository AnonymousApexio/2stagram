import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  changeConversation,
  type ConversationAction,
} from '../services/conversation-service';
import { ApiError } from '../services/api-client';
import { hideConversation, listKey } from './usePrivateMessages';

function feedback(error: Error | null) {
  if (!error) return;
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'USER_CANNOT_BE_ADDED':
        return 'Cette personne ne peut pas être ajoutée.';
      case 'USER_ALREADY_MEMBER':
        return 'Cette personne est déjà membre.';
      case 'CREATOR_ONLY':
        return 'Seul le créateur peut effectuer cette action.';
      case 'USER_NOT_FOUND':
        return 'Destinataire indisponible.';
    }
  }
  return 'Action non confirmée. Vérifiez la conversation.';
}

/** Prevents duplicate writes and refreshes permissions from the server. */
export function useConversationAction(viewer: number) {
  const client = useQueryClient();
  const [leaving, setLeaving] = useState<number>();
  const mutationKey = ['conversation-action', viewer];
  const refresh = () => client.invalidateQueries({ queryKey: listKey(viewer) });
  const mutation = useMutation({
    mutationKey,
    mutationFn: changeConversation,
    retry: false,
    networkMode: 'always',
    onSuccess: async (createdId, action) => {
      if (createdId) return;
      if (action.kind === 'leave') setLeaving(action.id);
      // A history denial must be the last word even when the inbox is stale.
      await refresh();
      if (action.kind === 'leave') {
        await hideConversation(client, viewer, action.id);
        setLeaving(undefined);
      }
      if (action.kind === 'delete')
        await client.invalidateQueries({
          queryKey: ['private-messages', viewer, 'history', action.id],
        });
    },
    onError: async (error, action) => {
      if (!(error instanceof ApiError)) return;
      if (action.kind === 'create') {
        if (error.code === 'USER_NOT_FOUND') await refresh();
        return;
      }
      if (
        error.status === 404 &&
        error.code !== 'MESSAGE_NOT_FOUND' &&
        error.code !== 'USER_NOT_FOUND'
      ) {
        await hideConversation(client, viewer, action.id);
        return;
      }
      if (
        error.status === 403 ||
        error.status === 409 ||
        action.kind === 'delete'
      )
        await refresh();
      if (action.kind === 'delete')
        await client.invalidateQueries({
          queryKey: ['private-messages', viewer, 'history', action.id],
        });
    },
  });
  function run(
    action: ConversationAction,
    done?: (id: number | undefined) => void,
  ) {
    if (client.isMutating({ mutationKey })) return;
    mutation.mutate(action, { onSuccess: done });
  }
  return {
    run,
    reset: mutation.reset,
    leaving,
    pending: mutation.isPending,
    error: feedback(mutation.error),
  };
}
