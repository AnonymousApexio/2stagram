import { useEffect, useRef } from 'react';
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { PostCard } from '../components/PostCard';
import styles from '../components/Posts.module.css';

import { listPosts } from '../services/post-service';

const feedOptions = infiniteQueryOptions({
  queryKey: ['posts', 'feed'],
  initialPageParam: null as string | null,
  queryFn: ({ pageParam }) => listPosts(pageParam),
  getNextPageParam: (page) => page.nextCursor,
  retry: false,
});

/** Shows the current member's feed, preserving loaded pages on retry. */
export function FeedPage() {
  const client = useQueryClient();
  const feed = useInfiniteQuery(feedOptions);
  const end = useRef<HTMLDivElement>(null);
  const { fetchNextPage } = feed;
  const cursor = feed.data?.pages.at(-1)?.nextCursor;
  const canLoad = feed.hasNextPage && !feed.isFetching && !feed.isError;
  useEffect(() => {
    if (!canLoad || !end.current || typeof IntersectionObserver === 'undefined')
      return;
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!active || !entries.some((entry) => entry.isIntersecting)) return;
      active = false;
      void fetchNextPage({ cancelRefetch: false });
    });
    observer.observe(end.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [canLoad, cursor, fetchNextPage]);
  const posts = new Map(
    (feed.data?.pages ?? []).flatMap((page) =>
      page.items.map((post) => [post.id, post] as const),
    ),
  );
  // Replace the cursor chain only on success. Query errors stay visible below.
  const refresh = () =>
    void client
      .infiniteQuery({ ...feedOptions, pages: 1 })
      .catch(() => undefined);
  const more = () => void feed.fetchNextPage({ cancelRefetch: false });
  return (
    <section className={styles.stack}>
      <header className={styles.row}>
        <h1>Accueil</h1>
        <Button
          variant="secondary"
          disabled={feed.isFetching}
          onClick={refresh}
        >
          Actualiser
        </Button>
      </header>
      {feed.isPending && <LoadingState />}
      {feed.isError && !feed.isFetchNextPageError && (
        <ErrorState message="Impossible de charger le fil." onRetry={refresh} />
      )}
      {feed.isSuccess && posts.size === 0 && (
        <EmptyState message="Aucune publication pour le moment." />
      )}
      {Array.from(posts.values(), (post) => (
        <PostCard key={post.id} post={post} />
      ))}
      {feed.isFetchNextPageError ? (
        <ErrorState message="Impossible de charger la suite." onRetry={more} />
      ) : (
        feed.hasNextPage && (
          <div ref={end}>
            <Button
              variant="secondary"
              disabled={feed.isFetching}
              loading={feed.isFetchingNextPage}
              loadingLabel="Chargement…"
              onClick={more}
            >
              Voir plus
            </Button>
          </div>
        )
      )}
    </section>
  );
}
