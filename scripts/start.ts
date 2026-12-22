import { demoMailbox } from './demo-mail.ts';
import { configuredSender } from '../backend/src/services/recovery-email.ts';
/**
 * Single-process entry point for the local assessment bundle.
 * The existing production API and Compose services keep their own entry points.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import express from 'express';
import { createApp } from '../backend/src/app.ts';
import { migrateDatabase, openDatabase } from '../backend/src/lib/database.ts';

const port = Number(process.env.DEMO_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('DEMO_PORT doit être compris entre 1024 et 65535.');
const host = process.env.DEMO_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1';
const origin = 'http://127.0.0.1:' + port;
const data = resolve('data');
const dist = resolve('frontend/dist');
const mediaDirectory = join(data, 'media');
mkdirSync(mediaDirectory, { recursive: true });
const db = openDatabase(join(data, '2stagram.sqlite'));
migrateDatabase(db);
const isDevelopment =
  !process.env.NODE_ENV || process.env.NODE_ENV === 'development';
const row = db.prepare('select count(*) as total from users').get();
if (
  isDevelopment &&
  process.env.DEMO_DATA !== '0' &&
  row &&
  typeof row === 'object' &&
  'total' in row &&
  row.total === 0
) {
  const { seedDevelopment } = await import('../backend/src/db/seed.ts');
  const { hash, argon2id } = await import('argon2');
  await seedDevelopment(db, {
    environment: 'development',
    mediaDirectory,
    passwordHash: await hash('motdepasse-dev-2stagram', {
      type: argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    }),
  });
}
const site = express();
site.disable('x-powered-by');
site.use((req, res, next) => {
  if (
    req.headers.host !== '127.0.0.1:' + port &&
    req.headers.host !== 'localhost:' + port
  ) {
    res.sendStatus(403);
    return;
  }
  if (req.headers.host === 'localhost:' + port) {
    res.redirect(307, origin + '/');
    return;
  }
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  next();
});
site.use(express.static(dist));
site.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
  res.sendFile(join(dist, 'index.html'));
});
const delivery = configuredSender(process.env);
const mailbox =
  !delivery && isDevelopment && process.env.DEMO_MAIL !== '0'
    ? await demoMailbox(data, origin)
    : undefined;
const api = createApp({
  sendResetEmail: delivery ?? mailbox?.send,
  database: db,
  mediaDirectory,
  allowedOrigin: origin,
  sessionSecret: randomBytes(48).toString('base64url'),
  cookieSecure: false,
  startPublicationCleanup: true,
});
site.use(api);
const server = createServer(site);
const closeLive = api.attachLiveUpdates(server);
server.once('error', () => {
  console.error(
    'Démarrage impossible. Vérifiez le port ' +
      port +
      ' ou choisissez un autre DEMO_PORT.',
  );
  process.exitCode = 1;
});
server.listen(port, host, () => console.log('2stagram prêt. Ouvrez ' + origin));
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    mailbox?.close();
    closeLive();
    server.close(() => db.close());
    server.closeAllConnections();
  });
