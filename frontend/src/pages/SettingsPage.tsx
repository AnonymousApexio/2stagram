import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '../components/ui/Button';
import { LoadingState, ErrorState } from '../components/ui/States';
import {
  getPublicationSettings,
  setVisibility,
} from '../services/post-service';
import styles from './SettingsPage.module.css';

const key = ['publication-settings'] as const;

/** Changes the audience for all posts after an explicit confirmation. */
export function SettingsPage() {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const settings = useQuery({
    queryKey: key,
    queryFn: getPublicationSettings,
    retry: false,
  });
  const save = useMutation({
    mutationFn: setVisibility,
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      setConfirming(false);
      await client.invalidateQueries({ queryKey: ['posts'] });
    },
  });
  if (settings.isPending) return <LoadingState />;
  if (settings.isError)
    return (
      <ErrorState
        message="Impossible de charger les paramètres."
        onRetry={() => void settings.refetch()}
      />
    );
  const current = settings.data.postVisibility;
  const next = current === 'public' ? 'friends' : 'public';
  return (
    <section className={styles.card}>
      <Link to="/">Retour à l’accueil</Link>
      <h1>Confidentialité</h1>
      <Link to="/parametres/profil">Modifier mon profil</Link>
      <h2>Visibilité des publications</h2>
      <p>
        {current === 'public'
          ? 'Tous les membres autorisés peuvent voir vos publications.'
          : 'Seuls vos amis peuvent voir vos publications.'}
      </p>
      <p>Ce réglage s’applique à vos publications passées et futures.</p>
      {confirming ? (
        <div
          role="group"
          aria-labelledby="confirm-visibility"
          className={styles.confirm}
        >
          <strong id="confirm-visibility">
            {next === 'friends'
              ? 'Réserver vos publications à vos amis ?'
              : 'Rendre toutes vos publications publiques ?'}
          </strong>
          <p>
            {next === 'friends'
              ? 'Seuls vos amis pourront les consulter.'
              : 'Vos anciennes publications seront également visibles.'}
          </p>
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              setConfirming(false);
            }}
          >
            Annuler
          </Button>
          <Button
            loading={save.isPending}
            loadingLabel="Enregistrement…"
            onClick={() => save.mutate(next)}
          >
            Confirmer
          </Button>
        </div>
      ) : (
        <Button
          onClick={() => {
            save.reset();
            setConfirming(true);
          }}
        >
          {next === 'friends'
            ? 'Réserver à mes amis'
            : 'Rendre mes publications publiques'}
        </Button>
      )}
      {save.isSuccess && <p role="status">Visibilité enregistrée.</p>}
      {save.isError && <p role="alert">La modification a échoué. Réessayez.</p>}
    </section>
  );
}
