import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PublicationError } from '../lib/publication-errors.ts';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import { createPublicationController } from '../controllers/publications.ts';
import { createPublicationService } from '../services/publications.ts';
import type {
  Actor,
  PublicationDependencies,
} from '../services/publication-types.ts';

export interface PublicationRuntime {
  dependencies: PublicationDependencies;
  service?: ReturnType<typeof createPublicationService>;
  /**
   * Resolves a live identity from the real server session.
   * @param request - Request after session middleware.
   * @returns Active actor or null; rejects if session verification is
   *   unavailable.
   */
  resolveIdentity(request: Request): Promise<Actor | null>;
  /**
   * Checks the token against the same server session.
   * @param request - Mutation request containing the session-bound token.
   * @param actor - Resolved authenticated actor.
   * @returns True only for a matching token; rejects if verification fails
   *   technically.
   */
  verifyCsrf(request: Request, actor: Actor): Promise<boolean>;
  allowedOrigins: readonly string[];
}

/**
 * Mounts the approved routes with session, origin, CSRF and upload guards.
 * @param runtime - Real adapters and exact origins; absent runtime fails
 *   closed.
 * @param scope - Resource mounted after the session middleware.
 * @returns A protected router for the selected resource.
 * @throws If supplied origins are not explicit canonical origins.
 */
export function createPublicationRouter(
  runtime?: PublicationRuntime,
  scope: 'posts' | 'hashtags' = 'posts',
): Router {
  const router = Router();
  router.use((request, response, next) => {
    response.set('Cache-Control', 'private, no-cache');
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
  ) {
    throw new Error('Publication origins must be explicit canonical origins.');
  }
  const actors = new WeakMap<Request, Actor>();
  const actor = (request: Request) =>
    requirePublicationActor(actors.get(request) ?? null);
  router.use(async (request, response, next) => {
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
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
      await authorizePublicationMutation({
        origin: request.get('origin'),
        allowedOrigins: runtime.allowedOrigins,
        verifyCsrf: () => runtime.verifyCsrf(request, actor(request)),
      });
    }
    next();
  });
  const service =
    runtime.service ?? createPublicationService(runtime.dependencies);
  if (scope === 'hashtags') {
    router.get('/search', async (req, res) => {
      res.json(await service.searchHashtags(actor(req), req.query));
    });
    return router;
  }
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (request) => actor(request).id,
    handler: (request, response) =>
      response.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Trop de transferts. Réessayez plus tard.',
        details: null,
      }),
  });
  let uploads = 0;
  const slot: RequestHandler = (request, response, next) => {
    if (uploads >= 4)
      throw new PublicationError(
        503,
        'UPLOADS_BUSY',
        'Trop de transferts simultanés.',
      );
    uploads++;
    let isReleased = false;
    const release = () => {
      if (!isReleased) {
        uploads--;
        isReleased = true;
      }
    };
    response.once('finish', release);
    response.once('close', release);
    next();
  };

  const controller = createPublicationController(service, actor);
  router.route('/').get(controller.list).post(limiter, slot, controller.create);
  router
    .route('/:postId')
    .get(controller.detail)
    .patch(controller.patch)
    .delete(controller.remove);
  router
    .route('/:postId/media')
    .get(controller.media)
    .put(limiter, slot, controller.replace);
  return router;
}
