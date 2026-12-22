import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  sanctionsSchema,
  decisionSchema,
  type Decision,
} from '@2stagram/shared';
import { Button } from './ui/Button';
import { ErrorState, LoadingState } from './ui/States';
import { apiRequest, ApiError } from '../services/api-client';
import styles from './Reports.module.css';

function explain(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Ce compte est déjà suspendu.';
    if (error.status === 403) return 'Action non autorisée.';
    if (error.status === 404) return 'Ce dossier a déjà été traité.';
  }
  return 'La décision n’a pas pu être confirmée. Actualisez la page.';
}
const prompts = {
  dismiss: 'Classer sans suite ?',
  warning: 'Envoyer un avertissement ?',
  ban: 'Bannir ce membre et fermer ses sessions ?',
};

/** Requires explicit confirmation and a reason before applying a sanction. */
export function DecisionForm({
  id,
  username,
  done,
}: {
  id: number;
  username?: string;
  done: () => void;
}) {
  const [action, setAction] = useState<Decision['action']>();
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const busy = useRef(false);
  const mutation = useMutation({
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    mutationFn: (body: Decision) =>
      apiRequest('/moderation/reports/' + id + '/decision', {
        method: 'POST',
        body,
      }),
    onSuccess: done,
    onSettled: () => {
      busy.current = false;
    },
  });
  if (!action)
    return (
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => setAction('dismiss')}>
          Classer sans suite
        </Button>
        {username && (
          <>
            <Button variant="secondary" onClick={() => setAction('warning')}>
              Avertir
            </Button>
            <Button variant="danger" onClick={() => setAction('ban')}>
              Bannir
            </Button>
          </>
        )}
      </div>
    );
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy.current) return;
        const parsed = decisionSchema.safeParse(
          action === 'dismiss' ? { action } : { action, reason },
        );
        if (!parsed.success) {
          setInvalid(true);
          return;
        }
        busy.current = true;
        setInvalid(false);
        mutation.mutate(parsed.data);
      }}
    >
      <h3>
        {action === 'warning'
          ? prompts.warning
          : action === 'ban'
            ? prompts.ban
            : prompts.dismiss}
      </h3>
      {action !== 'dismiss' && (
        <>
          <strong>{username}</strong>
          <label>
            Motif de la décision
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={mutation.isPending}
            />
          </label>
        </>
      )}
      {invalid && <p role="alert">Indiquez un motif de 1 à 200 caractères.</p>}
      {mutation.error && <p role="alert">{explain(mutation.error)}</p>}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          disabled={mutation.isPending}
          onClick={() => {
            setAction(undefined);
            setReason('');
            setInvalid(false);
            mutation.reset();
          }}
        >
          Annuler
        </Button>
        <Button
          type="submit"
          variant={action === 'ban' ? 'danger' : 'primary'}
          loading={mutation.isPending}
        >
          Confirmer la décision
        </Button>
      </div>
    </form>
  );
}

/** Lists active sanctions and confirms a single reversal without restoring revoked sessions. */
export function Sanctions({ viewer }: { viewer: number }) {
  const [chosen, select] = useState<number>();
  const page = useInfiniteQuery({
    queryKey: ['sanctions', viewer],
    gcTime: 0,
    retry: false,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiRequest(
        '/moderation/sanctions' +
          (pageParam ? '?cursor=' + encodeURIComponent(pageParam) : ''),
        { schema: sanctionsSchema },
      ),
    getNextPageParam: (row) => row.nextCursor,
  });
  const lift = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (id: number) =>
      apiRequest('/moderation/sanctions/' + id + '/lift', {
        method: 'POST',
        body: {},
      }),
    onSuccess: async () => {
      select(undefined);
      await page.refetch();
    },
  });
  if (page.isPending) return <LoadingState />;
  if (
    page.isError ||
    (lift.error instanceof ApiError && lift.error.status === 403)
  )
    return <ErrorState message="Sanctions indisponibles." />;
  const items = page.data.pages.flatMap((p) => p.items);
  if (!items.length) return <p>Aucune sanction active.</p>;
  return (
    <>
      {items.map((item) => (
        <section key={item.id} className={styles.card}>
          <h2>
            {item.username} ·{' '}
            {item.type === 'ban' ? 'Bannissement' : 'Avertissement'}
          </h2>
          <p>{item.reason}</p>
          {chosen === item.id ? (
            <>
              <p>Lever la sanction de {item.username} ?</p>
              {lift.error && <p role="alert">{explain(lift.error)}</p>}
              <div className={styles.actions}>
                <Button
                  disabled={lift.isPending}
                  variant="secondary"
                  onClick={() => select(undefined)}
                >
                  Annuler
                </Button>
                <Button
                  loading={lift.isPending}
                  onClick={() => lift.mutate(item.id)}
                >
                  Confirmer la levée
                </Button>
              </div>
            </>
          ) : (
            <Button
              variant="secondary"
              disabled={lift.isPending}
              onClick={() => {
                lift.reset();
                select(item.id);
              }}
            >
              Lever la sanction
            </Button>
          )}
        </section>
      ))}
      {page.hasNextPage && (
        <Button
          disabled={page.isFetching}
          onClick={() => void page.fetchNextPage()}
        >
          Voir plus de sanctions
        </Button>
      )}
    </>
  );
}
