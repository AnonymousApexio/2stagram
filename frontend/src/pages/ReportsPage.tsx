import { DecisionForm, Sanctions } from '../components/Decisions';
import type { ReportDetail } from '@2stagram/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { ApiError } from '../services/api-client';
import { getReport, listReports, reasons } from '../services/report-service';
import styles from '../components/Reports.module.css';

const targets = { user: 'Profil', post: 'Publication', comment: 'Commentaire' };
const restricted = 'Accès réservé à la modération.';
const dates = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function Evidence({
  title,
  record,
}: {
  title: string;
  record: ReportDetail['target'];
}) {
  return (
    <section className={styles.panel}>
      <h3>{title}</h3>
      {record ? (
        <>
          <strong>{record.author.username}</strong> ·{' '}
          {dates.format(new Date(record.createdAt))}
          {record.mediaType && (
            <p>{record.mediaType === 'photo' ? 'Photo' : 'Vidéo'}</p>
          )}
          {record.text && <p>{record.text}</p>}
        </>
      ) : (
        <p>Contenu indisponible.</p>
      )}
    </section>
  );
}

function Details({ data }: { data: ReportDetail }) {
  return (
    <div className={styles.card}>
      <h2>
        {targets[data.targetType]} · {reasons[data.reason]}
      </h2>
      {data.details && <p>{data.details}</p>}
      <Evidence title="Au moment du signalement" record={data.snapshot} />
      <Evidence title="Contenu actuel" record={data.target} />
      {data.context && (
        <section>
          <h3>Publication associée</h3>
          <p>{data.context.caption}</p>
        </section>
      )}
    </div>
  );
}

function Queue({ viewer }: { viewer: number }) {
  const [selected, select] = useState<number>();
  const page = useInfiniteQuery({
    queryKey: ['reports', viewer, 'pending'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listReports(pageParam),
    getNextPageParam: (data) => data.nextCursor,
    retry: false,
    gcTime: 0,
  });
  const detail = useQuery({
    queryKey: ['reports', viewer, selected],
    enabled: selected !== undefined,
    queryFn: () => getReport(selected ?? 0),
    retry: false,
    gcTime: 0,
  });
  if (
    [page.error, detail.error].some(
      (error) => error instanceof ApiError && error.status === 403,
    )
  )
    return <ErrorState message={restricted} />;
  if (page.isError)
    return (
      <ErrorState
        message="Impossible de charger les signalements."
        onRetry={() => void page.refetch()}
      />
    );
  if (page.isPending) return <LoadingState />;
  const items = page.data.pages.flatMap((p) => p.items);
  if (selected !== undefined)
    return (
      <>
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              select(undefined);
              void page.refetch();
            }}
          >
            Retour aux signalements
          </Button>
        </div>
        {detail.isError ? (
          <ErrorState message="Signalement indisponible." />
        ) : detail.data ? (
          <>
            <Details data={detail.data} />
            <DecisionForm
              key={selected}
              id={selected}
              username={
                (detail.data.target ?? detail.data.snapshot)?.author.username
              }
              done={() => {
                select(undefined);
                void page.refetch();
              }}
            />
          </>
        ) : (
          <LoadingState />
        )}
      </>
    );
  return (
    <>
      {items.length === 0 && <p>Aucun signalement en attente.</p>}
      <ul className={styles.list}>
        {items.map((row) => (
          <li className={styles.card} key={row.reportId}>
            <h2>
              {targets[row.targetType]} · {reasons[row.reason]}
            </h2>
            <div className={styles.actions}>
              <time dateTime={row.reportedAt}>
                {dates.format(new Date(row.reportedAt))}
              </time>
              <Button
                variant="secondary"
                aria-label={'Consulter le signalement ' + row.reportId}
                onClick={() => select(row.reportId)}
              >
                Consulter
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {page.hasNextPage && (
        <Button
          disabled={page.isFetching}
          onClick={() => void page.fetchNextPage({ cancelRefetch: false })}
        >
          Voir plus de signalements
        </Button>
      )}
    </>
  );
}

/** Shows pending cases, evidence and active sanctions to authorized reviewers. */
export function ReportsPage() {
  const user = useCurrentUser().data;
  const [active, toggle] = useState(false);
  return (
    <section className={styles.page}>
      <h1>{active ? 'Sanctions actives' : 'Signalements en attente'}</h1>
      {user && (user.role === 'moderator' || user.role === 'admin') ? (
        <>
          <div>
            <Button variant="secondary" onClick={() => toggle(!active)}>
              {active ? 'Signalements en attente' : 'Sanctions actives'}
            </Button>
          </div>
          {active ? (
            <Sanctions viewer={user.id} />
          ) : (
            <Queue key={user.id} viewer={user.id} />
          )}
        </>
      ) : (
        <ErrorState message={restricted} />
      )}
    </section>
  );
}
