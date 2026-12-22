import { Link } from 'react-router';
import type { ReactNode } from 'react';
import styles from './AuthorLink.module.css';

/** Groups a visible avatar and name into one keyboard target. */
export function AuthorLink({
  username,
  children,
}: {
  username: string;
  children: ReactNode;
}) {
  return (
    <Link
      className={styles.author}
      aria-label={'Profil de ' + username}
      to={'/profil/' + encodeURIComponent(username)}
    >
      {children}
    </Link>
  );
}
