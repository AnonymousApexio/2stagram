import type { MessageAttachment } from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
/**
 * Projects sanitized media metadata without filesystem information.
 * @param conversationId - Authorized conversation.
 * @param messageId - Message owning the attachment.
 * @param file - Persisted file format and sanitized byte length.
 * @returns The authenticated API path and safe metadata.
 */
export function attachmentView(
  conversationId: number,
  messageId: number,
  file: { format: string; size: number },
): MessageAttachment {
  if (file.format !== 'webp' && file.format !== 'mp4')
    throw new PublicationError(404, 'MESSAGE_NOT_FOUND', 'Média indisponible.');
  return {
    url:
      '/api/v1/conversations/' +
      conversationId +
      '/messages/' +
      messageId +
      '/attachment',
    size: file.size,
    mimeType: file.format === 'mp4' ? 'video/mp4' : 'image/webp',
  };
}
