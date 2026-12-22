import { useState } from 'react';
import { AccountSettings } from '../components/AccountSettings';
import { useQuery } from '@tanstack/react-query';
import type { UseFormRegister } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { ErrorState, LoadingState } from '../components/ui/States';
import { Button } from '../components/ui/Button';
import { MemberAvatar } from '../components/ProfileElements';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useProfileEditor } from '../hooks/useProfileEditor';
import {
  getOwnProfile,
  type OwnProfile,
  type ProfileForm,
} from '../services/profile-service';
import styles from '../components/Profile.module.css';

function Audience({
  name,
  label,
  register,
}: {
  name: 'groupInvitePolicy' | 'postVisibility';
  label: string;
  register: UseFormRegister<ProfileForm>;
}) {
  return (
    <fieldset className={styles.choice}>
      <legend>{label}</legend>
      <label>
        <input type="radio" value="public" {...register(name)} />
        <span>Public</span>
      </label>
      <label>
        <input type="radio" value="friends" {...register(name)} />
        <span>Amis</span>
      </label>
    </fieldset>
  );
}

function EditForm({ owner }: { owner: OwnProfile }) {
  const navigate = useNavigate();
  const { form, submit, isBusy, isDirty, saved, error } =
    useProfileEditor(owner);
  const [version, setVersion] = useState(0);
  const bio = form.watch('bio');
  const problem = form.formState.errors.bio?.message;
  return (
    <div className={styles.page}>
      <form
        className={styles.page}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <fieldset className={styles.panels} disabled={isBusy}>
          <section className={styles.card}>
            <h1>Modifier mon profil</h1>
            <div className={styles.person}>
              <MemberAvatar key={version} {...owner} />
              <strong>{owner.username}</strong>
            </div>
            <label htmlFor="bio">Bio</label>
            <textarea
              rows={6}
              {...form.register('bio')}
              id="bio"
              aria-invalid={Boolean(problem)}
              aria-describedby="bio-count bio-help"
            />
            <small id="bio-count">{[...bio.trim()].length} / 500</small>
            <span
              id="bio-help"
              role={problem ? 'alert' : undefined}
              className={problem ? styles.error : undefined}
            >
              {problem ?? 'Liens HTTP et HTTPS uniquement.'}
            </span>
          </section>
          <section className={styles.card}>
            <h2>Confidentialité</h2>
            <Audience
              name="postVisibility"
              label="Visibilité de mes publications"
              register={form.register}
            />
            <p>
              Ce choix s’applique à toutes vos publications, passées et futures.
            </p>
            <Audience
              name="groupInvitePolicy"
              label="Qui peut m’ajouter à un groupe ?"
              register={form.register}
            />
          </section>
        </fieldset>
        {saved && <p role="status">Profil enregistré.</p>}
        {error && <ErrorState message={error} />}
        <div className={styles.actions}>
          <Button
            variant="secondary"
            disabled={isBusy}
            onClick={() =>
              void navigate('/profil/' + encodeURIComponent(owner.username))
            }
          >
            Annuler
          </Button>
          <Button
            type="submit"
            disabled={!isDirty}
            loading={isBusy}
            loadingLabel="Enregistrement…"
          >
            Enregistrer
          </Button>
        </div>
      </form>
      <AccountSettings owner={owner} refresh={() => setVersion((v) => v + 1)} />
    </div>
  );
}

/** Only mounts editable fields for the authenticated session owner. */
export function EditProfilePage() {
  const user = useCurrentUser();
  const owner = useQuery({
    queryKey: ['own-profile', user.data?.id],
    queryFn: getOwnProfile,
    enabled: user.isSuccess,
    retry: false,
    gcTime: 0,
  });
  if (user.isError)
    return (
      <ErrorState
        message="Session indisponible."
        onRetry={() => void user.refetch()}
      />
    );
  if (owner.isError && !owner.data)
    return (
      <ErrorState
        message="Impossible de charger votre profil."
        onRetry={() => void owner.refetch()}
      />
    );
  if (!user.data || !owner.data) return <LoadingState />;
  if (user.data.id !== owner.data.id)
    return <ErrorState message="Modification non autorisée." />;
  return <EditForm key={owner.data.id} owner={owner.data} />;
}
