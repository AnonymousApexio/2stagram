import { useInfiniteQuery } from '@tanstack/react-query';
import { useSearchParams, Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '../components/ui/Button';
import { FriendActions } from '../components/FriendActions';
import friends from '../components/Friends.module.css';
import { TextField } from '../components/ui/TextField';
import { EmptyState, LoadingState, ErrorState } from '../components/ui/States';
import { MemberAvatar, PageControl } from '../components/ProfileElements';
import styles from '../components/Profile.module.css';
import { memberSearchSchema, searchMembers } from '../services/profile-service';

/** Displays paged member matches for a validated prefix. */
export function Results({ q }: { q: string }) {
  const query = useInfiniteQuery({
    queryKey: ['members', q],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => searchMembers(q, pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    gcTime: 0,
  });
  if (query.isPending) return <LoadingState label="Recherche en cours…" />;
  if (query.isError && !query.isFetchNextPageError)
    return (
      <ErrorState
        message="Recherche indisponible."
        onRetry={() => void query.refetch()}
      />
    );
  const members = new Map(
    query.data.pages.flatMap((page) =>
      page.items.map((member) => [member.id, member] as const),
    ),
  );
  return (
    <>
      {members.size === 0 ? (
        <EmptyState message="Aucun membre trouvé." />
      ) : (
        <ul aria-label="Membres trouvés" className={friends.searchList}>
          {Array.from(members.values(), (member) => (
            <li key={member.id} className={friends.searchRow}>
              <Link to={'/profil/' + encodeURIComponent(member.username)}>
                <MemberAvatar {...member} />
                {member.username}
              </Link>
              <FriendActions
                id={member.id}
                username={member.username}
                kind="search"
              />
            </li>
          ))}
        </ul>
      )}
      <PageControl query={query} />
    </>
  );
}

function Search({ initial }: { initial: string }) {
  const [, setParams] = useSearchParams();
  const form = useForm({
    resolver: zodResolver(memberSearchSchema),
    defaultValues: { q: initial },
  });
  const parsed = memberSearchSchema.safeParse({ q: initial });
  const error =
    form.formState.errors.q?.message ??
    (!parsed.success && initial ? parsed.error.issues[0]?.message : undefined);
  return (
    <>
      <form
        role="search"
        className={styles.search}
        onSubmit={(event) =>
          void form.handleSubmit((values) => setParams(values))(event)
        }
        noValidate
      >
        <TextField
          type="search"
          label="Début du pseudo"
          {...form.register('q')}
          error={error}
          autoComplete="off"
        />
        <Button type="submit">Rechercher</Button>
      </form>
      {parsed.success ? (
        <Results q={parsed.data.q} />
      ) : (
        !initial && (
          <EmptyState message="Saisissez les premières lettres d’un pseudo." />
        )
      )}
    </>
  );
}

/** Keeps submitted searches in the URL for keyboard and history navigation. */
export function MemberSearchPage() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  return (
    <section className={styles.narrow}>
      <h1>Rechercher un membre</h1>
      <Search key={q} initial={q} />
    </section>
  );
}
