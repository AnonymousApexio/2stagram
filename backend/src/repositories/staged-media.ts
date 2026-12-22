import { mediaStaging } from '@2stagram/shared/db';
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { StoredMedia } from '../services/publication-types.ts';
/** Maps sanitized bytes to the columns shared by both media tables. */
export function mediaFields(file: StoredMedia) {
  const video = file.mimeType === 'video/mp4';
  return {
    fileFormat: video ? ('mp4' as const) : ('webp' as const),
    mediaType: video ? ('video' as const) : ('photo' as const),
    sizeBytes: file.size,
    width: file.width,
    height: file.height,
  };
}

/**
 * Consumes exactly one staged file on the same connection as the final insert.
 * @param transaction - Database inside the caller's write transaction.
 * @param filePath - Server-generated storage key.
 * @throws On missing staging, rolling back the parent operation.
 */
export function consumeStaging(
  transaction: BetterSQLite3Database,
  filePath: string,
): void {
  const result = transaction
    .delete(mediaStaging)
    .where(
      and(
        eq(mediaStaging.filePath, filePath),
        eq(mediaStaging.state, 'staged'),
      ),
    )
    .run();
  if (result.changes !== 1) throw new Error('Media staging is missing.');
}
