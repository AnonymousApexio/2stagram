import { ApiError } from './api-client';

/** Screen that shows the message: wording differs between both forms. */
export type AuthForm = 'login' | 'register';

function waitText(seconds: number | null): string {
  if (seconds === null || seconds <= 60) return 'dans un instant';
  return `dans ${Math.ceil(seconds / 60)} min`;
}

/**
 * Turns an API error into one sentence for the user, read from the error
 * `code` only (docs #20). Login never says which credential is wrong.
 * @param error Error thrown by the auth service.
 * @param form Screen showing the message.
 * @returns The message to display under the form.
 */
export function authErrorMessage(error: unknown, form: AuthForm): string {
  if (!(error instanceof ApiError)) {
    return 'Une erreur est survenue. Réessayez.';
  }
  switch (error.code) {
    case 'AUTHENTICATION_FAILED':
      return 'Identifiant ou mot de passe incorrect.';
    case 'IDENTITY_UNAVAILABLE':
      return 'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.';
    case 'RATE_LIMITED':
      return `Trop de tentatives. Réessayez ${waitText(error.retryAfterSeconds)}.`;
    case 'VALIDATION_ERROR':
      return form === 'login'
        ? 'Identifiant ou mot de passe incorrect.'
        : 'Certains champs sont invalides. Vérifiez-les puis réessayez.';
    case 'NETWORK_ERROR':
      return 'Connexion au serveur impossible. Vérifiez votre réseau.';
    default:
      return 'Une erreur est survenue. Réessayez.';
  }
}
