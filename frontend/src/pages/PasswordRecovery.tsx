import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { forgotPasswordSchema, resetPasswordSchema } from '@2stagram/shared';
import { AuthCard } from '../components/AuthCard';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { ApiError } from '../services/api-client';
import { requestReset, confirmReset } from '../services/recovery';
import { useCooldown } from '../hooks/useCooldown';
import styles from './AuthPages.module.css';

function explain(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401)
      return 'Ce lien est invalide, expiré ou déjà utilisé.';
    if (error.status === 429)
      return 'Trop de tentatives. Patientez avant de réessayer.';
    if (error.status === 503)
      return 'La récupération est indisponible sur ce serveur.';
  }
  return 'La demande a échoué. Vérifiez votre connexion et réessayez.';
}
function readLink(hash: string) {
  const query = new URLSearchParams(hash.slice(1));
  const address = forgotPasswordSchema.safeParse({ email: query.get('email') });
  const token = query.get('token');
  return address.success && token && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? { email: address.data.email, token }
    : null;
}
/** Handles the two public recovery steps without storing credentials in the query cache. */
export function PasswordRecovery({ reset = false }: { reset?: boolean }) {
  const location = useLocation();
  const [link] = useState(() => readLink(location.hash));
  const navigate = useNavigate();
  const client = useQueryClient();
  const { start, coolingDown } = useCooldown();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  useLayoutEffect(() => {
    if (location.hash || location.search)
      void navigate(location.pathname, { replace: true });
  }, [location.hash, location.search, location.pathname, navigate]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || coolingDown) return;
    const data = new FormData(event.currentTarget);
    const fields = resetPasswordSchema.safeParse({
      ...link,
      newPassword: data.get('newPassword'),
    });
    const address = forgotPasswordSchema.safeParse({
      email: data.get('email'),
    });
    if (reset) {
      if (!fields.success)
        return setError(
          'Choisissez un mot de passe de 15 à 128 caractères, sans emoji.',
        );
      if (fields.data.newPassword !== data.get('confirm'))
        return setError('Les mots de passe ne correspondent pas.');
    } else if (!address.success)
      return setError('Saisissez une adresse e-mail valide.');
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (reset && fields.success) {
        await confirmReset(fields.data);
        client.clear();
        await navigate('/connexion', {
          replace: true,
          state: { recovered: true },
        });
      } else if (address.success) {
        await requestReset(address.data);
        setSent(true);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429)
        start(cause.retryAfterSeconds ?? 60);
      setError(explain(cause));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <AuthCard
      title={reset ? 'Nouveau mot de passe' : 'Mot de passe oublié ?'}
      footer={<Link to="/connexion">Retour à la connexion</Link>}
    >
      {reset && !link ? (
        <p className={styles.formError} role="alert">
          Ce lien est incomplet ou invalide.
        </p>
      ) : sent ? (
        <p role="status" className={styles.notice}>
          Si un compte est associé à cette adresse, vous recevrez un lien de
          réinitialisation. Utilisez le dernier lien reçu dans les dix minutes.
        </p>
      ) : (
        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          className={styles.form}
        >
          {reset ? (
            <>
              <TextField
                name="newPassword"
                label="Nouveau mot de passe"
                type="password"
                autoComplete="new-password"
                hint="15 à 128 caractères, sans emoji."
              />
              <TextField
                name="confirm"
                label="Confirmer le mot de passe"
                type="password"
                autoComplete="new-password"
              />
            </>
          ) : (
            <TextField
              name="email"
              label="Adresse e-mail"
              type="email"
              autoComplete="email"
              hint="Utilisez l’adresse associée au compte."
            />
          )}
          {error && (
            <p role="alert" className={styles.formError}>
              {error}
            </p>
          )}
          <Button type="submit" disabled={coolingDown} loading={pending}>
            {reset ? 'Réinitialiser le mot de passe' : 'Envoyer le lien'}
          </Button>
        </form>
      )}
      {reset && (
        <Link className={styles.recovery} to="/mot-de-passe-oublie">
          Demander un autre lien
        </Link>
      )}
    </AuthCard>
  );
}
