/**
 * @fileoverview Montage des routes `/api/v1/auth` avec protection CSRF
 * et limitation de débit sur la connexion et l'inscription.
 */

import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

import type { AuthController } from '../controllers/auth-controller.ts';
import { requestProtection } from '../middlewares/request-protection.ts';

/** Options de configuration du routeur d'authentification. */
export interface AuthRouterOptions {
  allowedOrigin: string;
  loginRateLimitMax?: number;
  registerRateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LOGIN_MAX = 10;
const DEFAULT_REGISTER_MAX = 5;

function createAuthRateLimiter(windowMs: number, max: number): RequestHandler {
  const retryAfterSeconds = String(Math.ceil(windowMs / 1000));
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (request, response) => {
      if (!response.getHeader('Retry-After')) {
        response.setHeader('Retry-After', retryAfterSeconds);
      }
      response.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Trop de tentatives. Réessayez plus tard.',
        details: null,
      });
    },
  });
}

/**
 * Crée le routeur Express pour `/api/v1/auth`.
 */
export function createAuthRouter(
  controller: AuthController,
  options: AuthRouterOptions,
): Router {
  const router = Router();
  const windowMs = options.rateLimitWindowMs ?? DEFAULT_WINDOW_MS;
  const loginLimiter = createAuthRateLimiter(
    windowMs,
    options.loginRateLimitMax ?? DEFAULT_LOGIN_MAX,
  );
  const registerLimiter = createAuthRateLimiter(
    windowMs,
    options.registerRateLimitMax ?? DEFAULT_REGISTER_MAX,
  );

  router.use(requestProtection({ allowedOrigin: options.allowedOrigin }));
  router.post('/register', registerLimiter, controller.register);
  router.post('/login', loginLimiter, controller.login);
  router.get('/me', controller.me);
  router.post('/logout', controller.logout);

  return router;
}
