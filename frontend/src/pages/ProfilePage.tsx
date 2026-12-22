import { Items } from './CollectionPage';
import { MyReshares } from './MyReshares';
import { FriendActions } from '../components/FriendActions';
import { ReportForm } from '../components/ReportForm';
import { useInfiniteQuery } from '@tanstack/react-query';
import { usernameSchema, type FeedPost } from '@2stagram/shared';
import { Link, useParams, useSearchParams } from 'react-router';
import { MemberAvatar, PageControl } from '../components/ProfileElements';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import styles from '../components/Profile.module.css';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { getProfile } from '../services/profile-service';
import { ApiError } from '../services/api-client';

function GalleryItem({
  post,
  connected,
}: {
  post: FeedPost;
  connected: boolean;
}) {
  if (post.media === null)
    return (
      <li>
        <Link to={'/publications/' + post.id}>
          {post.root
            ? 'Repartage de ' + post.root.author.username
            : 'Publication indisponible'}
        </Link>
      </li>
    );
  const label = post.caption || 'Publication de ' + post.author.username;
  // Public profiles expose captions, but #86 requires a session for media.
  if (!connected)
    return (
      <li className={styles.card}>
        <time dateTime={post.publishedAt}>
          {new Date(post.publishedAt).toLocaleDateString('fr-FR')}
        </time>
        {post.caption && <p className={styles.bio}>{post.caption}</p>}
        <Link to={'/publications/' + post.id}>
          Se connecter pour voir{' '}
          {post.media.mimeType === 'video/mp4' ? 'la vidéo' : 'la photo'}
        </Link>
      </li>
    );
  const media =
    post.media.mimeType === 'video/mp4' ? (
      <video src={post.media.url} aria-label={label} preload="metadata" />
    ) : (
      <img src={post.media.url} loading="lazy" alt={label} />
    );
  return (
    <li>
      <Link
        to={'/publications/' + post.id}
        aria-label={'Voir la publication · ' + label}
      >
        {media}
        {post.media.mimeType === 'video/mp4' && (
          <span className={styles.video}>Vidéo</span>
        )}
      </Link>
    </li>
  );
}

/** Public profile scoped to the viewer so private posts cannot cross sessions. */
export function ProfilePage() {
  const { username = '' } = useParams();
  const valid = usernameSchema.safeParse(username).success;
  const [params] = useSearchParams();
  const viewer = useCurrentUser();
  const guest = viewer.error instanceof ApiError && viewer.error.status === 401;
  const viewerId = viewer.isSuccess ? viewer.data.id : null;
  const profile = useInfiniteQuery({
    queryKey: ['profile', username.toLowerCase(), viewerId],
    enabled: valid && (guest || viewer.isSuccess),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => getProfile(username, pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    gcTime: 0,
  });
  const member = profile.data?.pages[0];
  if (
    !valid ||
    (profile.error instanceof ApiError &&
      [403, 404].includes(profile.error.status))
  )
    return <ErrorState message="Profil introuvable." />;
  if (viewer.isError && !guest)
    return (
      <ErrorState
        message="Impossible de vérifier la session."
        onRetry={() => void viewer.refetch()}
      />
    );
  if (profile.isError && !profile.isFetchNextPageError)
    return (
      <ErrorState
        message="Impossible de charger le profil."
        onRetry={() => void profile.refetch()}
      />
    );
  if (!member) return <LoadingState label="Chargement du profil…" />;
  const mine = viewerId === member.id;
  const tab = mine ? params.get('onglet') : null;
  const kind =
    tab === 'enregistre'
      ? 'saved-posts'
      : tab === 'republications'
        ? 'reposts'
        : null;
  const posts = new Map(
    profile.data?.pages.flatMap((page) =>
      page.posts.map((post) => [post.id, post] as const),
    ),
  );
  return (
    <section className={styles.page}>
      <header className={styles.identity}>
        <MemberAvatar {...member} />
        <div className={styles.stack}>
          <h1>{member.username}</h1>
          {member.bio && <p className={styles.bio}>{member.bio}</p>}
          <p>
            <strong>{member.friendsCount}</strong>{' '}
            {member.friendsCount === 1 ? 'ami' : 'amis'}
          </p>
        </div>
        {viewerId !== null && viewerId !== member.id && (
          <>
            <FriendActions
              key={'friend-' + viewerId + '-' + member.id}
              id={member.id}
              username={member.username}
              kind="search"
            />
            <ReportForm
              key={viewerId + '-' + member.id}
              targetType="user"
              targetId={member.id}
            />
          </>
        )}
        {viewerId === member.id && (
          <Link to="/parametres/profil">Modifier mon profil</Link>
        )}
      </header>
      {mine ? (
        <nav className={styles.tabs} aria-label="Contenu du profil">
          <Link to="." aria-current={!kind ? 'page' : undefined}>
            Publications
          </Link>
          <Link
            to="?onglet=enregistre"
            aria-current={kind === 'saved-posts' ? 'page' : undefined}
          >
            Enregistré
          </Link>
          <Link
            to="?onglet=republications"
            aria-current={kind === 'reposts' ? 'page' : undefined}
          >
            Mes republications
          </Link>
        </nav>
      ) : (
        <h2>Publications</h2>
      )}
      {kind ? (
        <Items
          key={kind}
          kind={kind}
          viewer={member.id}
          renderRows={(rows) =>
            kind === 'saved-posts' ? (
              <ul className={styles.gallery}>
                {rows.map((post) => (
                  <GalleryItem key={post.id} post={post} connected />
                ))}
              </ul>
            ) : (
              <MyReshares posts={rows} />
            )
          }
        />
      ) : (
        <>
          {posts.size === 0 ? (
            <EmptyState message="Aucune publication visible." />
          ) : (
            <ul className={guest ? styles.members : styles.gallery}>
              {Array.from(posts.values(), (post) => (
                <GalleryItem
                  key={post.id}
                  post={post}
                  connected={viewerId !== null}
                />
              ))}
            </ul>
          )}
          <PageControl query={profile} />
        </>
      )}
    </section>
  );
}
