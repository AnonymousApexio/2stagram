import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { PublicationError } from '../lib/publication-errors.ts';
import { createUserMutationLimiter } from './mutation-rate-limit.ts';

describe('createUserMutationLimiter', () => {
  it('should_reject_with_429_when_user_exceeds_limit', async () => {
    const app = express();
    app.use((req, res, next) => {
      void res;
      const id = req.get('x-test-user');
      if (id) req.session = { userId: Number(id) } as typeof req.session;
      next();
    });
    app.post('/action', createUserMutationLimiter(60_000, 2), (req, res) => {
      void req;
      res.status(204).end();
    });
    app.use(
      (
        error: unknown,
        req: express.Request,
        res: express.Response,
        next: express.NextFunction,
      ) => {
        void req;
        if (error instanceof PublicationError) {
          res.status(error.status).json({ code: error.code });
          return;
        }
        next(error);
      },
    );

    await request(app).post('/action').set('x-test-user', '1').expect(204);
    await request(app).post('/action').set('x-test-user', '1').expect(204);
    const blocked = await request(app)
      .post('/action')
      .set('x-test-user', '1')
      .expect(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');

    // Different user and fallback key remain independent
    await request(app).post('/action').set('x-test-user', '2').expect(204);
    await request(app).post('/action').expect(204);
  });
});
