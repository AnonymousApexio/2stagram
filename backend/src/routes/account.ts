import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { emptyQuerySchema, usernameSchema } from '@2stagram/shared';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import {
  regenerateSession,
  destroySession,
} from '../controllers/auth-controller.ts';
import { inputFile, withUpload } from '../middlewares/publication-upload.ts';
import { mediaGuards } from '../middlewares/media-guards.ts';
import { readAvatar } from '../repositories/avatar.ts';
import type { createAccountService } from '../services/account.ts';
import type { PublicationRuntime } from './publications.ts';

/** Mounts owner-only changes and an avatar reader with profile visibility. */
export function createAccountRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createAccountService>,
  directory: string,
) {
  const router = Router();
  const owner = (req: Request) => ({
    id: Number(req.session.userId),
    sid: req.sessionID,
  });
  const guard: RequestHandler = async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const actor = requirePublicationActor(await runtime.resolveIdentity(req));
    await authorizePublicationMutation({
      origin: req.get('origin'),
      allowedOrigins: runtime.allowedOrigins,
      verifyCsrf: () => runtime.verifyCsrf(req, actor),
    });
    emptyQuerySchema.parse(req.query);
    next();
  };
  const accountLimit = () =>
    rateLimit({
      windowMs: 600000,
      limit: 6,
      keyGenerator: (req) => String(owner(req).id),
      handler: () => {
        throw new PublicationError(429, 'RATE_LIMITED', 'Réessayez plus tard.');
      },
    });
  const credentialsLimit = accountLimit();
  const limit = accountLimit();
  router.patch(
    '/profile/credentials',
    guard,
    credentialsLimit,
    async (req, res) => {
      const user = owner(req);
      const data = service.credentials(user, req.body);
      await regenerateSession(req, user.id);
      res.json(data);
    },
  );
  router.post('/profile/change-password', guard, limit, async (req, res) => {
    const user = owner(req);
    await service.change(user, req.body);
    await regenerateSession(req, user.id);
    res.status(204).end();
  });
  router.delete('/profile', guard, limit, async (req, res) => {
    await service.remove(owner(req), req.body);
    await destroySession(req, res);
    res.status(204).end();
  });
  const guards = mediaGuards(runtime);
  router.post(
    '/profile/avatar',
    guard,
    guards.limit((req) => String(owner(req).id)),
    guards.slot,
    async (req, res) => {
      await withUpload(
        req,
        res,
        async (signal) => {
          emptyQuerySchema.parse(req.body);
          res.json(await service.upload(owner(req), inputFile(req), signal));
        },
        'avatar',
      );
    },
  );
  router.delete('/profile/avatar', guard, async (req, res) => {
    if (
      req.body !== undefined ||
      Number(req.get('content-length')) > 0 ||
      req.get('transfer-encoding')
    )
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Corps inattendu.');
    await service.clear(owner(req));
    res.status(204).end();
  });
  router.get('/users/:username/avatar', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    emptyQuerySchema.parse(req.query);
    const username = usernameSchema.parse(req.params.username);
    const lookup = async () => {
      const actor = await runtime.resolveIdentity(req);
      return service.avatar(username, actor ? Number(actor.id) : null);
    };
    const key = await lookup();
    const data = key && (await readAvatar(directory, key));
    if (!data || (await lookup()) !== key)
      throw new PublicationError(404, 'USER_NOT_FOUND', 'Compte inexistant');
    res.type('image/webp').send(data);
  });
  return router;
}
