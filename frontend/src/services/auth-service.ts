import {
  publicUserSchema,
  type LoginBody,
  type PublicUser,
  type RegisterBody,
} from '@2stagram/shared';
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

/**
 * Opens a session (`POST /auth/login`, #51).
 * @param body Single identifier (pseudo, e-mail or phone) and password.
 * @returns The signed-in public account; the cookie is set by the browser.
 * @throws ApiError, e.g. `AUTHENTICATION_FAILED` or `RATE_LIMITED`.
 */
export function login(body: LoginBody): Promise<PublicUser> {
  return apiRequest('/auth/login', {
    method: 'POST',
    body,
    schema: publicUserSchema,
    redirectOnUnauthorized: false,
  });
}

/**
 * Creates an account and opens a session (`POST /auth/register`).
 * @param body Pseudo, password, e-mail and optional phone.
 * @returns The created and signed-in public account; the cookie is set by the browser.
 * @throws ApiError, e.g. `IDENTITY_UNAVAILABLE` or `RATE_LIMITED`.
 */
export function register(body: RegisterBody): Promise<PublicUser> {
  return apiRequest('/auth/register', {
    method: 'POST',
    body,
    schema: publicUserSchema,
    redirectOnUnauthorized: false,
  });
}

/**
 * Ends the current session (`POST /auth/logout`, 204).
 * @throws ApiError when the server cannot be reached.
 */
export function logout(): Promise<void> {
  return apiRequest('/auth/logout', {
    method: 'POST',
    redirectOnUnauthorized: false,
  });
}
