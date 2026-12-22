import { useState } from 'react';
import { Button } from './ui/Button';
import { ErrorState } from './ui/States';
import styles from './Profile.module.css';

/** Displays the current avatar or initials when it is missing or unavailable. */
export function MemberAvatar({
  username,
  avatarUrl,
}: {
  username: string;
  avatarUrl: string | null;
}) {
  const [failed, setFailed] = useState<string>();
  return avatarUrl === '/api/v1/users/' + username + '/avatar' &&
    failed !== avatarUrl ? (
    <img
      className={styles.avatar}
      alt=""
      src={avatarUrl}
      referrerPolicy="no-referrer"
      onError={() => setFailed(avatarUrl)}
    />
  ) : (
    <span className={styles.avatar} aria-hidden="true">
      {username.slice(0, 2).toUpperCase()}
    </span>
  );
}

interface PageControlProps {
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
}

/** Keeps previously loaded results visible on a failed continuation. */
export function PageControl({ query }: { query: PageControlProps }) {
  const more = () => void query.fetchNextPage({ cancelRefetch: false });
  if (query.isFetchNextPageError)
    return (
      <ErrorState message="Impossible de charger la suite." onRetry={more} />
    );
  return (
    query.hasNextPage && (
      <Button variant="secondary" disabled={query.isFetching} onClick={more}>
        Voir plus
      </Button>
    )
  );
}
