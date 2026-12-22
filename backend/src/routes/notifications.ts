import { Router, type Request } from 'express';
import { PublicationError } from '../lib/publication-errors.ts';
import { emptyQuerySchema } from '@2stagram/shared';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import type { createNotificationService } from '../services/notifications.ts';
import type { PublicationRuntime } from './publications.ts';

/**
 * Mounts private inbox operations under /api/v1/notifications.
 * @param runtime - Server-side session and CSRF adapters.
 * @param service - Notification operations.
 * @returns Session-protected router.
 */
export function createNotificationRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createNotificationService>,
) {
  const router = Router();
  async function identity(req: Request) {
    return requirePublicationActor(await runtime.resolveIdentity(req));
  }
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/', async (req, res) => {
    const actor = await identity(req);
    res.json(service.list(Number(actor.id), req.query));
  });
  router.get('/unread-count', async (req, res) => {
    const actor = await identity(req);
    emptyQuerySchema.parse(req.query);
    res.json(service.unread(Number(actor.id)));
  });
  router.patch('/:notificationId/read', async (req, res) => {
    const actor = await identity(req);
    await authorizePublicationMutation({
      origin: req.get('origin'),
      allowedOrigins: runtime.allowedOrigins,
      verifyCsrf: () => runtime.verifyCsrf(req, actor),
    });
    emptyQuerySchema.parse(req.query);
    if (
      req.body === undefined &&
      (Number(req.get('content-length')) > 0 || req.get('transfer-encoding'))
    )
      throw new PublicationError(
        400,
        'VALIDATION_ERROR',
        'Corps de requête invalide.',
      );
    emptyQuerySchema.optional().parse(req.body);
    service.mark(Number(actor.id), req.params.notificationId);
    res.status(204).end();
  });
  return router;
}
