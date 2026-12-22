import {
  myProfileSchema,
  publicProfileSchema,
  memberSearchQuerySchema,
  memberSearchResponseSchema,
  patchProfileSchema,
  type PatchProfile,
} from '@2stagram/shared';
import { z } from 'zod';
import { checkedPost } from './post-service';
import { ApiError, apiRequest } from './api-client';

// Validate the full response, then discard private contact and role information.
const ownerSchema = myProfileSchema.transform(
  ({ id, username, bio, avatarUrl, postVisibility, groupInvitePolicy }) => ({
    id,
    username,
    bio,
    avatarUrl,
    postVisibility,
    groupInvitePolicy,
  }),
);
export type OwnProfile = z.infer<typeof ownerSchema>;

export const memberSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .refine(
      (q) => memberSearchQuerySchema.shape.q.safeParse(q).success,
      'Saisissez entre 1 et 30 caractères.',
    ),
});
export const profileFormSchema = myProfileSchema
  .pick({ postVisibility: true, groupInvitePolicy: true })
  .extend({
    bio: z
      .string()
      .trim()
      .refine(
        (value) => [...value].length <= 500,
        'La bio ne peut pas dépasser 500 caractères.',
      )
      .refine(
        (bio) => patchProfileSchema.safeParse({ bio }).success,
        'Vérifiez votre bio. Seuls les liens HTTP ou HTTPS sont autorisés.',
      ),
  });
export type ProfileForm = z.infer<typeof profileFormSchema>;

function pagination(next: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (next) params.set('cursor', next);
  return params;
}

/** Loads a profile with only the posts visible to this viewer.
 * @param username - Route parameter, preserving its original case.
 * @param next - Opaque continuation from the preceding response.
 * @throws ApiError for unavailable profiles or unexpected media paths.
 */
export async function getProfile(username: string, next: string | null = null) {
  const data = await apiRequest(
    '/users/' + encodeURIComponent(username) + '?' + pagination(next),
    {
      schema: publicProfileSchema,
      redirectOnUnauthorized: false,
    },
  );
  if (data.posts.some((post) => checkedPost(post).userId !== data.id)) {
    throw new ApiError(200, 'INVALID_RESPONSE', 'Publication invalide.');
  }
  return data;
}

/** Searches by literal username prefix, keeping cursor encoding intact. */
export function searchMembers(q: string, next: string | null = null) {
  const params = pagination(next);
  params.set('q', q);
  return apiRequest('/users?' + params, { schema: memberSearchResponseSchema });
}

/** Reads the session owner's editable profile without retaining contact data. */
export function getOwnProfile() {
  return apiRequest('/profile/me', { schema: ownerSchema });
}

/** Sends only changed fields. The server identifies the owner from the session. */
export function updateProfile(changes: PatchProfile) {
  return apiRequest('/profile/me', {
    method: 'PATCH',
    body: patchProfileSchema.parse(changes),
    schema: ownerSchema,
  });
}
