import { phoneSchema, registerBodySchema } from '@2stagram/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { AuthCard } from '../components/AuthCard';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useRegister } from '../hooks/useAuthActions';
import { useCooldown } from '../hooks/useCooldown';
import { ApiError } from '../services/api-client';
import { authErrorMessage } from '../services/auth-messages';
import styles from './AuthPages.module.css';

// The shared contract, with an empty phone field meaning « no phone ».
const registerFormSchema = registerBodySchema.extend({
  phone: z.preprocess(
    (value) => (value === '' ? undefined : value),
    phoneSchema.optional(),
  ),
});

type RegisterFormInput = z.input<typeof registerFormSchema>;
type RegisterFormOutput = z.output<typeof registerFormSchema>;

/** One sentence per field telling how to fix it (charter p. 2). */
const FIELD_ERRORS = {
  username:
    '3 à 30 caractères : lettres sans accent, chiffres et _, avec au moins une lettre.',
  email: 'Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.',
  phone: 'Numéro invalide. Exemple : 06 12 34 56 78 ou +33 6 12 34 56 78.',
  password: 'Le mot de passe doit faire de 15 à 128 caractères, sans émoji.',
} as const;

/**
 * Sign-up screen (mockup p. 2, docs #20): e-mail required, phone optional
 * (decision on #61). The account is created without a session, then the
 * user goes back to the login page.
 */
export function RegisterPage() {
  const navigate = useNavigate();
  const registerMutation = useRegister();
  const cooldown = useCooldown();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormInput, unknown, RegisterFormOutput>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { username: '', email: '', phone: '', password: '' },
  });

  const onSubmit = handleSubmit((values) => {
    registerMutation.mutate(values, {
      onSuccess: () => {
        void navigate('/connexion', { state: { registered: true } });
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'RATE_LIMITED') {
          cooldown.start(error.retryAfterSeconds ?? 60);
        }
      },
    });
  });

  return (
    <AuthCard
      title="Créer un compte"
      footer={
        <>
          <span>Déjà un compte ?</span>
          <Link to="/connexion">Se connecter</Link>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(event) => void onSubmit(event)}
        noValidate
      >
        <TextField
          label="Pseudo"
          placeholder="Python"
          autoComplete="username"
          error={errors.username && FIELD_ERRORS.username}
          {...register('username')}
        />
        <TextField
          label="Adresse e-mail"
          type="email"
          placeholder="nom@exemple.fr"
          autoComplete="email"
          error={errors.email && FIELD_ERRORS.email}
          {...register('email')}
        />
        <TextField
          label="Numéro de téléphone (facultatif)"
          type="tel"
          placeholder="06 12 34 56 78 ou +33 6 12 34 56 78"
          autoComplete="tel"
          error={errors.phone && FIELD_ERRORS.phone}
          {...register('phone')}
        />
        <TextField
          label="Mot de passe"
          type="password"
          autoComplete="new-password"
          hint="15 caractères minimum."
          error={errors.password && FIELD_ERRORS.password}
          {...register('password')}
        />
        {registerMutation.isError && (
          <p className={styles.formError} role="alert">
            {authErrorMessage(registerMutation.error, 'register')}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            type="submit"
            loading={registerMutation.isPending}
            disabled={cooldown.coolingDown}
          >
            S’inscrire
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}
