import multer from 'multer';
import type { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { MAX_MEDIA_BYTES, MAX_MULTIPART_BYTES } from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';

const parser = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_BYTES,
    files: 1,
    fields: 3,
    parts: 4,
    fieldSize: 16_384,
    fieldNameSize: 64,
  },
}).single('file');
const tooLarge = () =>
  new PublicationError(413, 'BODY_TOO_LARGE', 'Requête trop volumineuse.');
function uploadError(error: unknown): Error {
  if (error instanceof multer.MulterError)
    return new PublicationError(
      error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
      error.code,
      'Fichier ou formulaire invalide.',
    );
  return error instanceof PublicationError
    ? error
    : new PublicationError(
        400,
        'INVALID_MULTIPART',
        'Formulaire multipart invalide.',
      );
}

/**
 * Monitors streaming bytes, aborts and the multipart transfer deadline.
 * @param stream - Incoming upload stream.
 * @param onFailure - Receiver for timeout, oversized-body or interruption
 *   errors.
 * @returns An idempotent disposer that removes listeners and cancels the
 *   timer.
 */
export function monitorPublicationUpload(
  stream: Readable,
  onFailure: (error: unknown) => void,
): () => void {
  let bytes = 0;
  let isFinished = false;
  const timer = setTimeout(
    () =>
      fail(new PublicationError(408, 'UPLOAD_TIMEOUT', 'Transfert trop lent.')),
    120_000,
  ).unref();
  function stop(): void {
    if (isFinished) return;
    isFinished = true;
    clearTimeout(timer);
    stream.off('data', count);
    stream.off('aborted', aborted);
    stream.off('error', fail);
  }
  function fail(error: unknown): void {
    stop();
    stream.unpipe();
    stream.resume();
    onFailure(error);
  }
  function count(chunk: Buffer): void {
    bytes += chunk.length;
    if (bytes > MAX_MULTIPART_BYTES) fail(tooLarge());
  }
  function aborted(): void {
    fail(new PublicationError(400, 'UPLOAD_ABORTED', 'Transfert interrompu.'));
  }
  stream.on('data', count);
  stream.once('aborted', aborted);
  stream.once('error', fail);
  return stop;
}

/**
 * Parses one bounded multipart upload, including chunked bodies.
 * @param request - Authenticated request; valid file and fields are
 *   attached by multer.
 * @param response - Response passed to the multipart middleware.
 * @returns Resolves when parsing completes.
 * @throws PublicationError for invalid format, excess size, timeout or
 *   interruption.
 */
export async function parsePublicationUpload(
  request: Request,
  response: Response,
): Promise<void> {
  if (!request.is('multipart/form-data'))
    throw new PublicationError(
      415,
      'MULTIPART_REQUIRED',
      'Un formulaire multipart est requis.',
    );
  if (Number(request.get('content-length')) > MAX_MULTIPART_BYTES)
    throw tooLarge();
  await new Promise<void>((resolve, reject) => {
    const stop = monitorPublicationUpload(request, (error) =>
      reject(uploadError(error)),
    );
    parser(request, response, (error?: unknown) => {
      stop();
      if (error) reject(uploadError(error));
      else resolve();
    });
  });
}
