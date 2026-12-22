import type { Request, RequestHandler } from 'express';
import { pipeline } from 'node:stream/promises';
import { emptyQuerySchema, postPathIdSchema } from '@2stagram/shared';
import { inputFile, withUpload } from '../middlewares/publication-upload.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import { resolveMediaRange } from '../lib/publication-range.ts';
import { createPublicationStorageWorkflow } from '../services/publication-storage-workflow.ts';
import type { PublicationRuntime } from '../routes/publications.ts';
import type { createPrivateMessageService } from '../services/private-messages.ts';

type Scope = { actor: number; conversationId: number };
/**
 * Uses the private media store with live membership checks before and after I/O.
 * @param runtime - Session and publication storage adapters.
 * @param service - Message transactions and access guards.
 * @param target - Session, parameter and optional CSRF validation.
 * @returns Upload, download and post-commit cleanup handlers.
 */
export function messageMedia(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createPrivateMessageService>,
  target: (req: Request, write?: boolean) => Promise<Scope>,
) {
  const workflow =
    runtime.service?.mediaWorkflow ??
    createPublicationStorageWorkflow(runtime.dependencies);
  const scopes = new WeakMap<Request, Scope>();
  const authorize: RequestHandler = async (req, res, next) => {
    const scope = await target(req);
    service.authorizeUpload(scope.actor, scope.conversationId);
    scopes.set(req, scope);
    next();
  };
  function identity(req: Request) {
    return String(scopes.get(req)?.actor);
  }
  const upload: RequestHandler = async (req, res) => {
    await withUpload(req, res, async (signal) => {
      emptyQuerySchema.parse(req.body);
      const file = inputFile(req);
      if (!file)
        throw new PublicationError(400, 'FILE_REQUIRED', 'Fichier requis.');
      const stored = await workflow.store(file, signal);
      let result;
      try {
        const { actor, conversationId } = await target(req);
        signal.throwIfAborted();
        if (String(actor) !== identity(req))
          throw new PublicationError(
            401,
            'AUTHENTICATION_FAILED',
            'Session invalide.',
          );
        result = service.send(actor, conversationId, stored);
      } catch (error) {
        await workflow.compensate(stored.key);
        throw error;
      }
      workflow.release(stored.key);
      res.status(201).json(result);
    });
  };
  const read: RequestHandler = async (req, res) => {
    const { actor, conversationId } = await target(req, false);
    const messageId = postPathIdSchema.parse(req.params.messageId);
    const lookup = () => service.attachment(actor, conversationId, messageId);
    const file = lookup();
    const range = resolveMediaRange(req.get('range'), file.size);
    const stream = await runtime.dependencies.storage.open(file.key, range);
    try {
      const current = await target(req, false);
      if (current.actor !== actor || lookup().key !== file.key)
        throw new PublicationError(
          404,
          'MESSAGE_NOT_FOUND',
          'Message indisponible.',
        );
      const { start, end, isPartial } = range;
      res.status(isPartial ? 206 : 200).set({
        'Content-Type': file.mimeType,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        ...(isPartial
          ? {
              'Content-Range': 'bytes ' + start + '-' + end + '/' + file.size,
            }
          : {}),
      });
      await pipeline(stream, res);
    } finally {
      stream.destroy();
    }
  };
  return { authorize, identity, upload, read, cleanup: workflow.cleanupKey };
}
