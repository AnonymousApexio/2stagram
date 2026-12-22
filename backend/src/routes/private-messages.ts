import { messageMedia } from '../controllers/message-attachments.ts';
import { mediaGuards } from '../middlewares/media-guards.ts';
import { createUserMutationLimiter } from '../middlewares/mutation-rate-limit.ts';
import { Router, type Request } from 'express';
import {
  createConversationSchema,
  conversationCreatedSchema,
  renameConversationSchema,
  renamedConversationSchema,
  addMemberSchema,
  addedMemberSchema,
  postPathIdSchema,
  privatePageQuerySchema,
  sendMessageSchema,
  readMessagesSchema,
  unreadCountSchema,
  emptyQuerySchema,
  privateConversationParamsSchema,
  conversationPageSchema,
  messagePageSchema,
} from '@2stagram/shared';
import {
  requirePublicationActor,
  authorizePublicationMutation,
} from '../lib/publication-guards.ts';
import { PublicationError } from '../lib/publication-errors.ts';
import type { PublicationRuntime } from './publications.ts';
import type { createPrivateMessageService } from '../services/private-messages.ts';

/** Mounts private and group history, text writes and membership operations. */
export function createPrivateMessageRouter(
  runtime: PublicationRuntime,
  service: ReturnType<typeof createPrivateMessageService>,
) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  async function viewer(req: Request, write = false) {
    let actor;
    try {
      actor = await runtime.resolveIdentity(req);
    } catch (cause) {
      throw new PublicationError(
        503,
        'SECURITY_UNAVAILABLE',
        'Session indisponible.',
        { cause },
      );
    }
    const current = requirePublicationActor(actor);
    if (write)
      await authorizePublicationMutation({
        origin: req.get('origin'),
        allowedOrigins: runtime.allowedOrigins,
        verifyCsrf: () => runtime.verifyCsrf(req, current),
      });
    return Number(current.id);
  }
  router.get('/unread-count', async (req, res) => {
    const id = await viewer(req);
    emptyQuerySchema.parse(req.query);
    res.json(unreadCountSchema.parse(service.unread(id)));
  });
  router.get('/', async (req, res) => {
    const id = await viewer(req);
    res.json(
      conversationPageSchema.parse(
        service.list(id, privatePageQuerySchema.parse(req.query)),
      ),
    );
  });
  router.get('/:conversationId/messages', async (req, res) => {
    const id = await viewer(req);
    const { conversationId } = privateConversationParamsSchema.parse({
      conversationId: req.params.conversationId,
    });
    res.json(
      messagePageSchema.parse(
        service.history(
          id,
          conversationId,
          privatePageQuerySchema.parse(req.query),
        ),
      ),
    );
  });
  async function target(req: Request, write = true) {
    const actor = await viewer(req, write);
    emptyQuerySchema.parse(req.query);
    const { conversationId } = privateConversationParamsSchema.parse({
      conversationId: req.params.conversationId,
    });
    return { actor, conversationId };
  }
  const media = messageMedia(runtime, service, target);
  const guards = mediaGuards(runtime);
  const textLimit = createUserMutationLimiter(60 * 1000, 60);
  router.post(
    '/:conversationId/messages',
    (req, res, next) =>
      req.is('multipart/form-data') ? next() : textLimit(req, res, next),
    async (req, res, next) => {
      if (req.is('multipart/form-data')) return next();
      const { actor, conversationId } = await target(req);
      const body = sendMessageSchema.parse(req.body);
      res.status(201).json(service.send(actor, conversationId, body));
    },
    media.authorize,
    guards.limit(media.identity),
    guards.slot,
    media.upload,
  );
  router.get('/:conversationId/messages/:messageId/attachment', media.read);
  router.post('/:conversationId/read', async (req, res) => {
    const { actor, conversationId } = await target(req);
    if (
      req.body === undefined &&
      (Number(req.get('content-length')) > 0 || req.get('transfer-encoding'))
    )
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Corps invalide.');
    const body = readMessagesSchema.optional().parse(req.body);
    service.read(actor, conversationId, body?.lastMessageId);
    res.status(204).end();
  });
  function noBody(req: Request) {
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
  }
  router.post('/', async (req, res) => {
    const id = await viewer(req, true);
    emptyQuerySchema.parse(req.query);
    const result = service.create(id, createConversationSchema.parse(req.body));
    res
      .status(result.status)
      .json(conversationCreatedSchema.parse(result.body));
  });
  router.patch('/:conversationId', async (req, res) => {
    const { actor, conversationId } = await target(req);
    const { name } = renameConversationSchema.parse(req.body);
    res.json(
      renamedConversationSchema.parse(
        service.rename(actor, conversationId, name),
      ),
    );
  });
  router.post('/:conversationId/members', async (req, res) => {
    const { actor, conversationId } = await target(req);
    const { userId } = addMemberSchema.parse(req.body);
    res
      .status(201)
      .json(
        addedMemberSchema.parse(service.add(actor, conversationId, userId)),
      );
  });
  router.delete('/:conversationId/members/me', async (req, res) => {
    const { actor, conversationId } = await target(req);
    noBody(req);
    service.remove(actor, conversationId);
    res.status(204).end();
  });
  router.delete('/:conversationId/members/:userId', async (req, res) => {
    const { actor, conversationId } = await target(req);
    noBody(req);
    service.remove(
      actor,
      conversationId,
      postPathIdSchema.parse(req.params.userId),
    );
    res.status(204).end();
  });
  router.delete('/:conversationId/messages/:messageId', async (req, res) => {
    const { actor, conversationId } = await target(req);
    noBody(req);
    const key = service.erase(
      actor,
      conversationId,
      postPathIdSchema.parse(req.params.messageId),
    );
    if (key) await media.cleanup(key);
    res.status(204).end();
  });
  return router;
}
