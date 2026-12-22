import { postPageSchema, reshareSchema, type Reshare } from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';
import { checkedPost } from './post-service';

export type Collection = 'saved-posts' | 'reposts';

/** Loads only the current member's collection, checking linked media before rendering. */
export async function listCollection(
  kind: Collection,
  viewer: number,
  cursor: string | null,
) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  const page = await apiRequest('/users/me/' + kind + '?' + params, {
    schema: postPageSchema,
  });
  for (const post of page.items) {
    if (
      kind === 'reposts'
        ? post.media !== null || post.userId !== viewer
        : !post.saved
    )
      throw new ApiError(200, 'INVALID_RESPONSE', 'Liste invalide.');
    checkedPost(post);
  }
  return page;
}

/** Sets the viewer's bookmark without sending an account identifier. */
export async function setSaved(id: number, saved: boolean) {
  const result = await apiRequest<unknown>('/posts/' + id + '/saved', {
    method: saved ? 'PUT' : 'DELETE',
  });
  if (result !== undefined)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Action non confirmée.');
}

/** Updates the selected frame only, preserving the original and its version. */
export async function editFrame(post: Reshare, caption: string | null) {
  const result = await apiRequest('/posts/' + post.id, {
    method: 'PATCH',
    headers: { 'If-Match': '"' + post.version + '"' },
    body: { caption },
    schema: reshareSchema,
  });
  if (
    result.id !== post.id ||
    result.userId !== post.userId ||
    result.version <= post.version ||
    result.caption !== caption
  )
    throw new ApiError(200, 'INVALID_RESPONSE', 'Modification non confirmée.');
  return checkedPost(result);
}
