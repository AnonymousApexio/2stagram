import { useRef, useState } from 'react';
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { ApiError } from '../services/api-client';
import {
  changeRelation,
  hasIncoming,
  type FriendAction,
  type RelationList,
} from '../services/friend-service';
import { useCooldown } from './useCooldown';

const messages = {
  outgoing: 'Demande envoyée.',
  incoming: 'Cette personne vous a déjà envoyé une demande.',
  friends: 'Vous êtes amis.',
  blocked: 'Compte bloqué.',
  search: '',
};

async function apply(
  action: FriendAction,
  id: number,
): Promise<RelationList | 'search'> {
  try {
    await changeRelation(action, id);
    if (action === 'send') return 'outgoing';
    if (action === 'accept') return 'friends';
    if (action === 'block') return 'blocked';
    return 'search';
  } catch (error) {
    if (
      action === 'send' &&
      error instanceof ApiError &&
      error.status === 409
    ) {
      if (await hasIncoming(id)) return 'incoming';
    }
    throw error;
  }
}

async function refresh(client: QueryClient, action: FriendAction) {
  const revoke = action === 'block' || action === 'remove';
  // Never keep previous media visible while rechecking access, even if a read fails.
  if (revoke) {
    await client.resetQueries({
      predicate: (query) =>
        [
          'posts',
          'profile',
          'hashtags',
          'hashtag',
          'members',
          'relations',
          'notifications',
          'private-messages',
        ].includes(String(query.queryKey[0])),
    });
    await client.invalidateQueries({
      queryKey: ['relations'],
      refetchType: 'none',
    });
    return;
  } else {
    await client.invalidateQueries({
      queryKey: ['members'],
      refetchType: 'none',
    });
    if (action === 'accept' || action === 'unblock') {
      await client.invalidateQueries({ queryKey: ['notifications'] });
      await client.invalidateQueries({ queryKey: ['profile'] });
      await client.invalidateQueries({ queryKey: ['posts'] });
    }
  }
  await client.invalidateQueries({ queryKey: ['relations'] });
}

function feedback(error: Error | null) {
  if (!error) return '';
  if (error instanceof ApiError) {
    if (error.code === 'FRIEND_REQUEST_NOT_FOUND')
      return 'Demande déjà traitée.';
    if (error.status === 404) return 'Compte inexistant';
    if (error.status === 409)
      return 'Relation déjà existante. Consultez vos amis et vos demandes.';
    if (error.status === 429) return 'Trop de demandes. Réessayez plus tard.';
  }
  return 'Action impossible. Réessayez.';
}

/** Serializes actions per row and checks crossed requests before offering acceptance.
 * @param id - Other member's identifier.
 * @returns Actions, feedback and pending state for this member.
 */
export function useFriendAction(id: number) {
  const client = useQueryClient();
  const lock = useRef(false);
  const [relation, setRelation] = useState<RelationList | 'search'>();
  const { coolingDown, start } = useCooldown();
  const mutation = useMutation({
    mutationKey: ['relation-action', id],
    mutationFn: (action: FriendAction) => apply(action, id),
    retry: false,
    onSuccess: async (next, action) => {
      setRelation(next);
      await refresh(client, action);
    },
    onError: async (error) => {
      if (!(error instanceof ApiError)) return;
      if (error.status === 404) setRelation(undefined);
      if (error.status === 429 && error.retryAfterSeconds)
        start(error.retryAfterSeconds);
      if (error.status === 404 || error.status === 409)
        await client.invalidateQueries({ queryKey: ['relations'] });
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  function run(action: FriendAction) {
    if (lock.current || coolingDown) return;
    lock.current = true;
    mutation.mutate(action);
  }
  return {
    run,
    busy: mutation.isPending || coolingDown,
    error: feedback(mutation.error),
    relation,
    message: mutation.data && messages[mutation.data],
  };
}
