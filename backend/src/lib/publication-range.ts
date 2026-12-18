import { PublicationError } from './publication-errors.ts';

/**
 * Resolves one inclusive byte interval within a stored media object.
 * @param header - Optional single Range header; undefined selects the whole
 *   file.
 * @param size - Positive safe integer byte length.
 * @returns Inclusive start/end positions and the isPartial flag.
 * @throws PublicationError 416 for malformed or unsatisfiable ranges.
 */
export function resolveMediaRange(header: string | undefined, size: number) {
  const invalid = () =>
    new PublicationError(
      416,
      'RANGE_NOT_SATISFIABLE',
      'Plage de lecture invalide.',
    );
  if (!Number.isSafeInteger(size) || size <= 0) throw invalid();
  if (header === undefined)
    return { start: 0, end: size - 1, isPartial: false };
  const match = /^bytes=([0-9]{0,16})-([0-9]{0,16})$/.exec(header);
  if (!match || (!match[1] && !match[2])) throw invalid();
  const left = match[1] === '' ? undefined : Number(match[1]);
  const right = match[2] === '' ? undefined : Number(match[2]);
  if (
    (left !== undefined && !Number.isSafeInteger(left)) ||
    (right !== undefined && !Number.isSafeInteger(right))
  )
    throw invalid();
  const start = left ?? Math.max(size - (right ?? 0), 0);
  const end =
    left === undefined ? size - 1 : Math.min(right ?? size - 1, size - 1);
  if (start >= size || start > end || (left === undefined && right === 0))
    throw invalid();
  return { start, end, isPartial: true };
}
