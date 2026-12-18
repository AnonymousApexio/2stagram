const SYSTEM_ERROR_CODES = new Set([
  'EIO',
  'EACCES',
  'EPERM',
  'ENOSPC',
  'ENOENT',
  'EEXIST',
  'EMFILE',
  'ENFILE',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
  'SQLITE_CONSTRAINT',
  'SQLITE_FULL',
  'SQLITE_IOERR',
  'SQLITE_READONLY',
]);

export type PublicationFailureDiagnostic = { type: string; code: string };

/**
 * Keeps diagnostic categories while excluding arbitrary messages, SQL, paths and secrets.
 * @param error - Original failure or a wrapper with an Error cause.
 * @returns A built-in error category and an allowlisted system code; no raw error text.
 */
export function describePublicationFailure(
  error: unknown,
): PublicationFailureDiagnostic {
  const source =
    error instanceof Error && error.cause instanceof Error
      ? error.cause
      : error;
  const type =
    source instanceof TypeError
      ? 'TypeError'
      : source instanceof Error
        ? 'Error'
        : 'NonError';
  const code =
    source instanceof Error &&
    'code' in source &&
    typeof source.code === 'string' &&
    SYSTEM_ERROR_CODES.has(source.code)
      ? source.code
      : 'UNEXPECTED_ERROR';
  return { type, code };
}
