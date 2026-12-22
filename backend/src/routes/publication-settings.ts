import { Router } from 'express';
import type { Request } from 'express';
import { createPublicationSettingController } from '../controllers/publication-settings.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import { createPublicationService } from '../services/publications.ts';
import type { Actor } from '../services/publication-types.ts';
import type { PublicationRuntime } from './publications.ts';

/**
 * Mounts authenticated account-wide publication setting routes.
 * @param runtime - Session, CSRF and publication persistence adapters.
 * @returns A router to mount at /api/v1/users.
 */
export function createPublicationSettingRouter(
  runtime?: PublicationRuntime,
): Router {
  const router = Router();
  router.use((request, response, next) => {
    response.set('Cache-Control', 'private, no-store');
    next();
  });
  if (!runtime) {
    router.use(() => {
      throw new PublicationError(
        503,
        'PUBLICATIONS_UNAVAILABLE',
        'Les publications attendent le raccordement de l’authentification et de la base de données.',
      );
    });
    return router;
  }
  if (
    runtime.allowedOrigins.some((origin) => new URL(origin).origin !== origin)
  )
    throw new Error('Publication origins must be explicit canonical origins.');
  const actors = new WeakMap<Request, Actor>();
  const actor = (request: Request) =>
    requirePublicationActor(actors.get(request) ?? null);
  router.use(
    ['/me/publication-settings', '/me/saved-posts', '/me/reposts'],
    async (request, response, next) => {
      let resolved: Actor | null;
      try {
        resolved = await runtime.resolveIdentity(request);
      } catch (cause) {
        throw new PublicationError(
          503,
          'SECURITY_UNAVAILABLE',
          'Vérification de session indisponible.',
          { cause },
        );
      }
      actors.set(request, requirePublicationActor(resolved));
      if (request.method === 'PATCH')
        await authorizePublicationMutation({
          origin: request.get('origin'),
          allowedOrigins: runtime.allowedOrigins,
          verifyCsrf: () => runtime.verifyCsrf(request, actor(request)),
        });
      next();
    },
  );
  const service =
    runtime.service ?? createPublicationService(runtime.dependencies);
  router.get('/me/saved-posts', (req, res) => {
    res.json(service.collection(actor(req), 'saved', req.query));
  });
  router.get('/me/reposts', (req, res) => {
    res.json(service.collection(actor(req), 'reposts', req.query));
  });
  const controller = createPublicationSettingController(service, actor);
  router
    .route('/me/publication-settings')
    .get(controller.get)
    .patch(controller.update);
  return router;
}
