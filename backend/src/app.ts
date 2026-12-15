import type Database from 'better-sqlite3';
import cors from 'cors';
import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import session from 'express-session';
import helmet from 'helmet';

import { createAuthController } from './controllers/auth-controller.ts';
import { migrateDatabase, openDatabase } from './lib/database.ts';
import {
  SqliteSessionStore,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
} from './lib/session-store.ts';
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

function sessionSettings(options: AppOptions) {
  const production = process.env.NODE_ENV === 'production';
  const port = process.env.LOCAL_WEB_PORT;
  const origin = options.allowedOrigin ?? process.env.CORS_ORIGIN;
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET;
  if (production && !sessionSecret)
    throw new Error('SESSION_SECRET is required');
  if (
    port &&
    (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  ) {
    throw new Error('Invalid LOCAL_WEB_PORT');
  }
  // Compose exposes only the loopback interface. Other deployments require TLS.
  const localHttp = !!port && !origin;
  const webPort = port || '5173';
  const localOrigins = [
    'http://127.0.0.1:' + webPort,
    'http://localhost:' + webPort,
  ];
  return {
    allowedOrigin: origin || (production && !localHttp ? [] : localOrigins),
    sessionSecret: sessionSecret ?? '2stagram-development-only',
    cookieSecure: options.cookieSecure ?? (production && !localHttp),
    behindProxy: !!port,
  };
}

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
  const { allowedOrigin, sessionSecret, cookieSecure, behindProxy } =
    sessionSettings(options);
  const database = resolveDatabase(options.database);
  const app = express();
  if (behindProxy) app.set('trust proxy', 1);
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
      name: SESSION_COOKIE_NAME,
      rolling: true,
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
