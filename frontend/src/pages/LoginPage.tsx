import { loginBodySchema, type LoginBody } from '@2stagram/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useNavigate, type Location } from 'react-router';
import { AuthCard } from '../components/AuthCard';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useLogin } from '../hooks/useAuthActions';
import { useCooldown } from '../hooks/useCooldown';
import { ApiError } from '../services/api-client';
import { authErrorMessage } from '../services/auth-messages';
import styles from './AuthPages.module.css';

interface LoginLocationState {
  from?: Location;
  registered?: boolean;
  recovered?: boolean;
}

/**
 * Login screen (mockup p. 1, docs #20): one identifier field, a single error
 * message that never tells which credential is wrong, and a button disabled
 * while a field is empty, while sending and during a `Retry-After`.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;
  const loginMutation = useLogin();
  const cooldown = useCooldown();
  const { register, handleSubmit, control } = useForm<LoginBody>({
    resolver: zodResolver(loginBodySchema),
    defaultValues: { identifier: '', password: '' },
  });
  const [identifier, password] = useWatch({
    control,
    name: ['identifier', 'password'],
  });

  const onSubmit = handleSubmit((values) => {
    loginMutation.mutate(values, {
      onSuccess: () => {
        const from = state.from?.pathname;
        const target =
          typeof from === 'string' && /^\/(?!\/|\\)/.test(from) ? from : '/';
        void navigate(target, { replace: true });
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'RATE_LIMITED') {
          cooldown.start(error.retryAfterSeconds ?? 60);
        }
      },
    });
  });

  const empty = identifier.trim() === '' || password === '';
  return (
    <AuthCard
      subtitle="Connectez-vous pour retrouver vos amis"
      footer={
        <>
          <span>Pas de compte ?</span>
          <Link to="/inscription">S’inscrire</Link>
        </>
      }
    >
      {state.recovered && !loginMutation.isError && (
        <p className={styles.notice} role="status">
          Mot de passe réinitialisé. Connectez-vous avec le nouveau mot de
          passe.
        </p>
      )}
      {state.registered && !loginMutation.isError && (
        <p className={styles.notice} role="status">
          Compte créé. Vous pouvez vous connecter.
        </p>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => void onSubmit(event)}
        noValidate
      >
        <TextField
          label="Pseudo, e-mail ou téléphone"
          placeholder="ex. Python, python@mail.fr, 06 12 34 56 78"
          autoComplete="username"
          {...register('identifier')}
        />
        <TextField
          label="Mot de passe"
          type="password"
          autoComplete="current-password"
          {...register('password')}
        />
        {loginMutation.isError && (
          <p className={styles.formError} role="alert">
            {authErrorMessage(loginMutation.error, 'login')}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            type="submit"
            loading={loginMutation.isPending}
            loadingLabel="Connexion…"
            disabled={empty || cooldown.coolingDown}
          >
            Se connecter
          </Button>
        </div>
        <Link className={styles.recovery} to="/mot-de-passe-oublie">
          Mot de passe oublié ?
        </Link>
      </form>
    </AuthCard>
  );
}
