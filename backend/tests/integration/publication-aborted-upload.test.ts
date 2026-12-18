import express from 'express';
import { request } from 'node:http';
import { describe, expect, it } from 'vitest';
import { parsePublicationUpload } from '../../src/middlewares/publication-upload.ts';

describe('Interrupted real multipart stream', () => {
  it('should_release_parser_when_client_disconnects_during_upload', async () => {
    let notifyReady: () => void = () => {
      throw new Error('not initialized');
    };
    let notifyResult: (value: unknown) => void = () => {
      throw new Error('not initialized');
    };
    const ready = new Promise<void>((resolve) => {
      notifyReady = resolve;
    });
    const result = new Promise<unknown>((resolve) => {
      notifyResult = resolve;
    });
    const app = express();
    app.post('/upload', async (req, res) => {
      const parsing = parsePublicationUpload(req, res);
      notifyReady();
      try {
        await parsing;
        notifyResult('unexpected success');
      } catch (error) {
        notifyResult(error);
      }
      res.end();
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('missing address');
    const client = request({
      hostname: '127.0.0.1',
      port: address.port,
      path: '/upload',
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=test' },
    });
    client.on('error', () => {
      /* Disconnect is the action under test. */
    });
    try {
      client.write(
        '--test\r\nContent-Disposition: form-data; name="file"; filename="photo.png"\r\nContent-Type: image/png\r\n\r\npartial',
      );
      await ready;
      client.destroy();
      expect(await result).toMatchObject({
        status: 400,
        code: 'UPLOAD_ABORTED',
      });
    } finally {
      client.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
