/**
 * @fileoverview Mounts `/api/v1/auth` routes with CSRF protection
 * and rate limiting on login, registration and password recovery.
 */

import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

import { createResetController } from '../controllers/password-reset.ts';
import type { createPasswordReset } from '../services/password-reset.ts';
import type { AuthController } from '../controllers/auth-controller.ts';
import { requestProtection } from '../middlewares/request-protection.ts';

/** Configuration options for the authentication router. */
export interface AuthRouterOptions {
  recovery?: ReturnType<typeof createPasswordReset>;
  allowedOrigin: string | string[];
  loginRateLimitMax?: number;
  registerRateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_LOGIN_MAX = 6;
const DEFAULT_REGISTER_MAX = 3;

function createAuthRateLimiter(windowMs: number, max: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (request, response) => {
      response.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Trop de tentatives. Réessayez plus tard.',
        details: null,
      });
    },
  });
}

/**
 * Creates the Express router for `/api/v1/auth`.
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

  router.use((request, response, next) => {
    void request;
    response.set('Cache-Control', 'private, no-store');
    next();
  });
  router.use(requestProtection({ allowedOrigin: options.allowedOrigin }));
  router.post('/register', registerLimiter, controller.register);
  router.post('/login', loginLimiter, controller.login);
  const recovery = createResetController(options.recovery);
  router.post(
    '/forgot-password',
    createAuthRateLimiter(windowMs, 3),
    recovery.forgot,
  );
  router.post(
    '/reset-password',
    createAuthRateLimiter(windowMs, 6),
    recovery.reset,
  );
  router.get('/me', controller.me);
  router.post('/logout', controller.logout);

  return router;
}
