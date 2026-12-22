import {
  postDetailSchema,
  postPageSchema,
  postSchema,
  publicationSettingSchema,
  type PhotoEdits,
  type FeedPost,
  reshareResultSchema,
  type PublicationSetting,
  type PublicationVisibility,
} from '@2stagram/shared';
import { ApiError, API_PREFIX, apiRequest } from './api-client';

const settingsPath = '/users/me/publication-settings';

/** Verifies that a media URL belongs to the same API resource. */
export function checkedPost<T extends FeedPost>(post: T): T {
  if (post.media === null) {
    if (post.root) checkedPost(post.root);
    if (
      (post.root && post.root.id !== post.rootPostId) ||
      (post.source && post.source.id !== post.sourcePostId)
    )
      throw new ApiError(
        200,
        'INVALID_RESPONSE',
        'Source de repartage invalide.',
      );
    return post;
  }
  if (post.media.url !== `${API_PREFIX}/posts/${post.id}/media`) {
    throw new ApiError(200, 'INVALID_RESPONSE', 'Adresse du média invalide.');
  }
  return post;
}

/** Loads the next page, optionally scoped to one author. The cursor is opaque. */
export async function listPosts(cursor?: string | null, userId?: number) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  if (userId !== undefined) params.set('userId', String(userId));
  const page = await apiRequest('/posts?' + params, { schema: postPageSchema });
  return { ...page, items: page.items.map(checkedPost) };
}

/** Loads an accessible post and unwraps the detail response. */
export async function getPost(id: number): Promise<FeedPost> {
  const result = await apiRequest('/posts/' + id, { schema: postDetailSchema });
  return checkedPost(result.post);
}

function upload(file: File, edits?: PhotoEdits) {
  const body = new FormData();
  if (edits) body.append('edits', JSON.stringify(edits));
  body.append('file', file);
  return body;
}

function versionHeaders(version: number) {
  return { 'If-Match': `"${version}"` };
}

/** Creates one post. Reuse the same key only when retrying the same request. */
export async function createPost(
  file: File,
  caption: string,
  key: string,
  edits?: PhotoEdits,
) {
  const body = upload(file, edits);
  if (caption.trim()) body.append('caption', caption.trim());
  return checkedPost(
    await apiRequest('/posts', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body,
      schema: postSchema,
    }),
  );
}

/** Changes or clears the caption using the version last shown to the author. */
export async function updateCaption(
  id: number,
  version: number,
  caption: string | null,
) {
  return checkedPost(
    await apiRequest('/posts/' + id, {
      method: 'PATCH',
      headers: versionHeaders(version),
      body: { caption },
      schema: postSchema,
    }),
  );
}

/** Replaces only the media and returns the new version for subsequent edits. */
export async function replaceMedia(
  id: number,
  version: number,
  file: File,
  edits?: PhotoEdits,
) {
  return checkedPost(
    await apiRequest(`/posts/${id}/media`, {
      method: 'PUT',
      headers: versionHeaders(version),
      body: upload(file, edits),
      schema: postSchema,
    }),
  );
}

/** Deletes a post only if its version still matches. */
export function deletePost(id: number, version: number) {
  return apiRequest('/posts/' + id, {
    method: 'DELETE',
    headers: versionHeaders(version),
  });
}

/** Reads the account-wide visibility used for every post. */
export function getPublicationSettings(): Promise<PublicationSetting> {
  return apiRequest(settingsPath, { schema: publicationSettingSchema });
}

/** Changes visibility for both existing and future posts. */
export function setVisibility(
  postVisibility: PublicationVisibility,
): Promise<PublicationSetting> {
  return apiRequest(settingsPath, {
    method: 'PATCH',
    body: { postVisibility },
    schema: publicationSettingSchema,
  });
}

/** Creates a reshare of an accessible source using the supplied retry key. */
export function resharePost(postId: number, key: string, caption?: string) {
  return apiRequest('/posts/' + postId + '/reshares', {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: caption ? { caption } : {},
    schema: reshareResultSchema,
  });
}

/** Reads only the authenticated media resource of the selected post. */
export async function loadEditablePhoto(id: number) {
  const response = await fetch(API_PREFIX + '/posts/' + id + '/media', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Photo inaccessible.');
  const blob = await response.blob();
  if (blob.type !== 'image/webp') throw new Error('Format non modifiable.');
  return new File([blob], 'publication.webp', { type: blob.type });
}
