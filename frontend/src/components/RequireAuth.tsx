import { Navigate, Outlet, useLocation } from 'react-router';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { ApiError } from '../services/api-client';
import { PageLayout } from './ui/PageLayout';
import { ErrorState, LoadingState } from './ui/States';

/** Path of the login page, target of every redirect without session. */
export const LOGIN_PATH = '/connexion';

/**
 * Guards the protected routes: checks the session with `GET /auth/me`,
 * sends a visitor without session to the login page and keeps the asked
 * address so the login can bring them back.
 */
export function RequireAuth() {
  const location = useLocation();
  const { isPending, error, refetch } = useCurrentUser();
  if (isPending) {
    return (
      <PageLayout>
        <LoadingState />
      </PageLayout>
    );
  }
  if (error instanceof ApiError && error.status === 401) {
    return <Navigate to={LOGIN_PATH} replace state={{ from: location }} />;
  }
  if (error) {
    return (
      <PageLayout>
        <ErrorState
          message="Impossible de vérifier votre session."
          onRetry={() => void refetch()}
        />
      </PageLayout>
    );
  }
  return <Outlet />;
}
