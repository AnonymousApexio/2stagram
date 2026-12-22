import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { hashtagNameSchema, type Post } from '@2stagram/shared';
import { Link, useParams, useSearchParams } from 'react-router';
import { Results } from './MemberSearchPage';
import { memberSearchSchema } from '../services/profile-service';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import {
  listTagPosts,
  searchTags,
  trendingTags,
} from '../services/hashtag-service';
import styles from './Tags.module.css';

/** Creates an application link from an unprefixed tag. */
export function tagPath(name: string) {
  return '/tendances/' + encodeURIComponent(name);
}

/** Shows ranked public tags or search results, with no synthetic counts. */
export function TagList({ query = '' }: { query?: string }) {
  const result = useQuery({
    queryKey: ['hashtags', query],
    queryFn: () => (query ? searchTags(query) : trendingTags()),
    staleTime: 30000,
    retry: false,
  });
  return (
    <aside className={styles.card}>
      <h2>
        {query ? 'Résultats pour « ' + query + ' »' : 'Tendances de la semaine'}
      </h2>
      {result.isPending ? (
        <LoadingState />
      ) : result.isError ? (
        <ErrorState
          message="Hashtags indisponibles."
          onRetry={() => void result.refetch()}
        />
      ) : !result.data.items.length ? (
        <p>
          {query ? 'Aucun hashtag trouvé.' : 'Aucune tendance cette semaine.'}
        </p>
      ) : (
        <ol className={styles.ranking}>
          {result.data.items.map((tag) => (
            <li key={tag.name}>
              <Link to={tagPath(tag.name)}>
                <strong>#{tag.name}</strong>
                {'postCount' in tag && typeof tag.postCount === 'number' && (
                  <small>
                    {tag.postCount}{' '}
                    {tag.postCount > 1 ? 'publications' : 'publication'}
                  </small>
                )}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

function Gallery({ name }: { name: string }) {
  const feed = useInfiniteQuery({
    queryKey: ['posts', 'hashtag', name],
    initialPageParam: null as string | null,
    gcTime: 0,
    queryFn: ({ pageParam }) => listTagPosts(name, pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
  });
  // A previous visit may predate a deletion or a change in visibility.
  const current =
    feed.isFetchedAfterMount && (!feed.isError || feed.isFetchNextPageError);
  const posts = current
    ? feed.data?.pages
        .flatMap((page) => page.items)
        .filter((post): post is Post => post.media !== null)
    : undefined;
  return (
    <section className={styles.card}>
      <h1>#{name}</h1>
      {!current && !feed.isError && <LoadingState />}
      {posts?.length === 0 && (
        <p>Aucune publication visible pour ce hashtag.</p>
      )}
      <div className={styles.gallery}>
        {posts?.map((post) => (
          <Link
            key={post.id}
            to={'/publications/' + post.id}
            aria-label={'Voir la publication de ' + post.author.username}
          >
            {post.media.mimeType === 'video/mp4' ? (
              <video preload="metadata" muted src={post.media.url} />
            ) : (
              <img src={post.media.url} alt="" loading="lazy" />
            )}
          </Link>
        ))}
      </div>
      {feed.isError ? (
        <ErrorState
          message="Impossible de charger les publications."
          onRetry={() =>
            void (feed.isFetchNextPageError
              ? feed.fetchNextPage()
              : feed.refetch())
          }
        />
      ) : (
        feed.hasNextPage && (
          <Button
            disabled={feed.isFetching}
            onClick={() => void feed.fetchNextPage()}
          >
            Voir plus
          </Button>
        )
      )}
    </section>
  );
}

/** Lets a member browse trends, search by prefix and open a tag's media gallery. */
export function TagsPage() {
  const { tag } = useParams();
  const [params] = useSearchParams();
  const query =
    params.get('q')?.trim().normalize('NFC').replace(/^#+/, '').trim() ?? '';
  const parsed = hashtagNameSchema.safeParse(tag);
  return (
    <div className={styles.columns}>
      {query && [...query].length < 2 ? (
        <ErrorState message="Saisissez au moins 2 caractères." />
      ) : (
        <TagList query={query} />
      )}
      {tag &&
        (parsed.success ? (
          <Gallery name={parsed.data} />
        ) : (
          <ErrorState message="Hashtag invalide." />
        ))}
    </div>
  );
}

/** Shows independent member and hashtag results after an explicit search. */
export function SearchPage() {
  const [params] = useSearchParams();
  const value = params.get('q')?.trim().normalize('NFC') ?? '';
  const q = value.replace(/^#+/, '').trim();
  if ([...q].length < 2 || [...q].length > 100)
    return <ErrorState message="Saisissez entre 2 et 100 caractères." />;
  return (
    <div className={styles.columns}>
      {!value.startsWith('#') && (
        <section className={styles.card}>
          <h1>Membres</h1>
          {memberSearchSchema.safeParse({ q }).success ? (
            <Results q={q} />
          ) : (
            <p>Aucun membre trouvé.</p>
          )}
        </section>
      )}
      <TagList query={q} />
    </div>
  );
}
