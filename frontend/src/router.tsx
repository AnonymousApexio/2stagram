import { createBrowserRouter, type RouteObject } from 'react-router';
import { LOGIN_PATH, RequireAuth } from './components/RequireAuth';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterPage } from './pages/RegisterPage';

/** Path of the sign-up page. */
export const REGISTER_PATH = '/inscription';

/**
 * Application routes: public pages (login, sign-up), pages behind
 * {@link RequireAuth}, and the 404 page for every other address.
 */
export const appRoutes: RouteObject[] = [
  { path: LOGIN_PATH, element: <LoginPage /> },
  { path: REGISTER_PATH, element: <RegisterPage /> },
  {
    element: <RequireAuth />,
    children: [{ index: true, element: <HomePage /> }],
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
