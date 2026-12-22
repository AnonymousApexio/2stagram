import { Router, type Request } from 'express';
import { emptyQuerySchema } from '@2stagram/shared';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import { createUserMutationLimiter } from '../middlewares/mutation-rate-limit.ts';
import type { createProfileService } from '../services/profile.ts';
import type { PublicationRuntime } from './publications.ts';

/**
 * Mounts the profile endpoints after session resolution and existing settings.
 * @param runtime - Trusted identity, origin and CSRF adapters.
 * @param service - Profile operations.
 * @returns Routes relative to the versioned API.
 */
export function createProfileRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createProfileService>,
) {
  const router = Router();
  async function identity(req: Request) {
    try {
      return await runtime.resolveIdentity(req);
    } catch (cause) {
      throw new PublicationError(
        503,
        'SECURITY_UNAVAILABLE',
        'Vérification de session indisponible.',
        { cause },
      );
    }
  }
  router.use(['/profile/me', '/users'], (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/users', async (req, res) => {
    res.json(
      service.search(requirePublicationActor(await identity(req)), req.query),
    );
  });
  router.get('/users/:username', async (req, res) => {
    res.json(await service.profile(await identity(req), req.params, req.query));
  });
  router.get('/profile/me', async (req, res) => {
    const actor = requirePublicationActor(await identity(req));
    emptyQuerySchema.parse(req.query);
    res.json(service.mine(actor));
  });
  const profileWriteLimit = createUserMutationLimiter(10 * 60 * 1000, 30);
  router.patch('/profile/me', profileWriteLimit, async (req, res) => {
    const actor = requirePublicationActor(await identity(req));
    await authorizePublicationMutation({
      origin: req.get('origin'),
      allowedOrigins: runtime.allowedOrigins,
      verifyCsrf: () => runtime.verifyCsrf(req, actor),
    });
    emptyQuerySchema.parse(req.query);
    res.json(service.update(actor, req.body));
  });
  return router;
}
