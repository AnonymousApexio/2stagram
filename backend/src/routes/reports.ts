import { Router, type Request, type Response } from 'express';
import { PublicationError } from '../lib/publication-errors.ts';
import { createUserMutationLimiter } from '../middlewares/mutation-rate-limit.ts';
import { emptyQuerySchema, sanctionsSchema } from '@2stagram/shared';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';
import type { createReportService } from '../services/reports.ts';
import type { PublicationRuntime } from './publications.ts';

/**
 * Mounts report submission and moderation under /api/v1.
 * @param runtime - Session and origin verification.
 * @param service - Report operations.
 * @returns Protected routes with no public cache.
 */
export function createReportRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createReportService>,
) {
  const router = Router();
  async function actor(req: Request, res: Response) {
    res.set('Cache-Control', 'private, no-store');
    return requirePublicationActor(await runtime.resolveIdentity(req));
  }
  async function reviewer(req: Request, res: Response) {
    const user = await actor(req, res);
    if (user.role !== 'moderator' && user.role !== 'admin')
      throw new PublicationError(403, 'FORBIDDEN', 'Accès refusé.');
    return Number(user.id);
  }
  const reportLimit = createUserMutationLimiter(10 * 60 * 1000, 30);
  router.post('/reports', reportLimit, async (req, res) => {
    const user = await actor(req, res);
    await authorizePublicationMutation({
      origin: req.get('origin'),
      allowedOrigins: runtime.allowedOrigins,
      verifyCsrf: () => runtime.verifyCsrf(req, user),
    });
    emptyQuerySchema.parse(req.query);
    res.status(201).json(service.create(Number(user.id), req.body));
  });
  router.get('/moderation/reports', async (req, res) => {
    const id = await reviewer(req, res);
    res.json(service.list(id, req.query));
  });
  router.get('/moderation/reports/:reportId', async (req, res) => {
    const id = await reviewer(req, res);
    emptyQuerySchema.parse(req.query);
    res.json(service.detail(id, req.params.reportId));
  });
  async function mutation(req: Request, res: Response) {
    const user = await actor(req, res);
    if (user.role !== 'moderator' && user.role !== 'admin')
      throw new PublicationError(403, 'FORBIDDEN', 'Accès refusé.');
    await authorizePublicationMutation({
      origin: req.get('origin'),
      allowedOrigins: runtime.allowedOrigins,
      verifyCsrf: () => runtime.verifyCsrf(req, user),
    });
    emptyQuerySchema.parse(req.query);
    return Number(user.id);
  }
  router.post('/moderation/reports/:reportId/decision', async (req, res) => {
    service.decide(await mutation(req, res), req.params.reportId, req.body);
    res.status(204).end();
  });
  router.get('/moderation/sanctions', async (req, res) => {
    const id = await reviewer(req, res);
    res.json(sanctionsSchema.parse(service.active(id, req.query)));
  });
  router.post('/moderation/sanctions/:sanctionId/lift', async (req, res) => {
    const id = await mutation(req, res);
    emptyQuerySchema.optional().parse(req.body);
    service.lift(id, req.params.sanctionId);
    res.status(204).end();
  });
  return router;
}
