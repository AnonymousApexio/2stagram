import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  renameConversationSchema,
  type CreateConversation,
} from '@2stagram/shared';
import { memberSearchSchema, searchMembers } from '../services/profile-service';
import { Button } from './ui/Button';
import { TextField } from './ui/TextField';
import { ErrorState, LoadingState } from './ui/States';
import { PageControl } from './ProfileElements';
import styles from '../pages/MessagesPage.module.css';

type Contact = Awaited<ReturnType<typeof searchMembers>>['items'][number];
interface SearchProps {
  viewer: number;
  exclude: number[];
  label: string;
  pending: boolean;
  choose: (person: Contact) => void;
}

/** Searches by prefix without exposing queries in the browser history. */
export function ConversationSearch({
  viewer,
  exclude,
  label,
  pending,
  choose,
}: SearchProps) {
  const [prefix, setPrefix] = useState('');
  const form = useForm({
    resolver: zodResolver(memberSearchSchema),
    defaultValues: { q: '' },
  });
  const query = useInfiniteQuery({
    queryKey: ['private-messages', viewer, 'search', prefix],
    enabled: !!prefix,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => searchMembers(prefix, pageParam),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    gcTime: 0,
  });
  const matches = query.data?.pages
    .flatMap((page) => page.items)
    .filter((person) => person.id !== viewer && !exclude.includes(person.id));
  return (
    <>
      <form
        role="search"
        className={styles.stack}
        onSubmit={(event) =>
          void form.handleSubmit(({ q }) => setPrefix(q))(event)
        }
      >
        <TextField
          type="search"
          label="Début du pseudo"
          autoComplete="off"
          {...form.register('q', { onChange: () => setPrefix('') })}
          error={form.formState.errors.q?.message}
        />
        <Button type="submit" disabled={pending}>
          Rechercher
        </Button>
      </form>
      {prefix &&
        (query.isPending ? (
          <LoadingState label="Recherche en cours…" />
        ) : query.isError && !query.isFetchNextPageError ? (
          <ErrorState
            message="Recherche indisponible."
            onRetry={() => void query.refetch()}
          />
        ) : (
          <>
            {!matches?.length && (
              <p role="status">Aucun autre membre trouvé.</p>
            )}
            {matches?.map((person) => (
              <Button
                variant="secondary"
                key={person.id}
                disabled={pending}
                onClick={(event) => {
                  if (event.detail <= 1) choose(person);
                }}
              >
                {label} {person.username}
              </Button>
            ))}
            <PageControl query={query} />
          </>
        ))}
    </>
  );
}

/** Shares the server's Unicode-aware name validation across both forms. */
export function GroupName({
  initial,
  submit,
  pending,
}: {
  initial?: string;
  submit: (name: string) => void;
  pending: boolean;
}) {
  const form = useForm({
    resolver: zodResolver(renameConversationSchema),
    defaultValues: { name: initial ?? '' },
  });
  return (
    <form
      className={styles.stack}
      onSubmit={(event) =>
        void form.handleSubmit(({ name }) => submit(name))(event)
      }
    >
      <TextField
        label="Nom du groupe"
        {...form.register('name')}
        readOnly={pending}
        error={
          form.formState.errors.name
            ? 'Saisissez un nom de 1 à 100 caractères.'
            : undefined
        }
      />
      <Button type="submit" disabled={pending}>
        {initial === undefined ? 'Créer le groupe' : 'Enregistrer'}
      </Button>
    </form>
  );
}

/** Keeps the chosen invitees across successive searches. */
export function NewConversation({
  viewer,
  group,
  pending,
  create,
  cancel,
}: {
  viewer: number;
  group: boolean;
  pending: boolean;
  create: (input: CreateConversation) => void;
  cancel: () => void;
}) {
  const [people, setPeople] = useState<Contact[]>([]);
  const [missing, setMissing] = useState(false);
  const memberIds = people.map((person) => person.id);
  return (
    <>
      <h2>{group ? 'Nouveau groupe' : 'Nouvelle conversation'}</h2>
      <ConversationSearch
        viewer={viewer}
        exclude={memberIds}
        label={group ? 'Sélectionner' : 'Écrire à'}
        pending={pending}
        choose={(person) => {
          if (group) {
            setPeople([...people, person]);
            setMissing(false);
          } else create({ recipientId: person.id });
        }}
      />
      {group && (
        <>
          {people.map((person) => (
            <Button
              key={person.id}
              variant="secondary"
              disabled={pending}
              onClick={() =>
                setPeople(people.filter((item) => item.id !== person.id))
              }
            >
              Désélectionner {person.username}
            </Button>
          ))}
          {missing && <p role="alert">Sélectionnez au moins un membre.</p>}
          <GroupName
            pending={pending}
            submit={(name) =>
              memberIds.length ? create({ name, memberIds }) : setMissing(true)
            }
          />
        </>
      )}
      <Button variant="secondary" disabled={pending} onClick={cancel}>
        Annuler
      </Button>
    </>
  );
}
