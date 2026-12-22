import { Router, type Request, type RequestHandler } from 'express';
import {
  emptyQuerySchema,
  friendParamsSchema,
  sendFriendRequestSchema,
  postPathIdSchema,
} from '@2stagram/shared';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createFriendsService } from '../services/friends.ts';
import type { PublicationRuntime } from './publications.ts';

/**
 * Applies live session and mutation guards to relationship routes.
 * @param runtime - Trusted session and origin adapters.
 * @param service - Transactional relationship operations.
 * @returns Router relative to /api/v1.
 */
export function createFriendsRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createFriendsService>,
) {
  const router = Router();
  const identities = new WeakMap<Request, number>();
  const id = (req: Request) => postPathIdSchema.parse(identities.get(req));
  router.use(['/friends', '/blocks'], async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    let identity;
    try {
      identity = await runtime.resolveIdentity(req);
    } catch (cause) {
      throw new PublicationError(
        503,
        'SECURITY_UNAVAILABLE',
        'Vérification de session indisponible.',
        { cause },
      );
    }
    const actor = requirePublicationActor(identity);
    identities.set(req, Number(actor.id));
    if (req.method === 'POST' || req.method === 'DELETE') {
      await authorizePublicationMutation({
        origin: req.get('origin'),
        allowedOrigins: runtime.allowedOrigins,
        verifyCsrf: () => runtime.verifyCsrf(req, actor),
      });
      emptyQuerySchema.parse(req.query);
    }
    next();
  });
  function change(
    action: Parameters<typeof service.change>[2],
  ): RequestHandler {
    return (req, res) => {
      emptyQuerySchema.optional().parse(req.body);
      const { userId } = friendParamsSchema.parse(req.params);
      const result = service.change(id(req), userId, action);
      if (result) res.json(result);
      else res.status(204).end();
    };
  }
  router.get('/friends', (req, res) => {
    res.json(service.list(id(req), 'friends', req.query));
  });
  router.get('/blocks', (req, res) => {
    res.json(service.list(id(req), 'blocks', req.query));
  });
  router.get('/friends/requests', (req, res) => {
    res.json(service.requests(id(req), req.query));
  });
  router.post('/friends/requests', (req, res) => {
    const { recipientId } = sendFriendRequestSchema.parse(req.body);
    try {
      res.status(201).json(service.send(id(req), recipientId));
    } catch (error) {
      if (error instanceof PublicationError && error.status === 429)
        res.set('Retry-After', '60');
      throw error;
    }
  });
  router.post('/friends/requests/:userId/accept', change('accept'));
  router.post('/friends/requests/:userId/decline', change('decline'));
  router.delete('/friends/requests/:userId', change('cancel'));
  router.delete('/friends/:userId', change('remove'));
  router.post('/blocks/:userId', change('block'));
  router.delete('/blocks/:userId', change('unblock'));
  return router;
}
