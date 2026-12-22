import type { CreateReport } from '@2stagram/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '../services/api-client';
import { reasons, submitReport } from '../services/report-service';
import { Button } from './ui/Button';
import styles from './Reports.module.css';

type Target = Pick<CreateReport, 'targetType' | 'targetId'>;
function feedback(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Ce contenu est indisponible.';
    if (error.status === 409) return 'Vous avez déjà signalé ce contenu.';
    if (error.status === 403) return 'Actualisez la page avant de réessayer.';
  }
  return 'Échec de l’envoi. Réessayez.';
}

/** Collects a reason and optional text for a single visible target. */
export function ReportForm({ targetType, targetId }: Target) {
  const [expanded, setExpanded] = useState(false);
  const [problem, setProblem] = useState('');
  const pending = useRef(false);
  const report = useMutation({
    mutationFn: submitReport,
    retry: false,
    gcTime: 0,
    onSettled: () => {
      pending.current = false;
    },
  });
  const title =
    targetType === 'user'
      ? 'Signaler ce profil'
      : targetType === 'comment'
        ? 'Signaler ce commentaire'
        : 'Signaler cette publication';
  if (report.isSuccess)
    return (
      <p role="status" className={styles.success}>
        Signalement envoyé.
      </p>
    );
  if (!expanded)
    return (
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setExpanded(true)}
      >
        {title}
      </button>
    );
  return (
    <form
      className={styles.form}
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending.current) return;
        const data = new FormData(event.currentTarget);
        const reason = Object.keys(reasons).find(
          (key): key is CreateReport['reason'] => key === data.get('reason'),
        );
        const details = String(data.get('details')).trim();
        if (!reason) return setProblem('Choisissez un motif.');
        if (reason === 'other' && !details)
          return setProblem('Précisez le motif du signalement.');
        if ([...details].length > 2000)
          return setProblem('Limitez les précisions à 2 000 caractères.');
        setProblem('');
        pending.current = true;
        report.mutate({
          targetType,
          targetId,
          reason,
          ...(details ? { details } : {}),
        });
      }}
    >
      <strong>{title}</strong>
      <label>
        Motif
        <select name="reason" disabled={report.isPending} defaultValue="">
          <option value="" disabled>
            Choisir un motif
          </option>
          {Object.entries(reasons).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Précisions (2 000 caractères maximum)
        <textarea rows={3} name="details" disabled={report.isPending} />
      </label>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        report.isError && <p role="alert">{feedback(report.error)}</p>
      )}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          disabled={report.isPending}
          onClick={() => {
            report.reset();
            setProblem('');
            setExpanded(false);
          }}
        >
          Annuler
        </Button>
        <Button type="submit" loading={report.isPending}>
          Envoyer le signalement
        </Button>
      </div>
    </form>
  );
}
