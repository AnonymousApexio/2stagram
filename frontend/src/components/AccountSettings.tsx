import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  credentialsPatchSchema,
  credentialsSchema,
  myProfileSchema,
  passwordChangeSchema,
  avatarResponseSchema,
  MAX_AVATAR_BYTES,
  type PublicUser,
} from '@2stagram/shared';
import { apiRequest, ApiError } from '../services/api-client';
import type { OwnProfile } from '../services/profile-service';
import { Button } from './ui/Button';
import styles from './Profile.module.css';
import fields from './AccountSettings.module.css';

type Contact = { email: string; phone: string | null; username: string };
function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Identifiant indisponible.';
    if (error.status === 401)
      return 'Mot de passe incorrect ou session expirée.';
    if (error.status === 429) return 'Trop de tentatives. Réessayez plus tard.';
    if ([413, 415].includes(error.status))
      return 'Photo refusée. Vérifiez le format et la taille.';
  }
  return 'Opération impossible. Réessayez.';
}

/** Private account actions, kept separate from the public bio form and query cache. */
export function AccountSettings({
  owner,
  refresh,
}: {
  owner: OwnProfile;
  refresh: () => void;
}) {
  const client = useQueryClient(),
    navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    section: string;
    text: string;
    error: boolean;
  }>();
  const [contact, setContact] = useState<Contact>();
  const [photo, setPhoto] = useState<File>();
  const [closing, setClosing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [proof, setProof] = useState('');
  async function run(section: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const text = await action();
      setNotice({ section, text, error: false });
    } catch (error) {
      setNotice({ section, text: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  function status(section: string) {
    return notice?.section === section && notice.text ? (
      <p
        role={notice.error ? 'alert' : 'status'}
        className={notice.error ? styles.error : undefined}
      >
        {notice.text}
      </p>
    ) : null;
  }
  function submit(
    section: string,
    action: (form: HTMLFormElement) => Promise<string>,
  ) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      void run(section, () => action(form));
    };
  }
  async function avatar(form: HTMLFormElement) {
    if (
      !photo ||
      !['image/png', 'image/jpeg', 'image/webp'].includes(photo.type) ||
      photo.size > MAX_AVATAR_BYTES ||
      !photo.size
    )
      return 'Choisissez un fichier JPEG, PNG ou WebP de 2 Mio maximum.';
    const body = new FormData();
    body.set('avatar', photo);
    const uploaded = await apiRequest('/profile/avatar', {
      method: 'POST',
      body,
      schema: avatarResponseSchema,
    });
    setPhoto(undefined);
    form.reset();
    client.setQueryData<PublicUser>(['auth', 'me'], (current) =>
      current ? { ...current, avatarUrl: uploaded.avatarUrl } : current,
    );
    await client.invalidateQueries({ queryKey: ['own-profile'] });
    refresh();
    return 'Photo enregistrée.';
  }
  async function clear() {
    await apiRequest('/profile/avatar', { method: 'DELETE' });
    client.setQueryData<PublicUser>(['auth', 'me'], (current) =>
      current ? { ...current, avatarUrl: undefined } : current,
    );
    await client.invalidateQueries({ queryKey: ['own-profile'] });
    return 'Photo retirée.';
  }
  async function openContact() {
    const { id, email, phone, username } = await apiRequest('/profile/me', {
      schema: myProfileSchema,
    });
    if (id !== owner.id || !email) throw new Error();
    setContact({ email, phone, username });
    return '';
  }
  async function update(form: HTMLFormElement) {
    const data = new FormData(form);
    const username = data.get('username'),
      email = data.get('email'),
      phone = data.get('phone') || null;
    const result = credentialsPatchSchema.safeParse({
      ...(username !== contact?.username && { username }),
      ...(email !== contact?.email && { email }),
      ...(phone !== contact?.phone && { phone }),
    });
    if (!result.success)
      return 'Vérifiez le pseudo, l’adresse e-mail et le téléphone. Modifiez au moins un champ.';
    await apiRequest('/profile/credentials', {
      method: 'PATCH',
      body: result.data,
      schema: credentialsSchema,
    });
    setContact(undefined);
    await client.invalidateQueries();
    return 'Identifiants modifiés.';
  }
  async function change(form: HTMLFormElement) {
    const data = new FormData(form);
    const newPassword = data.get('newPassword');
    if (newPassword !== data.get('confirm'))
      return 'Les mots de passe ne correspondent pas.';
    const result = passwordChangeSchema.safeParse({
      currentPassword: data.get('currentPassword'),
      newPassword,
    });
    if (!result.success)
      return 'Vérifiez vos mots de passe. Le nouveau doit contenir 15 à 128 caractères sans émoji.';
    await apiRequest('/profile/change-password', {
      method: 'POST',
      body: result.data,
      redirectOnUnauthorized: false,
    });
    form.reset();
    return 'Mot de passe modifié.';
  }
  function reset() {
    setClosing(false);
    setProof('');
    setConfirmed(false);
    setNotice(undefined);
  }
  async function remove() {
    if (!confirmed || !proof) return '';
    await apiRequest('/profile', {
      method: 'DELETE',
      body: { password: proof },
      redirectOnUnauthorized: false,
    });
    reset();
    client.clear();
    await navigate('/connexion', { replace: true });
    return '';
  }
  return (
    <fieldset disabled={busy} className={fields.area}>
      <legend>Mon compte</legend>
      <form className={styles.card} onSubmit={submit('photo', avatar)}>
        <h2>Photo de profil</h2>
        <label>
          Choisir une photo
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => setPhoto(event.target.files?.[0])}
          />
        </label>
        <small>JPEG, PNG ou WebP · 2 Mio maximum</small>
        <div className={styles.actions}>
          <Button type="submit" disabled={!photo}>
            Enregistrer la photo
          </Button>
          {owner.avatarUrl && (
            <Button
              variant="secondary"
              onClick={() => void run('photo', clear)}
            >
              Retirer la photo
            </Button>
          )}
        </div>
        {status('photo')}
      </form>
      <section className={styles.card}>
        <h2>Identifiants</h2>
        {contact ? (
          <form className={styles.stack} onSubmit={submit('contact', update)}>
            <label>
              Pseudo
              <input
                name="username"
                required
                autoComplete="username"
                defaultValue={contact.username}
              />
            </label>
            <label>
              Adresse e-mail
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                defaultValue={contact.email}
              />
            </label>
            <label>
              Téléphone
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                defaultValue={contact.phone ?? ''}
              />
            </label>
            <small>
              Seul le pseudo est public. Laissez le téléphone vide pour le
              retirer. Les autres sessions seront fermées.
            </small>
            <div className={styles.actions}>
              <Button type="submit">Enregistrer les identifiants</Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setContact(undefined);
                  setNotice(undefined);
                }}
              >
                Fermer
              </Button>
            </div>
          </form>
        ) : (
          <Button
            variant="secondary"
            onClick={() => void run('contact', openContact)}
          >
            Modifier mes identifiants
          </Button>
        )}
        {status('contact')}
      </section>
      <form className={styles.card} onSubmit={submit('password', change)}>
        <h2>Sécurité</h2>
        <label>
          Mot de passe actuel
          <input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <label>
          Nouveau mot de passe
          <input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
          />
        </label>
        <small>
          15 à 128 caractères sans émoji. Les autres sessions seront fermées.
        </small>
        <label>
          Confirmer le nouveau mot de passe
          <input
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
          />
        </label>
        <Button type="submit">Changer le mot de passe</Button>
        {status('password')}
      </form>
      <section className={styles.card}>
        <h2>Suppression du compte</h2>
        {!closing ? (
          <Button variant="danger" onClick={() => setClosing(true)}>
            Supprimer mon compte
          </Button>
        ) : (
          <form className={styles.stack} onSubmit={submit('delete', remove)}>
            <p>
              Votre profil et vos publications seront retirés. Toutes vos
              sessions seront fermées.
            </p>
            <label>
              Mot de passe de confirmation
              <input
                type="password"
                autoComplete="current-password"
                required
                value={proof}
                onChange={(event) => setProof(event.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                required
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />{' '}
              Je confirme la suppression irréversible de mon compte
            </label>
            <div className={styles.actions}>
              <Button variant="secondary" onClick={reset}>
                Conserver mon compte
              </Button>
              <Button
                type="submit"
                disabled={!confirmed || !proof}
                variant="danger"
              >
                Supprimer définitivement
              </Button>
            </div>
            {status('delete')}
          </form>
        )}
      </section>
    </fieldset>
  );
}
