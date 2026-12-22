import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PublicationError } from '../lib/publication-errors.ts';

/**
 * Builds a per-authenticated-user rate limiter for JSON write endpoints.
 * @param windowMs - Sliding window duration in milliseconds.
 * @param max - Maximum requests allowed per user in one window.
 * @returns Express middleware keyed on session userId.
 */
export function createUserMutationLimiter(
  windowMs: number,
  max: number,
): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req: Request) =>
      req.session?.userId ? `user:${req.session.userId}` : 'anonymous',
    handler: () => {
      throw new PublicationError(
        429,
        'RATE_LIMITED',
        'Trop de requêtes. Réessayez plus tard.',
      );
    },
  });
}
