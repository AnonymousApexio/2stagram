import { randomUUID } from 'node:crypto';
import pino from 'pino';
import type { DestinationStream } from 'pino';
import { pinoHttp } from 'pino-http';
import { describePublicationFailure } from './publication-diagnostics.ts';

/**
 * Logs request completion with private correlation IDs and filtered error causes.
 * @param destination - Optional Pino sink; defaults to standard output, silent in tests.
 * @returns HTTP middleware using info for success, warn for 4xx and error for failures.
 * @throws If the supplied Pino destination is invalid.
 */
export function createPublicationHttpLogger(destination?: DestinationStream) {
  const options = {
    level: destination || process.env.NODE_ENV !== 'test' ? 'info' : 'silent',
    redact: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-csrf-protection"]',
      'res.headers["set-cookie"]',
    ],
  };
  const logger = destination ? pino(options, destination) : pino(options);
  return pinoHttp({
    logger,
    genReqId: () => randomUUID(),
    wrapSerializers: false,
    customLogLevel: (request, response, error) =>
      error || response.statusCode >= 500
        ? 'error'
        : response.statusCode >= 400
          ? 'warn'
          : 'info',
    serializers: {
      err: describePublicationFailure,
      req: (request: { id?: unknown; method?: string }) => ({
        id: request.id,
        method: request.method,
      }),
      res: (response: { statusCode?: number }) => ({
        statusCode: response.statusCode,
      }),
    },
  });
}
