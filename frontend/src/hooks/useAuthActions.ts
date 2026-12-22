import { useMutation, useQueryClient } from '@tanstack/react-query';
import { login, logout, register } from '../services/auth-service';
import { CURRENT_USER_KEY } from './useCurrentUser';

/**
 * Login mutation: on success the returned account becomes the cached
 * current user, so protected pages open without a second request.
 * @returns The TanStack Query mutation of `POST /auth/login`.
 */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    gcTime: 0,
    onSuccess: (user) => {
      // A previous session may have expired while the login form was open.
      queryClient.clear();
      queryClient.setQueryData(CURRENT_USER_KEY, user);
    },
  });
}

/**
 * Sign-up mutation; it does not open a session (#51).
 * @returns The TanStack Query mutation of `POST /auth/register`.
 */
export function useRegister() {
  return useMutation({ mutationFn: register, gcTime: 0 });
}

/**
 * Logout mutation: clears every cached server data of the account.
 * @returns The TanStack Query mutation of `POST /auth/logout`.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear();
    },
  });
}
