import { createResetStore } from './repositories/password-reset.ts';
import {
  createPasswordReset,
  type SendResetEmail,
} from './services/password-reset.ts';
import { createAccountRouter } from './routes/account.ts';
import { createAccountRepository } from './repositories/account.ts';
import { createAccountService } from './services/account.ts';
import { liveUpdates } from './realtime.ts';
import { createReportRouter } from './routes/reports.ts';
import { createReportService } from './services/reports.ts';
import { createReportRepository } from './repositories/reports.ts';
import { createPrivateMessageRouter } from './routes/private-messages.ts';
import { createPrivateMessageRepository } from './repositories/private-messages.ts';
import { createPrivateMessageService } from './services/private-messages.ts';
import { createPostReactions } from './repositories/post-reactions.ts';
import { createNotificationRouter } from './routes/notifications.ts';
import { createNotificationService } from './services/notifications.ts';
import { createNotificationRepository } from './repositories/notifications.ts';
import { createFriendsRouter } from './routes/friends.ts';
import { createFriendsRepository } from './repositories/friends.ts';
import { createFriendsService } from './services/friends.ts';
import type Database from 'better-sqlite3';
import cors from 'cors';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import session from 'express-session';
import helmet from 'helmet';
import type { DestinationStream } from 'pino';
import { ZodError } from 'zod';
import { createProfileRepository } from './repositories/profile.ts';
import { createProfileService } from './services/profile.ts';
import { createProfileRouter } from './routes/profile.ts';
import { createPublicationRouter } from './routes/publications.ts';
import type { PublicationRuntime } from './routes/publications.ts';
import { createPublicationSettingRouter } from './routes/publication-settings.ts';
import { createPublicationRuntime } from './services/publication-runtime.ts';
import { createCommentRouter } from './routes/comments.ts';
import { createCommentRepository } from './repositories/comments.ts';
import {
  PublicationError,
  toPublicationErrorResponse,
} from './lib/publication-errors.ts';
import { createPublicationHttpLogger } from './lib/publication-http-logger.ts';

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

/** Options used to create the HTTP application. */
export interface AppOptions {
  sendResetEmail?: SendResetEmail;
  mediaDirectory?: string;
  startPublicationCleanup?: boolean;
  publications?: PublicationRuntime;
  logDestination?: DestinationStream;
  database?: Database.Database;
  allowedOrigin?: string;
  sessionSecret?: string;
  cookieSecure?: boolean;
  friendRequestLimitPerMinute?: number;
  loginRateLimitMax?: number;
  registerRateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const WEAK_SECRETS = new Set(['changeme', '2stagram-development-only']);

function sessionSettings(options: AppOptions) {
  const production = process.env.NODE_ENV === 'production';
  const port = process.env.LOCAL_WEB_PORT;
  const rawTrustProxy = process.env.TRUST_PROXY?.trim() || undefined;
  const origin = options.allowedOrigin ?? process.env.CORS_ORIGIN;
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET;
  if (
    production &&
    (!sessionSecret ||
      sessionSecret.length < 24 ||
      WEAK_SECRETS.has(sessionSecret))
  )
    throw new Error('SESSION_SECRET is required (24 characters minimum)');
  if (
    port &&
    (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  ) {
    throw new Error('Invalid LOCAL_WEB_PORT');
  }
  if (
    rawTrustProxy !== undefined &&
    (!/^\d+$/.test(rawTrustProxy) || Number(rawTrustProxy) > 5)
  ) {
    throw new Error('Invalid TRUST_PROXY');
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
    trustProxyHops:
      rawTrustProxy !== undefined ? Number(rawTrustProxy) : port ? 1 : 0,
  };
}

const handleError: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  next,
) => {
  if (response.headersSent) return next(error);
  if (error instanceof PublicationError || error instanceof ZodError) {
    response.err = error;
    const failure = toPublicationErrorResponse(error);
    response.status(failure.status).json(failure.body);
    return;
  }
  response.err =
    error instanceof Error ? error : new Error('Unexpected request failure.');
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
export function createApp(options: AppOptions = {}) {
  const { allowedOrigin, sessionSecret, cookieSecure, trustProxyHops } =
    sessionSettings(options);
  const database = resolveDatabase(options.database);
  const app = express();
  if (trustProxyHops > 0) app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use(
    helmet({
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: cookieSecure ? undefined : false,
    }),
  );
  app.use(
    cors({
      origin: allowedOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  const store = new SqliteSessionStore(database);
  const sessions = session({
    store,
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
  });
  app.use(sessions);
  const { observe, attachLiveUpdates } = liveUpdates(
    database,
    store,
    sessions,
    [allowedOrigin].flat(),
  );
  app.use('/api/v1', createPublicationHttpLogger(options.logDestination));
  app.use('/api/v1', observe);

  const userRepository = createUserRepository(database);
  const passwordHasher = createPasswordHasher();
  const authService = createAuthService(userRepository, passwordHasher);
  const authController = createAuthController(authService);
  app.use(
    '/api/v1/auth',
    createAuthRouter(authController, {
      recovery: options.sendResetEmail
        ? createPasswordReset(
            createResetStore(database),
            passwordHasher,
            options.sendResetEmail,
          )
        : undefined,
      allowedOrigin,
      loginRateLimitMax: options.loginRateLimitMax,
      registerRateLimitMax: options.registerRateLimitMax,
      rateLimitWindowMs: options.rateLimitWindowMs,
    }),
  );

  const publications =
    options.publications ??
    createPublicationRuntime({
      database,
      users: userRepository,
      directory: options.mediaDirectory ?? process.env.MEDIA_PATH ?? 'media',
      allowedOrigins: [allowedOrigin].flat(),
      startCleanup: options.startPublicationCleanup,
    });
  app.use(
    '/api/v1/hashtags',
    createPublicationRouter(publications, 'hashtags'),
  );
  app.use(
    '/api/v1',
    createCommentRouter(publications, createCommentRepository(database)),
  );
  app.use(
    '/api/v1/posts',
    createPublicationRouter(publications, {
      reactions: createPostReactions(database, publications.dependencies.now),
    }),
  );
  app.use('/api/v1/users', createPublicationSettingRouter(publications));
  app.use(
    '/api/v1',
    createAccountRouter(
      publications,
      createAccountService(
        createAccountRepository(database),
        passwordHasher,
        publications,
      ),
      options.mediaDirectory ?? process.env.MEDIA_PATH ?? 'media',
    ),
  );
  app.use(
    '/api/v1',
    createProfileRouter(
      publications,
      createProfileService(
        createProfileRepository(database),
        publications.dependencies,
        publications.service,
      ),
    ),
  );

  app.use(
    '/api/v1',
    createFriendsRouter(
      publications,
      createFriendsService(
        createFriendsRepository(database),
        publications.dependencies.now,
        options.friendRequestLimitPerMinute,
      ),
    ),
  );
  app.use(
    '/api/v1/notifications',
    createNotificationRouter(
      publications,
      createNotificationService(createNotificationRepository(database)),
    ),
  );
  app.use(
    '/api/v1/conversations',
    createPrivateMessageRouter(
      publications,
      createPrivateMessageService(createPrivateMessageRepository(database)),
    ),
  );
  app.use(
    '/api/v1',
    createReportRouter(
      publications,
      createReportService(
        createReportRepository(database, publications.dependencies.now),
      ),
    ),
  );
  app.use((request, response) => {
    response.status(404).json({
      code: 'NOT_FOUND',
      message: 'Ressource introuvable.',
      details: null,
    });
  });
  app.use(handleError);
  return Object.assign(app, { attachLiveUpdates });
}
