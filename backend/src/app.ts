import type Database from 'better-sqlite3';
import cors from 'cors';
import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import session from 'express-session';
import helmet from 'helmet';

import { createAuthController } from './controllers/auth-controller.ts';
import { migrateDatabase, openDatabase } from './lib/database.ts';
import { SqliteSessionStore } from './lib/session-store.ts';
import { createUserRepository } from './repositories/user-repository.ts';
import { createAuthRouter } from './routes/auth-routes.ts';
import { createAuthService } from './services/auth-service.ts';
import { createPasswordHasher } from './services/password-hasher.ts';

/** Options de création de l'application HTTP. */
export interface AppOptions {
  database?: Database.Database;
  allowedOrigin?: string;
  sessionSecret?: string;
  cookieSecure?: boolean;
  loginRateLimitMax?: number;
  registerRateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const handleError: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) return next(error);
  const type = error instanceof Error && 'type' in error ? error.type : '';
  let failure = {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'Erreur interne.',
  };
  if (type === 'entity.parse.failed') {
    failure = {
      status: 400,
      code: 'INVALID_JSON',
      message: 'Corps JSON invalide.',
    };
  } else if (type === 'entity.too.large') {
    failure = {
      status: 413,
      code: 'BODY_TOO_LARGE',
      message: 'Corps trop volumineux.',
    };
  } else if (
    type === 'charset.unsupported' ||
    type === 'encoding.unsupported'
  ) {
    failure = {
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Format de requête non pris en charge.',
    };
  } else if (
    error instanceof Error &&
    'status' in error &&
    error.status === 400
  ) {
    failure = {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Corps de requête invalide.',
    };
  }
  response.status(failure.status).json({
    code: failure.code,
    message: failure.message,
    details: null,
  });
};

function resolveDatabase(provided?: Database.Database): Database.Database {
  if (provided) return provided;
  const database = openDatabase(process.env.DATABASE_PATH ?? ':memory:');
  migrateDatabase(database);
  return database;
}

/**
 * Creates the HTTP entry point and mounts the `/api/v1/auth` routes.
 * @param options Optional database and security overrides for tests or server boot.
 * @returns An application independent from its listening port for testing.
 */
export function createApp(options: AppOptions = {}): Express {
  const database = resolveDatabase(options.database);
  const allowedOrigin =
    options.allowedOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173';
  const sessionSecret =
    options.sessionSecret ??
    process.env.SESSION_SECRET ??
    '2stagram-dev-session-secret-change-in-prod';
  const cookieSecure =
    options.cookieSecure ?? process.env.NODE_ENV === 'production';

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(
    session({
      store: new SqliteSessionStore(database),
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: cookieSecure,
        maxAge: SESSION_MAX_AGE_MS,
      },
    }),
  );

  const userRepository = createUserRepository(database);
  const passwordHasher = createPasswordHasher();
  const authService = createAuthService(userRepository, passwordHasher);
  const authController = createAuthController(authService);
  app.use(
    '/api/v1/auth',
    createAuthRouter(authController, {
      allowedOrigin,
      loginRateLimitMax: options.loginRateLimitMax,
      registerRateLimitMax: options.registerRateLimitMax,
      rateLimitWindowMs: options.rateLimitWindowMs,
    }),
  );

  app.use((request, response) => {
    response.status(404).json({
      code: 'NOT_FOUND',
      message: 'Ressource introuvable.',
      details: null,
    });
  });
  app.use(handleError);
  return app;
}
