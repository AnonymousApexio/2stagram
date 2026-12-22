import multer from 'multer';
import type { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import {
  MAX_AVATAR_BYTES,
  MAX_MEDIA_BYTES,
  MAX_MULTIPART_BYTES,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';

const parser = multer({
  storage: multer.memoryStorage(),
  limits: {
    // Busboy signals the limit at equality. Enforce the inclusive bound below.
    fileSize: MAX_MEDIA_BYTES + 1,
    files: 1,
    fields: 3,
    parts: 4,
    fieldSize: 16_384,
    fieldNameSize: 64,
  },
}).single('file');
const avatarParser = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AVATAR_BYTES + 1,
    files: 1,
    fields: 0,
    parts: 2,
    fieldNameSize: 64,
  },
}).single('avatar');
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
  field: 'file' | 'avatar' = 'file',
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
    const parse = field === 'avatar' ? avatarParser : parser;
    parse(request, response, (error?: unknown) => {
      stop();
      if (
        request.file &&
        request.file.size >
          (field === 'avatar' ? MAX_AVATAR_BYTES : MAX_MEDIA_BYTES)
      )
        reject(
          field === 'avatar'
            ? new PublicationError(
                413,
                'FILE_TOO_LARGE',
                'Photo trop volumineuse.',
              )
            : tooLarge(),
        );
      else if (
        error &&
        field === 'avatar' &&
        error instanceof multer.MulterError
      )
        reject(
          error.code === 'LIMIT_FILE_SIZE'
            ? new PublicationError(
                413,
                'FILE_TOO_LARGE',
                'Photo trop volumineuse.',
              )
            : new PublicationError(
                400,
                'VALIDATION_ERROR',
                'Formulaire photo invalide.',
              ),
        );
      else if (error) reject(uploadError(error));
      else resolve();
    });
  });
}

/** Projects a single uploaded file without forwarding the full request. */
export function inputFile(request: Request) {
  return request.file
    ? {
        buffer: request.file.buffer,
        originalName: request.file.originalname,
        claimedMimeType: request.file.mimetype,
      }
    : undefined;
}

/** Parses multipart data and propagates disconnects through storage completion. */
export async function withUpload(
  request: Request,
  response: Response,
  operation: (signal: AbortSignal) => Promise<void>,
  field?: 'file' | 'avatar',
) {
  const controller = new AbortController();
  const cancel = () => {
    if (!response.writableFinished) controller.abort();
  };
  response.once('close', cancel);
  try {
    await parsePublicationUpload(request, response, field);
    controller.signal.throwIfAborted();
    await operation(controller.signal);
  } finally {
    response.off('close', cancel);
  }
}
