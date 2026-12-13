import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../services/api-client';
import { getCurrentUser } from '../services/auth-service';

/** Query key of the current session's account. */
export const CURRENT_USER_KEY = ['auth', 'me'] as const;

/**
 * Current session's account, cached by TanStack Query. A 401 is final (no
 * retry): it simply means the visitor is not signed in.
 * @returns The query state of `GET /auth/me`.
 */
export function useCurrentUser() {
  return useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: getCurrentUser,
    staleTime: 60_000,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 401) && failureCount < 1,
  });
}
