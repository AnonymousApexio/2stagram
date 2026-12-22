import { useState } from 'react';
import { MessageLink } from '../components/MessageLink';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { MemberAvatar } from '../components/ProfileElements';
import { NotificationLink } from '../components/NotificationLink';
import { Button } from '../components/ui/Button';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useLogout } from '../hooks/useAuthActions';
import { TagList } from './Tags';
import { FeedPage } from './FeedPage';
import styles from './HomePage.module.css';

/** Shared navigation for all signed-in pages. */
export function MemberLayout() {
  const [short, setShort] = useState(false);
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  return (
    <>
      <header className={styles.bar}>
        <div className={styles.header}>
          <Link className={styles.brand} to="/">
            2stagram
          </Link>
          <form
            role="search"
            className={styles.search}
            onSubmit={(event) => {
              event.preventDefault();
              const value = String(new FormData(event.currentTarget).get('q'))
                .trim()
                .normalize('NFC');
              const tag = value.startsWith('#');
              const q = value.replace(/^#+/, '').trim();
              if ([...q].length < 2) {
                setShort(true);
                return;
              }
              setShort(false);
              void navigate(
                (tag ? '/tendances?' : '/recherche?') +
                  new URLSearchParams({ q }),
              );
            }}
          >
            <input
              name="q"
              type="search"
              maxLength={101}
              aria-label="Rechercher un pseudo ou #hashtag"
              aria-invalid={short}
              aria-describedby={short ? 'search-error' : undefined}
              onChange={() => setShort(false)}
              placeholder="Pseudo ou #hashtag"
            />
            <button aria-label="Lancer la recherche" type="submit">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="M15 15L21 21" />
              </svg>
            </button>
            {short && (
              <span id="search-error" role="alert">
                Saisissez au moins 2 caractères après le # éventuel.
              </span>
            )}
          </form>
          <nav aria-label="Navigation principale" className={styles.nav}>
            <NavLink to="/" end>
              Accueil
            </NavLink>
            <NavLink to="/tendances">Tendances</NavLink>
            <NavLink to="/publier">Publier</NavLink>
            <NavLink to="/membres">Membres</NavLink>
            {user && <MessageLink viewer={user.id} />}
            <NotificationLink />
            {(user?.role === 'admin' || user?.role === 'moderator') && (
              <NavLink to="/moderation">Modération</NavLink>
            )}
            {user && (
              <NavLink to={'/profil/' + encodeURIComponent(user.username)}>
                Mon profil
              </NavLink>
            )}
          </nav>
          <Button
            variant="secondary"
            loading={logout.isPending}
            loadingLabel="Déconnexion…"
            onClick={() =>
              logout.mutate(undefined, {
                onSuccess: () => void navigate('/connexion', { replace: true }),
              })
            }
          >
            Se déconnecter
          </Button>
        </div>
        {logout.isError && (
          <p className={styles.error} role="alert">
            La déconnexion a échoué. Réessayez.
          </p>
        )}
      </header>
      <main className={styles.content}>
        <Outlet />
      </main>
    </>
  );
}

/** Member summary, quick links and the paginated home feed. */
export function HomePage() {
  const { data: user } = useCurrentUser();
  return (
    <div className={styles.columns}>
      <div className={styles.sidebar}>
        <aside className={styles.panel} aria-label="Mon compte">
          <div className={styles.identity}>
            {user && (
              <MemberAvatar
                username={user.username}
                avatarUrl={user.avatarUrl ?? null}
              />
            )}
            <strong>Bonjour {user?.username}.</strong>
          </div>
          <Link className={styles.newPost} to="/publier">
            Nouvelle publication
          </Link>
          <Link className={styles.settings} to="/parametres">
            Visibilité des publications
          </Link>
        </aside>
        <nav className={styles.shortcuts} aria-label="Raccourcis">
          <Link to="/mes-repartages">Mes repartages</Link>
          <Link to="/enregistrements">Enregistrements</Link>
          <Link to="/amis">Amis</Link>
          <Link to="/parametres">Paramètres</Link>
        </nav>
      </div>
      <div className={styles.feed}>
        <FeedPage />
      </div>
      <TagList />
    </div>
  );
}
