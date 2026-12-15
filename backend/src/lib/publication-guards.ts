import { PublicationError } from './publication-errors.ts';
import type { Actor } from '../services/publication-types.ts';

/**
 * Requires an identity supplied by the server session adapter.
 * @param actor - Resolved session identity or null.
 * @returns The authenticated actor.
 * @throws PublicationError 401 when no identity is available.
 */
export function requirePublicationActor(actor: Actor | null): Actor {
  if (!actor)
    throw new PublicationError(
      401,
      'AUTHENTICATION_FAILED',
      'Connexion requise.',
    );
  return actor;
}

/**
 * Checks origin and session-bound CSRF before upload parsing.
 * @param input - Received origin, exact allowlist and session CSRF
 *   verifier.
 * @returns Resolves when both checks succeed.
 * @throws PublicationError 403 on rejection or 503 if verification fails.
 */
export async function authorizePublicationMutation(input: {
  origin: string | undefined;
  allowedOrigins: readonly string[];
  verifyCsrf: () => Promise<boolean>;
}): Promise<void> {
  if (!input.origin || !input.allowedOrigins.includes(input.origin)) {
    throw new PublicationError(403, 'CSRF_REJECTED', 'Origine refusée.');
  }
  let isValid: boolean;
  try {
    isValid = await input.verifyCsrf();
  } catch (cause) {
    throw new PublicationError(
      503,
      'SECURITY_UNAVAILABLE',
      'Vérification de sécurité indisponible.',
      { cause },
    );
  }
  if (!isValid)
    throw new PublicationError(
      403,
      'CSRF_REJECTED',
      'Protection CSRF invalide.',
    );
}

/**
 * Parses one strong numeric If-Match entity tag.
 * @param ifMatch - Raw If-Match header, absent when undefined.
 * @returns The version to compare atomically in the repository.
 * @throws PublicationError 428 if absent or 400 if malformed.
 */
export function parseExpectedPostVersion(ifMatch: string | undefined): number {
  if (ifMatch === undefined)
    throw new PublicationError(
      428,
      'PRECONDITION_REQUIRED',
      'En-tête If-Match requis.',
    );
  if (!/^"[0-9]{1,15}"$/.test(ifMatch))
    throw new PublicationError(400, 'INVALID_VERSION', 'Version invalide.');
  const version = Number(ifMatch.slice(1, -1));
  return version;
}

/**
 * Builds the response for an optimistic concurrency conflict.
 * @returns A 412 PublicationError; constructing it does not throw.
 */
export function createStalePostVersionError(): PublicationError {
  return new PublicationError(
    412,
    'PRECONDITION_FAILED',
    'La publication a été modifiée. Rechargez-la.',
  );
}
