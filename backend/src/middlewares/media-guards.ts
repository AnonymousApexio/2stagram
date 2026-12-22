import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { PublicationError } from '../lib/publication-errors.ts';
function createGuards() {
  const identities = new WeakMap<Request, string>();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (request) => String(identities.get(request)),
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

  function limit(identity: (request: Request) => string): RequestHandler {
    return (req, res, next) => {
      identities.set(req, identity(req));
      return limiter(req, res, next);
    };
  }
  return { limit, slot };
}
const guards = new WeakMap<object, ReturnType<typeof createGuards>>();
/**
 * Shares upload limits across publication and message routers.
 * @param runtime - Application-scoped runtime shared by both routers.
 * @returns Per-member and concurrency guards.
 */
export function mediaGuards(runtime: object) {
  let value = guards.get(runtime);
  if (!value) {
    value = createGuards();
    guards.set(runtime, value);
  }
  return value;
}
