import {
  friendListSchema,
  friendRequestsSchema,
  acceptedFriendSchema,
  sentFriendRequestSchema,
  sendFriendRequestSchema,
  type FriendList,
} from '@2stagram/shared';
import { apiRequest } from './api-client';

export type RelationList = 'incoming' | 'outgoing' | 'friends' | 'blocked';
export type FriendAction =
  'send' | 'accept' | 'decline' | 'cancel' | 'remove' | 'block' | 'unblock';
const requests = '/friends/requests';

/** Returns one page of members with consistent identifiers across lists.
 * @param kind - Relationship list for the current session.
 * @param cursor - Opaque continuation, or null for the first page.
 * @throws ApiError on HTTP failure or malformed response.
 */
export async function listRelations(
  kind: RelationList,
  cursor: string | null,
): Promise<FriendList> {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  if (kind === 'friends' || kind === 'blocked') {
    const path = kind === 'friends' ? '/friends' : '/blocks';
    return apiRequest(path + '?' + params, { schema: friendListSchema });
  }
  params.set('type', kind);
  const page = await apiRequest(requests + '?' + params, {
    schema: friendRequestsSchema,
  });
  return {
    nextCursor: page.nextCursor,
    items: page.items.map(({ userId, username, avatarUrl }) => ({
      id: userId,
      username,
      avatarUrl,
    })),
  };
}

/** Checks fresh incoming pages after a conflict without guessing its direction.
 * @param id - Other member's identifier.
 * @returns True only after finding this member in the incoming list.
 */
export async function hasIncoming(id: number) {
  let cursor: string | null = null;
  const visited = new Set<string | null>();
  while (!visited.has(cursor)) {
    visited.add(cursor);
    const page = await listRelations('incoming', cursor);
    if (page.items.some((person) => person.id === id)) return true;
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return false;
}

/** Applies a single user-initiated relationship change without automatic retries.
 * @param action - Requested operation.
 * @param id - Target member, never the session actor.
 * @throws ApiError when the change is refused or cannot be confirmed.
 */
export async function changeRelation(action: FriendAction, id: number) {
  const request = requests + '/' + id;
  switch (action) {
    case 'send':
      return apiRequest(requests, {
        method: 'POST',
        body: sendFriendRequestSchema.parse({ recipientId: id }),
        schema: sentFriendRequestSchema,
      });
    case 'accept':
      return apiRequest(request + '/accept', {
        method: 'POST',
        schema: acceptedFriendSchema,
      });
    case 'decline':
      return apiRequest(request + '/decline', { method: 'POST' });
    case 'cancel':
      return apiRequest(request, { method: 'DELETE' });
    case 'remove':
      return apiRequest('/friends/' + id, { method: 'DELETE' });
    case 'block':
    case 'unblock':
      return apiRequest('/blocks/' + id, {
        method: action === 'block' ? 'POST' : 'DELETE',
      });
  }
}
