import { Router, type RequestHandler } from 'express';
import {
  emptyQuerySchema,
  postPathIdSchema,
  newCommentSchema,
  editCommentSchema,
  threadQuerySchema,
  commentVoteSchema,
  idempotencyKeySchema,
} from '@2stagram/shared';
import type { PublicationRuntime } from './publications.ts';
import type { Actor } from '../services/publication-types.ts';
import type { createCommentRepository } from '../repositories/comments.ts';
import {
  authorizePublicationMutation,
  requirePublicationActor,
} from '../lib/publication-guards.ts';

/** Require the same session and mutation checks as the original publication. */
export function createCommentRouter(
  runtime: PublicationRuntime,
  store: ReturnType<typeof createCommentRepository>,
) {
  const router = Router();
  const thread = '/posts/:postId/comments';
  const item = '/comments/:commentId';
  const reaction = item + '/reaction';
  const actors = new WeakMap<object, Actor>();
  const guard: RequestHandler = async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const actor = requirePublicationActor(await runtime.resolveIdentity(req));
    if (!['GET', 'HEAD'].includes(req.method)) {
      await authorizePublicationMutation({
        origin: req.get('origin'),
        allowedOrigins: runtime.allowedOrigins,
        verifyCsrf: () => runtime.verifyCsrf(req, actor),
      });
      emptyQuerySchema.parse(req.query);
      if (req.method === 'DELETE') emptyQuerySchema.optional().parse(req.body);
    }
    actors.set(req, actor);
    next();
  };
  const actor = (req: object) =>
    requirePublicationActor(actors.get(req) ?? null);
  const id = (value: unknown) => postPathIdSchema.parse(value);
  router.get(thread, guard, (req, res) => {
    res.json(
      store.list(
        actor(req),
        id(req.params.postId),
        threadQuerySchema.parse(req.query),
      ),
    );
  });
  router.post(thread, guard, (req, res) => {
    const result = store.create(
      actor(req),
      id(req.params.postId),
      newCommentSchema.parse(req.body),
      idempotencyKeySchema.parse(req.get('Idempotency-Key')),
    );
    res.status(result.status).json(result.body);
  });
  router.patch(item, guard, (req, res) => {
    res.json(
      store.edit(
        actor(req),
        id(req.params.commentId),
        editCommentSchema.parse(req.body).content,
      ),
    );
  });
  router.delete(item, guard, (req, res) => {
    store.remove(actor(req), id(req.params.commentId));
    res.status(204).end();
  });
  router.put(reaction, guard, (req, res) => {
    res.json(
      store.react(
        actor(req),
        id(req.params.commentId),
        commentVoteSchema.parse(req.body).reactionType,
      ),
    );
  });
  router.delete(reaction, guard, (req, res) => {
    res.json(store.react(actor(req), id(req.params.commentId), null));
  });
  return router;
}
