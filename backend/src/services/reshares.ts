import {
  idempotencyKeySchema,
  postPathIdSchema,
  reshareInputSchema,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';

/**
 * Accepts an optional caption, a positive source ID and a request key.
 * @param id - Immediate source path parameter.
 * @param body - Raw JSON payload.
 * @param key - Idempotency header.
 * @returns Parsed creation parameters.
 * @throws ZodError on invalid input.
 */
export function parseReshare(id: unknown, body: unknown, key: unknown) {
  const input = reshareInputSchema.parse(body);
  return {
    ...input,
    source: postPathIdSchema.parse(id),
    key: idempotencyKeySchema.parse(key),
  };
}

/**
 * Checks the chain only after every link passed the visibility guard.
 * @param actor - Current member ID.
 * @param chain - Accessible source through original.
 * @throws PublicationError for own or friends-only content.
 */
export function checkChain(
  actor: number,
  chain: readonly { userId: number; visibility: string }[],
) {
  if (chain.some((link) => link.userId === actor))
    throw new PublicationError(403, 'FORBIDDEN', 'Repartage de soi interdit.');
  if (chain.some((link) => link.visibility !== 'public'))
    throw new PublicationError(
      422,
      'SOURCE_NOT_PUBLIC',
      'Publication non publique.',
    );
}
