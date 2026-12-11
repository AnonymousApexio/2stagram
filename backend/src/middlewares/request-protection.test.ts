/**
 * @fileoverview Tests unitaires des protections des requêtes d'authentification.
 *
 * Règles : sur les méthodes qui modifient des données, l'en-tête `Origin` doit
 * correspondre strictement à l'origine autorisée et l'en-tête
 * `X-CSRF-Protection: 1` doit être présent (403 CSRF_REJECTED sinon). Un corps
 * présent doit être en application/json ou en multipart/form-data
 * (415 UNSUPPORTED_MEDIA_TYPE sinon).
 * Les méthodes de lecture ne sont pas concernées.
 */

import express from 'express';
import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { requestProtection } from './request-protection.ts';

const ALLOWED_ORIGIN = 'https://2stagram.test';

type MutatingMethod = 'post' | 'put' | 'patch' | 'delete';
type SafeMethod = 'get' | 'head' | 'options';

const MUTATING_METHODS: MutatingMethod[] = ['post', 'put', 'patch', 'delete'];
const SAFE_METHODS: SafeMethod[] = ['get', 'head', 'options'];

function buildApp(): Express {
  const app = express();
  app.use(requestProtection({ allowedOrigin: ALLOWED_ORIGIN }));
  app.use(express.json({ limit: '100kb' }));
  app.all('/ping', (incoming, response) => {
    response.status(204).end();
  });
  return app;
}

/** Envoie une requête sur /ping avec la méthode donnée. */
function send(app: Express, method: MutatingMethod | SafeMethod): request.Test {
  const agent = request(app);
  switch (method) {
    case 'post':
      return agent.post('/ping');
    case 'put':
      return agent.put('/ping');
    case 'patch':
      return agent.patch('/ping');
    case 'delete':
      return agent.delete('/ping');
    case 'get':
      return agent.get('/ping');
    case 'head':
      return agent.head('/ping');
    case 'options':
      return agent.options('/ping');
  }
}

function protectedPost(app: Express): request.Test {
  return send(app, 'post')
    .set('Origin', ALLOWED_ORIGIN)
    .set('X-CSRF-Protection', '1');
}

function expectCsrfRejected(response: request.Response): void {
  expect(response.status).toBe(403);
  expect(response.body).toMatchObject({
    code: 'CSRF_REJECTED',
    details: null,
  });
}

describe('requestProtection', () => {
  describe('valid requests', () => {
    it('should_allow_post_when_origin_header_and_json_body_are_valid', async () => {
      const response = await protectedPost(buildApp()).send({ hello: 'world' });
      expect(response.status).toBe(204);
    });

    it('should_allow_post_when_body_is_absent', async () => {
      const response = await protectedPost(buildApp());
      expect(response.status).toBe(204);
    });

    it.each(SAFE_METHODS)(
      'should_not_require_csrf_headers_when_method_is_%s',
      async (method) => {
        const response = await send(buildApp(), method);
        expect(response.status).toBe(204);
      },
    );
  });

  describe('origin', () => {
    it.each(MUTATING_METHODS)(
      'should_return_403_csrf_rejected_when_%s_has_no_origin',
      async (method) => {
        const response = await send(buildApp(), method).set(
          'X-CSRF-Protection',
          '1',
        );
        expectCsrfRejected(response);
      },
    );

    it.each([
      ['another host', 'https://evil.example'],
      ['http instead of https', 'http://2stagram.test'],
      ['another port', 'https://2stagram.test:8443'],
      ['a subdomain', 'https://sub.2stagram.test'],
      ['a suffixed host', 'https://2stagram.test.evil.example'],
      ['a trailing slash', 'https://2stagram.test/'],
      ['null', 'null'],
    ])(
      'should_return_403_csrf_rejected_when_origin_is_%s',
      async (label, origin) => {
        const response = await send(buildApp(), 'post')
          .set('Origin', origin)
          .set('X-CSRF-Protection', '1')
          .send({});
        expectCsrfRejected(response);
      },
    );
  });

  describe('custom header', () => {
    it.each(MUTATING_METHODS)(
      'should_return_403_csrf_rejected_when_%s_has_no_csrf_header',
      async (method) => {
        const response = await send(buildApp(), method).set(
          'Origin',
          ALLOWED_ORIGIN,
        );
        expectCsrfRejected(response);
      },
    );

    it.each(['0', 'true', '2', ''])(
      'should_return_403_csrf_rejected_when_csrf_header_is_%j',
      async (value) => {
        const response = await send(buildApp(), 'post')
          .set('Origin', ALLOWED_ORIGIN)
          .set('X-CSRF-Protection', value)
          .send({});
        expectCsrfRejected(response);
      },
    );
  });

  describe('content type', () => {
    it('should_allow_post_when_body_is_a_multipart_file_upload', async () => {
      const response = await protectedPost(buildApp())
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .send(
          '--x\r\nContent-Disposition: form-data; name="caption"\r\n\r\nok\r\n--x--',
        );
      expect(response.status).toBe(204);
    });

    it.each(['text/plain', 'application/x-www-form-urlencoded'])(
      'should_return_415_unsupported_media_type_when_content_type_is_%s',
      async (contentType) => {
        const response = await protectedPost(buildApp())
          .set('Content-Type', contentType)
          .send('a=1');
        expect(response.status).toBe(415);
        expect(response.body).toMatchObject({
          code: 'UNSUPPORTED_MEDIA_TYPE',
          details: null,
        });
      },
    );

    it('should_check_csrf_before_content_type_when_both_are_invalid', async () => {
      const response = await send(buildApp(), 'post')
        .set('Origin', 'https://evil.example')
        .set('X-CSRF-Protection', '1')
        .set('Content-Type', 'text/plain')
        .send('x');
      expectCsrfRejected(response);
    });
  });
});
