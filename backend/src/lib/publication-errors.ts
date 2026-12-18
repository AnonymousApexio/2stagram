import { ZodError } from 'zod';

/** Carries a public, deliberately non-sensitive domain failure. */
export class PublicationError extends Error {
  readonly status: number;
  readonly code: string;
  /**
   * Creates a public failure with an optional private technical cause.
   * @param status - HTTP error status.
   * @param code - Stable public application code.
   * @param message - Non-sensitive user-facing message.
   * @param options - Optional Error cause retained only for filtered
   *   diagnostics.
   */
  constructor(
    status: number,
    code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PublicationError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Projects failures into the common public JSON envelope.
 * @param error - Domain, Zod or unexpected failure.
 * @returns HTTP status and a non-sensitive body; unexpected failures become
 *   500.
 */
export function toPublicationErrorResponse(error: unknown) {
  if (error instanceof PublicationError)
    return {
      status: error.status,
      body: { code: error.code, message: error.message, details: null },
    };
  if (error instanceof ZodError)
    return {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: 'Données invalides.',
        details: null,
      },
    };
  return {
    status: 500,
    body: { code: 'INTERNAL_ERROR', message: 'Erreur interne.', details: null },
  };
}

/**
 * Uses the same public response for missing and invisible resources.
 * @returns A 404 PublicationError; constructing it does not throw.
 */
export function createMissingPostError(): PublicationError {
  return new PublicationError(
    404,
    'POST_NOT_FOUND',
    'Publication introuvable.',
  );
}
