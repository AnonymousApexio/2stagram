import type { Actor, PublicationDependencies } from './publication-types.ts';
import { hashtagNameSchema, hashtagSearchQuerySchema } from '@2stagram/shared';

/**
 * Extracts unique normalized names only from original captions.
 * @param caption - Optional publication text.
 * @param sourcePostId - Parent identifier for a reshare, null for an original.
 * @returns Names in first occurrence order.
 */
export function extractHashtags(
  caption: string | null,
  sourcePostId: number | null,
) {
  if (!caption || sourcePostId !== null) return [];
  const names = new Set<string>();
  for (const match of caption.normalize('NFC').matchAll(/#[\p{L}\p{Nd}_]+/gu)) {
    const tag = hashtagNameSchema.safeParse(match[0].slice(1));
    if (tag.success) names.add(tag.data);
  }
  return [...names];
}

/**
 * Builds authenticated search.
 * @param dependencies - Publication repository and UTC clock.
 * @param resolveFriends - Current accepted friendships.
 * @returns Readers with validated query parameters.
 */
export function createHashtagReads(
  dependencies: PublicationDependencies,
  resolveFriends: PublicationDependencies['acceptedFriendIds'],
) {
  async function searchHashtags(actor: Actor, input: unknown) {
    const { q, limit } = hashtagSearchQuerySchema.parse(input);
    const friendIds = await resolveFriends(actor.id);
    return {
      items: dependencies.repository.searchHashtags(
        { viewerId: actor.id, friendIds, limit },
        q,
      ),
    };
  }
  return { searchHashtags };
}
