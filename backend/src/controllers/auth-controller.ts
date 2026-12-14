/**
 * @fileoverview Contrôleur HTTP de l'authentification : validation Zod,
 * gestion des sessions et traduction des erreurs au format `{ code, message, details }`.
 */

import {
  emptyQuerySchema,
  loginBodySchema,
  logoutBodySchema,
  publicUserSchema,
  registerBodySchema,
} from '@2stagram/shared';
import type { Request, RequestHandler, Response } from 'express';

import {
  AuthServiceError,
  type AuthService,
} from '../services/auth-service.ts';

const SESSION_COOKIE_NAME = 'connect.sid';

function sendValidationError(
  response: Response,
  details: unknown = null,
): void {
  response.status(400).json({
    code: 'VALIDATION_ERROR',
    message: 'Données de requête invalides.',
    details,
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
    case 'FORBIDDEN':
      response.status(403).json({
        code: 'FORBIDDEN',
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

function regenerateSession(request: Request, userId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.regenerate((regenerateError) => {
      if (regenerateError) {
        reject(
          regenerateError instanceof Error
            ? regenerateError
            : new Error('Échec de régénération de session.'),
        );
        return;
      }
      request.session.userId = userId;
      request.session.save((saveError) => {
        if (saveError) {
          reject(
            saveError instanceof Error
              ? saveError
              : new Error('Échec de sauvegarde de session.'),
          );
          return;
        }
        resolve();
      });
    });
  });
}

function destroySession(request: Request, response: Response): Promise<void> {
  return new Promise((resolve) => {
    request.session.destroy(() => {
      response.clearCookie(SESSION_COOKIE_NAME);
      resolve();
    });
  });
}

/** Handlers Express des routes `/api/v1/auth`. */
export interface AuthController {
  register: RequestHandler;
  login: RequestHandler;
  me: RequestHandler;
  logout: RequestHandler;
}

/**
 * Crée le contrôleur d'authentification.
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
