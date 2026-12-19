import { hashtagNameSchema } from '@2stagram/shared';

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
