import {
  encodePostCursor,
  profilePostsQuerySchema,
  postPathIdSchema,
  notificationSchema,
} from '@2stagram/shared';
import type { createNotificationRepository } from '../repositories/notifications.ts';
import { PublicationError } from '../lib/publication-errors.ts';

/**
 * Pages visible entries without exposing private target identifiers.
 * @param store - Recipient-scoped persistence operations.
 * @returns Readers and an idempotent mark operation.
 */
export function createNotificationService(
  store: ReturnType<typeof createNotificationRepository>,
) {
  function list(viewer: number, input: unknown) {
    const query = profilePostsQuerySchema.parse(input);
    const rows = store.list(viewer, query);
    const items = rows
      .slice(0, query.limit)
      .map(({ conversationId, ...row }) =>
        notificationSchema.parse(
          row.type === 'message' && conversationId
            ? { ...row, conversationId }
            : row,
        ),
      );
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodePostCursor({ at: last.createdAt, id: last.id })
          : null,
    };
  }
  function mark(viewer: number, input: unknown) {
    if (!store.mark(viewer, postPathIdSchema.parse(input)))
      throw new PublicationError(
        404,
        'NOTIFICATION_NOT_FOUND',
        'Notification introuvable.',
      );
  }
  return { list, mark, unread: store.unread };
}
