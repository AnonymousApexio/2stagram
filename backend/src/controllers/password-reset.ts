import type { RequestHandler } from 'express';
import { setTimeout as delay } from 'node:timers/promises';
import {
  emptyQuerySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  type ForgotPasswordResponse,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createPasswordReset } from '../services/password-reset.ts';

const neutral: ForgotPasswordResponse = {
  message:
    'Si un compte est associé à cette adresse, vous recevrez un lien de réinitialisation.',
};

/** Handles public requests after the existing auth origin, CSRF and IP guards. */
export function createResetController(
  service?: ReturnType<typeof createPasswordReset>,
) {
  function configured() {
    if (!service)
      throw new PublicationError(
        503,
        'SERVICE_UNAVAILABLE',
        'Réinitialisation indisponible.',
      );
    return service;
  }
  const forgot: RequestHandler = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    emptyQuerySchema.parse(req.query);
    const { email } = forgotPasswordSchema.parse(req.body);
    const start = performance.now();
    const deliver = configured().prepare(email);
    // Pad short SQLite differences. Transport latency is outside the response.
    await delay(Math.max(0, 40 - (performance.now() - start)));
    res.once('finish', () => {
      setImmediate(() => {
        void deliver().catch(() =>
          process.emitWarning('Reset cleanup unavailable.'),
        );
      });
    });
    res.status(200).json(neutral);
  };
  const reset: RequestHandler = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    emptyQuerySchema.parse(req.query);
    const input = resetPasswordSchema.parse(req.body);
    if (!(await configured().reset(input)))
      throw new PublicationError(
        401,
        'AUTHENTICATION_FAILED',
        'Lien invalide ou expiré.',
      );
    res.status(204).end();
  };
  return { forgot, reset };
}
