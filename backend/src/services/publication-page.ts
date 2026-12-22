import { encodePostCursor } from '@2stagram/shared';
import { serializePost } from './publication-access.ts';
import type { FeedRecord } from './publication-types.ts';

/**
 * Trims the lookahead record and encodes the last returned position.
 * @param rows - Records ordered by the repository.
 * @param limit - Validated page size.
 * @returns Items with a continuation cursor when another record exists.
 */
export function buildPage<T extends { id: string | number; createdAt: string }>(
  rows: T[],
  limit: number,
) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? encodePostCursor({ at: last.createdAt, id: last.id })
        : null,
  };
}

/**
 * Serializes a visible post page for the feed and public profiles.
 * @param rows - Filtered posts with an optional lookahead record.
 * @param limit - Requested page size.
 * @returns Public posts with the feed cursor.
 */
export function postPage(rows: FeedRecord[], limit: number) {
  const page = buildPage(rows, limit);
  return {
    items: page.items.map((row) =>
      'frame' in row ? row.frame : serializePost(row),
    ),
    nextCursor: page.nextCursor,
  };
}
