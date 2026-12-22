import type { Request, RequestHandler } from 'express';
import {
  commentVoteSchema,
  emptyQuerySchema,
  postPathIdSchema,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createPostReactions } from '../repositories/post-reactions.ts';
import type { Actor } from '../services/publication-types.ts';

/**
 * Handles GET, PUT and DELETE after publication session and CSRF guards.
 * @param reactions - Scoped post vote transactions.
 * @param actor - Identity resolved by the publication router.
 * @returns A handler exposing only global totals and the viewer's choice.
 */
export function postReactionHandler(
  reactions: ReturnType<typeof createPostReactions>,
  actor: (req: Request) => Actor,
): RequestHandler {
  return (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    emptyQuerySchema.parse(req.query);
    const viewer = Number(actor(req).id);
    const id = postPathIdSchema.parse(req.params.postId);
    if (req.method === 'PUT') {
      const { reactionType } = commentVoteSchema.parse(req.body);
      res.json(reactions.write(viewer, id, reactionType));
      return;
    }
    if (
      req.body !== undefined ||
      Number(req.get('content-length')) > 0 ||
      req.get('transfer-encoding')
    )
      throw new PublicationError(
        400,
        'VALIDATION_ERROR',
        'Aucun corps attendu.',
      );
    res.json(
      req.method === 'DELETE'
        ? reactions.write(viewer, id, null)
        : reactions.read(viewer, id),
    );
  };
}
