import {
  postDetailSchema,
  postPageSchema,
  postSchema,
  publicationSettingSchema,
  type Post,
  type PublicationSetting,
  type PublicationVisibility,
} from '@2stagram/shared';
import { ApiError, API_PREFIX, apiRequest } from './api-client';

const settingsPath = '/users/me/publication-settings';

/** Verifies that a media URL belongs to the same API resource. */
export function checkedPost(post: Post) {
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
export async function getPost(id: number): Promise<Post> {
  const result = await apiRequest('/posts/' + id, { schema: postDetailSchema });
  return checkedPost(result.post);
}

function upload(file: File) {
  const body = new FormData();
  body.append('file', file);
  return body;
}

function versionHeaders(version: number) {
  return { 'If-Match': `"${version}"` };
}

/** Creates one post. Reuse the same key only when retrying the same request. */
export async function createPost(file: File, caption: string, key: string) {
  const body = upload(file);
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
export async function replaceMedia(id: number, version: number, file: File) {
  return checkedPost(
    await apiRequest(`/posts/${id}/media`, {
      method: 'PUT',
      headers: versionHeaders(version),
      body: upload(file),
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
