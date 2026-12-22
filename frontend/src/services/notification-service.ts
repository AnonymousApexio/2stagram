import { notificationPageSchema, unreadCountSchema } from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';

/** Reads one page in server order, passing the cursor through unchanged. */
export function listNotifications(cursor: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  return apiRequest('/notifications?' + params, {
    schema: notificationPageSchema,
  });
}

/** Reads the session recipient's total across all visible pages. */
export function getUnreadCount() {
  return apiRequest('/notifications/unread-count', {
    schema: unreadCountSchema,
  });
}

/** Marks one notification as read without transmitting a recipient or body.
 * @throws ApiError on failure or an unexpected response payload.
 */
export async function markNotificationRead(id: number) {
  const result = await apiRequest<unknown>('/notifications/' + id + '/read', {
    method: 'PATCH',
  });
  if (result !== undefined)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Lecture non confirmée.');
}
