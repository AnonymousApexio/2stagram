import type { ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { LOGIN_PATH, RequireAuth } from './components/RequireAuth';
import { PageLayout } from './components/ui/PageLayout';
import { NotFoundPage } from './pages/NotFoundPage';

/** Path of the sign-up page. */
export const REGISTER_PATH = '/inscription';

// Temporary screens, replaced by the approved pages of #64 and the next waves.
function pendingScreen(title: string): ReactNode {
  return (
    <PageLayout title={title} width="narrow">
      <p>Écran en cours d’intégration.</p>
    </PageLayout>
  );
}

/**
 * Application routes: public pages (login, sign-up), pages behind
 * {@link RequireAuth}, and the 404 page for every other address.
 */
export const appRoutes: RouteObject[] = [
  { path: LOGIN_PATH, element: pendingScreen('Connexion') },
  { path: REGISTER_PATH, element: pendingScreen('Inscription') },
  {
    element: <RequireAuth />,
    children: [{ index: true, element: pendingScreen('Accueil') }],
  },
  { path: '*', element: <NotFoundPage /> },
];

/**
 * Creates the browser router of the application.
 * @returns A data router to give to `RouterProvider`.
 */
export function createAppRouter() {
  return createBrowserRouter(appRoutes);
}
