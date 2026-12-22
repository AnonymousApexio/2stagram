import { ApiError } from '../services/api-client';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { listCollection, type Collection } from '../services/collections';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { PostCard } from '../components/PostCard';
import { SavePost } from '../components/SavePost';
import { PageControl } from '../components/ProfileElements';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/States';
import styles from '../components/Posts.module.css';

import type { ReactNode } from 'react';
import type { FeedPost } from '@2stagram/shared';
/** Loads a viewer-scoped page using the requested presentation. */
export function Items({
  kind,
  viewer,
  renderRows,
}: {
  kind: Collection;
  viewer: number;
  renderRows?: (posts: FeedPost[]) => ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = ['posts', 'collection', viewer, kind];
  const query = useInfiniteQuery({
    queryKey,
    gcTime: 0,
    retry: false,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const page = await listCollection(kind, viewer, pageParam);
      signal.throwIfAborted();
      return page;
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  if (query.isPending) return <LoadingState />;
  const denied =
    query.error instanceof ApiError &&
    [401, 403, 404].includes(query.error.status);
  if (query.isError && (denied || !query.isFetchNextPageError))
    return (
      <ErrorState
        message="Impossible de charger cette liste."
        onRetry={() => void client.resetQueries({ queryKey })}
      />
    );
  const rows = new Map(
    query.data.pages.flatMap((page) =>
      page.items.map((post) => [post.id, post] as const),
    ),
  );
  return (
    <>
      {!rows.size && (
        <EmptyState
          message={
            kind === 'reposts'
              ? 'Aucun repartage.'
              : 'Aucune publication enregistrée.'
          }
        />
      )}
      {renderRows
        ? renderRows(Array.from(rows.values()))
        : Array.from(rows.values(), (post) => (
            <PostCard key={post.id} post={post}>
              <SavePost post={post} />
            </PostCard>
          ))}
      <PageControl query={query} />
    </>
  );
}

/** Displays a private paginated list scoped to the current session. */
export function CollectionPage({ kind }: { kind: Collection }) {
  const user = useCurrentUser();
  return (
    <section className={styles.center}>
      <h1>{kind === 'reposts' ? 'Mes repartages' : 'Enregistrements'}</h1>
      {user.isSuccess && <Items viewer={user.data.id} kind={kind} />}
    </section>
  );
}
