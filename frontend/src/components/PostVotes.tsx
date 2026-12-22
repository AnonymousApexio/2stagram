import { useEffect, useRef, useState } from 'react';
import { usePostReaction } from '../hooks/usePostReaction';
import styles from './PostVotes.module.css';

function VoteIcon({ like }: { like: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {like ? (
        <path d="M12 21 3.8 13C-2 7.3 5.2-1 12 5.7 18.8-1 26 7.3 20.2 13Z" />
      ) : (
        <path d="M17 3H5a2 2 0 0 0-2 1.6l-1 8A2 2 0 0 0 4 15h6l-1 4c-.5 3 2 4 3 2l5-8Zm0 0h5v11h-5" />
      )}
    </svg>
  );
}

/** Accessible post votes. Older browsers can load a card's counts manually. */
export function PostVotes({
  postId,
  detail = false,
}: {
  postId: number;
  detail?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(detail);
  useEffect(() => {
    if (detail || !ref.current || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries.some((entry) => entry.isIntersecting));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [detail]);
  const { query, choose, busy, error } = usePostReaction(postId, visible);
  const counts = query.data;
  return (
    <div
      ref={ref}
      className={styles.votes}
      role="group"
      aria-label="Votes de la publication"
      aria-busy={busy || query.isFetching}
    >
      {query.isError ? (
        <>
          <span role="alert">Votes indisponibles.</span>
          <button type="button" onClick={() => void query.refetch()}>
            Réessayer les votes
          </button>
        </>
      ) : counts ? (
        (['like', 'dislike'] as const).map((vote) => {
          const like = vote === 'like';
          const count = like ? counts.likeCount : counts.dislikeCount;
          const label = like
            ? 'J’aime cette publication'
            : 'Je n’aime pas cette publication';
          return (
            <button
              key={vote}
              type="button"
              disabled={busy || query.isFetching}
              aria-label={label + ' (' + count + ')'}
              aria-pressed={counts.myReaction === vote}
              title={label}
              onClick={(event) => {
                if (event.detail <= 1) choose(vote);
              }}
            >
              <VoteIcon like={like} />
              {count}
            </button>
          );
        })
      ) : visible ? (
        <span>Chargement des votes…</span>
      ) : (
        <button type="button" onClick={() => setVisible(true)}>
          Afficher les votes
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
