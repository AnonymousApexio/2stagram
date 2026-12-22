import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { MemberAvatar, PageControl } from '../components/ProfileElements';
import { FriendActions } from '../components/FriendActions';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { listRelations, type RelationList } from '../services/friend-service';
import styles from '../components/Friends.module.css';

const lists = {
  incoming: ['Demandes reçues', 'Aucune demande reçue.'],
  outgoing: ['Demandes envoyées', 'Aucune demande envoyée.'],
  friends: ['Mes amis', 'Vous n’avez pas encore d’amis.'],
  blocked: ['Comptes bloqués', 'Vous n’avez bloqué personne.'],
} as const;

function RelationPanel({
  kind,
  text,
}: {
  kind: RelationList;
  text: readonly [string, string];
}) {
  const [title, empty] = text;
  const query = useInfiniteQuery({
    queryKey: ['relations', kind],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listRelations(kind, pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
  });
  const people = new Map(
    query.data?.pages.flatMap((page) =>
      page.items.map((person) => [person.id, person] as const),
    ),
  );
  return (
    <section className={styles.panel} aria-labelledby={kind}>
      <h2 id={kind}>{title}</h2>
      {kind === 'blocked' && (
        <p>Débloquer un compte ne rétablit pas l’amitié.</p>
      )}
      {query.isPending ? (
        <LoadingState rows={1} />
      ) : query.isError && !query.isFetchNextPageError ? (
        <ErrorState
          message="Chargement impossible."
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          {people.size === 0 ? (
            <EmptyState message={empty} />
          ) : (
            <ul>
              {Array.from(people.values(), (person) => (
                <li key={person.id} className={styles.row}>
                  {kind === 'blocked' ? (
                    <strong>{person.username}</strong>
                  ) : (
                    <Link to={'/profil/' + encodeURIComponent(person.username)}>
                      <MemberAvatar {...person} />
                      {person.username}
                    </Link>
                  )}
                  <FriendActions
                    id={person.id}
                    username={person.username}
                    kind={kind}
                  />
                </li>
              ))}
            </ul>
          )}
          <PageControl query={query} />
        </>
      )}
    </section>
  );
}

/** Displays independently paginated relationships and account blocks. */
export function FriendsPage() {
  return (
    <section className={styles.page}>
      <header className={styles.row}>
        <h1>Amis</h1>
        <Link to="/membres">Rechercher un membre</Link>
      </header>
      <div className={styles.columns}>
        <div className={styles.stack}>
          <RelationPanel kind="incoming" text={lists.incoming} />
          <RelationPanel kind="outgoing" text={lists.outgoing} />
        </div>
        <div className={styles.stack}>
          <RelationPanel kind="friends" text={lists.friends} />
          <RelationPanel kind="blocked" text={lists.blocked} />
        </div>
      </div>
    </section>
  );
}
