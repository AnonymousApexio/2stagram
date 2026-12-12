import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { authErrorMessage } from './auth-messages';

function apiError(code: string, retryAfterSeconds: number | null = null) {
  return new ApiError(400, code, code, null, retryAfterSeconds);
}

describe('authErrorMessage', () => {
  it.each([
    [
      'AUTHENTICATION_FAILED',
      'login',
      'Identifiant ou mot de passe incorrect.',
    ],
    [
      'IDENTITY_UNAVAILABLE',
      'register',
      'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.',
    ],
    ['VALIDATION_ERROR', 'login', 'Identifiant ou mot de passe incorrect.'],
    [
      'VALIDATION_ERROR',
      'register',
      'Certains champs sont invalides. Vérifiez-les puis réessayez.',
    ],
    [
      'NETWORK_ERROR',
      'login',
      'Connexion au serveur impossible. Vérifiez votre réseau.',
    ],
    ['INTERNAL_ERROR', 'register', 'Une erreur est survenue. Réessayez.'],
  ] as const)('should_explain_%s_on_the_%s_form', (code, form, expected) => {
    expect(authErrorMessage(apiError(code), form)).toBe(expected);
  });

  it.each([
    [null, 'Trop de tentatives. Réessayez dans un instant.'],
    [30, 'Trop de tentatives. Réessayez dans un instant.'],
    [61, 'Trop de tentatives. Réessayez dans 2 min.'],
  ])(
    'should_round_the_wait_up_to_minutes_when_retry_after_is_%s',
    (seconds, expected) => {
      expect(authErrorMessage(apiError('RATE_LIMITED', seconds), 'login')).toBe(
        expected,
      );
    },
  );

  it('should_stay_generic_when_the_error_does_not_come_from_the_api', () => {
    expect(authErrorMessage(new Error('boom'), 'login')).toBe(
      'Une erreur est survenue. Réessayez.',
    );
  });
});
