import { PasswordRecovery } from './pages/PasswordRecovery';
import { CollectionPage } from './pages/CollectionPage';
import { ReportsPage } from './pages/ReportsPage';
import { MessagesPage } from './pages/MessagesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import {
  createBrowserRouter,
  Link,
  Outlet,
  type RouteObject,
} from 'react-router';
import { useCurrentUser } from './hooks/useCurrentUser';
import { PageLayout } from './components/ui/PageLayout';
import styles from './components/Posts.module.css';
import { ProfilePage } from './pages/ProfilePage';
import { MemberSearchPage } from './pages/MemberSearchPage';
import { FriendsPage } from './pages/FriendsPage';
import { EditProfilePage } from './pages/EditProfilePage';
import { LOGIN_PATH, RequireAuth } from './components/RequireAuth';
import { HomePage, MemberLayout } from './pages/HomePage';
import { TagsPage, SearchPage } from './pages/Tags';
import { SettingsPage } from './pages/SettingsPage';
import { PostPage } from './pages/PostPage';
import { PostEditorPage } from './pages/PostEditorPage';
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
  {
    path: '/profil/:username',
    element: <ProfileShell />,
    children: [{ index: true, element: <ProfilePage /> }],
  },
  { path: '/mot-de-passe-oublie', element: <PasswordRecovery key="request" /> },
  {
    path: '/reinitialisation',
    element: <PasswordRecovery key="reset" reset />,
  },
  { path: LOGIN_PATH, element: <LoginPage /> },
  { path: REGISTER_PATH, element: <RegisterPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <MemberLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'recherche', element: <SearchPage /> },
          { path: 'membres', element: <MemberSearchPage /> },
          { path: 'moderation', element: <ReportsPage /> },
          {
            path: 'enregistrements',
            element: <CollectionPage kind="saved-posts" />,
          },
          {
            path: 'mes-repartages',
            element: <CollectionPage kind="reposts" />,
          },
          { path: 'messages', element: <MessagesPage /> },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'amis', element: <FriendsPage /> },
          { path: 'parametres/profil', element: <EditProfilePage /> },
          { path: 'publier', element: <PostEditorPage /> },
          { path: 'publications/:postId', element: <PostPage /> },
          {
            path: 'publications/:postId/modifier',
            element: <PostEditorPage />,
          },
          { path: 'parametres', element: <SettingsPage /> },
          { path: 'tendances/:tag?', element: <TagsPage /> },
        ],
      },
    ],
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

function ProfileShell() {
  const viewer = useCurrentUser();
  if (viewer.isSuccess) return <MemberLayout />;
  return (
    <PageLayout>
      <nav aria-label="Navigation publique" className={styles.row}>
        <Link to="/">Accueil</Link>
        <Link to="/connexion">Se connecter</Link>
      </nav>
      <Outlet />
    </PageLayout>
  );
}
