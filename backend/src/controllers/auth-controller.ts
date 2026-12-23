/**
 * @fileoverview HTTP controller for authentication: Zod validation,
 * session management and error mapping to `{ code, message, details }`.
 */

import {
  emptyQuerySchema,
  loginBodySchema,
  logoutBodySchema,
  publicUserSchema,
  registerBodySchema,
} from '@2stagram/shared';
import type { Request, RequestHandler, Response } from 'express';

import { SESSION_COOKIE_NAME } from '../lib/session-store.ts';
import {
  AuthServiceError,
  type AuthService,
} from '../services/auth-service.ts';

function sendValidationError(
  response: Response,
  issues?: readonly { path: PropertyKey[]; code: string; message: string }[],
): void {
  response.status(400).json({
    code: 'VALIDATION_ERROR',
    message: 'Données de requête invalides.',
    details: issues
      ? issues.map(({ path, code, message }) => ({ path, code, message }))
      : null,
  });
}

function handleAuthError(response: Response, error: unknown): boolean {
  if (!(error instanceof AuthServiceError)) {
    return false;
  }
  switch (error.code) {
    case 'IDENTITY_UNAVAILABLE':
      response.status(409).json({
        code: 'IDENTITY_UNAVAILABLE',
        message: error.message,
        details: null,
      });
      return true;
    case 'AUTHENTICATION_FAILED':
      response.status(401).json({
        code: 'AUTHENTICATION_FAILED',
        message: error.message,
        details: null,
      });
      return true;
  }
}

function sessionError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Session operation failed');
}

/** Rotates the session after authentication or an identity change. */
export function regenerateSession(
  request: Request,
  userId: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.regenerate((regenerateError) => {
      if (regenerateError) {
        // Regeneration allocates a new session even if removing the old one fails.
        request.session.destroy(() => reject(sessionError(regenerateError)));
        return;
      }
      request.session.userId = userId;
      request.session.createdAtMs = Date.now();
      request.session.save((saveError) => {
        if (saveError) {
          // Remove the failed session before Express writes the response headers.
          request.session.destroy(() => reject(sessionError(saveError)));
          return;
        }
        resolve();
      });
    });
  });
}

/** Clears the session after logout or anonymization. */
export function destroySession(
  request: Request,
  response: Response,
): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => {
      if (error) {
        reject(sessionError(error));
        return;
      }
      response.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      });
      resolve();
    });
  });
}

/** Express handlers for `/api/v1/auth` routes. */
export interface AuthController {
  register: RequestHandler;
  login: RequestHandler;
  me: RequestHandler;
  logout: RequestHandler;
}

/**
 * Creates the authentication controller.
 */
export function createAuthController(authService: AuthService): AuthController {
  return {
    async register(request, response, next) {
      if (!emptyQuerySchema.safeParse(request.query).success) {
        sendValidationError(response);
        return;
      }
      const parsed = registerBodySchema.safeParse(request.body);
      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }
      try {
        const created = await authService.register(parsed.data);
        await regenerateSession(request, created.id);
        response.status(201).json(publicUserSchema.parse(created));
      } catch (error) {
        if (!handleAuthError(response, error)) {
          next(error);
        }
      }
    },

    async login(request, response, next) {
      if (!emptyQuerySchema.safeParse(request.query).success) {
        sendValidationError(response);
        return;
      }
      const parsed = loginBodySchema.safeParse(request.body);
      if (!parsed.success) {
        sendValidationError(response, parsed.error.issues);
        return;
      }
      try {
        const user = await authService.login(parsed.data);
        await regenerateSession(request, user.id);
        response.status(200).json(publicUserSchema.parse(user));
      } catch (error) {
        if (!handleAuthError(response, error)) {
          next(error);
        }
      }
    },

    async me(request, response, next) {
      if (!emptyQuerySchema.safeParse(request.query).success) {
        sendValidationError(response);
        return;
      }
      const userId = request.session.userId;
      if (typeof userId !== 'number') {
        response.status(401).json({
          code: 'AUTHENTICATION_FAILED',
          message: 'Authentification requise.',
          details: null,
        });
        return;
      }
      try {
        const user = authService.getCurrentUser(userId);
        response.status(200).json(publicUserSchema.parse(user));
      } catch (error) {
        await destroySession(request, response);
        if (!handleAuthError(response, error)) {
          next(error);
        }
      }
    },

    async logout(request, response) {
      if (!emptyQuerySchema.safeParse(request.query).success) {
        sendValidationError(response);
        return;
      }
      if (!logoutBodySchema.safeParse(request.body).success) {
        sendValidationError(response);
        return;
      }
      await destroySession(request, response);
      response.status(204).end();
    },
  };
}
