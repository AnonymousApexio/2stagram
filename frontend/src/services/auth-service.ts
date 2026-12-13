import { publicUserSchema, type PublicUser } from '@2stagram/shared';
import { apiRequest } from './api-client';

/**
 * Reads the account of the current session.
 * @returns The public account; a 401 means no valid session.
 * @throws ApiError, never redirecting by itself: callers decide on a 401.
 */
export function getCurrentUser(): Promise<PublicUser> {
  return apiRequest('/auth/me', {
    schema: publicUserSchema,
    redirectOnUnauthorized: false,
  });
}
