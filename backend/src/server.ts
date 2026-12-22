import { configuredSender } from './services/recovery-email.ts';
import pino from 'pino';
import { createApp } from './app.ts';

const LOGGER = pino();
const PORT = Number(process.env.PORT ?? 3000);
const app = createApp({
  startPublicationCleanup: true,
  sendResetEmail: configuredSender(process.env),
});
const SERVER = app.listen(PORT, process.env.HOST ?? '127.0.0.1', () => {
  LOGGER.info({ port: PORT }, 'Serveur démarré');
});

const closeLive = app.attachLiveUpdates(SERVER);

SERVER.on('error', (error) => {
  LOGGER.fatal(
    { code: 'code' in error ? error.code : 'SERVER_ERROR' },
    'Échec du démarrage',
  );
  process.exitCode = 1;
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    closeLive();
    SERVER.close((error) => {
      process.exitCode = error ? 1 : 0;
    });
    setTimeout(() => SERVER.closeAllConnections(), 5000).unref();
  });
}
