import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parsePublicationUpload } from '../middlewares/publication-upload.ts';
import type { createPublicationService } from '../services/publications.ts';
import type { Actor } from '../services/publication-types.ts';

type Service = ReturnType<typeof createPublicationService>;
function inputFile(request: Request) {
  return request.file
    ? {
        buffer: request.file.buffer,
        originalName: request.file.originalname,
        claimedMimeType: request.file.mimetype,
      }
    : undefined;
}

/**
 * Connects Express requests to publication operations without querying
 *   storage.
 * @param service - Shared publication service instance.
 * @param identity - Resolver for the actor already authenticated by the
 *   router.
 * @returns Express handlers that forward operation failures to the central
 *   error handler.
 */
export function createPublicationController(
  service: Service,
  identity: (request: Request) => Actor,
) {
  const target = (request: Request) => ({
    actor: identity(request),
    postId: request.params.postId,
    ifMatch: request.get('if-match'),
  });
  function sendPost(
    response: Response,
    post: Awaited<ReturnType<Service['patch']>>,
  ) {
    response.set('ETag', `"${post.version}"`).json(post);
  }
  async function withUpload(
    request: Request,
    response: Response,
    operation: (signal: AbortSignal) => Promise<void>,
  ) {
    const controller = new AbortController();
    const cancel = () => {
      if (!response.writableFinished) controller.abort();
    };
    response.once('close', cancel);
    try {
      await parsePublicationUpload(request, response);
      controller.signal.throwIfAborted();
      await operation(controller.signal);
    } finally {
      response.off('close', cancel);
    }
  }
  /**
   * Creates or replays one authenticated multipart publication.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function create(request: Request, response: Response) {
    await withUpload(request, response, async (signal) => {
      const result = await service.create({
        actor: identity(request),
        input: request.body,
        file: inputFile(request),
        idempotencyKey: request.get('idempotency-key'),
        signal,
      });
      response
        .status(result.isReplayed ? 200 : 201)
        .location(`/api/v1/posts/${result.post.id}`);
      sendPost(response, result.post);
    });
  }
  /**
   * Returns the visible feed page.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function list(request: Request, response: Response) {
    response.json(
      await service.list({ actor: identity(request), query: request.query }),
    );
  }
  /**
   * Returns a visible post.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function detail(request: Request, response: Response) {
    const result = await service.detail(target(request));
    response.set('ETag', `"${result.post.version}"`).json(result);
  }
  /**
   * Updates editable fields using If-Match.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function patch(request: Request, response: Response) {
    sendPost(
      response,
      await service.patch({ ...target(request), input: request.body }),
    );
  }
  /**
   * Checks ownership before parsing and replacing multipart media.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function replace(request: Request, response: Response) {
    await service.authorizeWrite(target(request));
    await withUpload(request, response, async (signal) => {
      z.strictObject({}).parse(request.body);
      sendPost(
        response,
        await service.replace({
          ...target(request),
          file: inputFile(request),
          signal,
        }),
      );
    });
  }
  /**
   * Deletes the owned post using If-Match.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function remove(request: Request, response: Response) {
    await service.remove(target(request));
    response.status(204).end();
  }
  /**
   * Pipes a permission-checked whole file or video byte range.
   * @param request - Incoming request after router security guards.
   * @param response - Response receiving public JSON, media bytes or 204.
   * @returns Resolves after responding or completing the media pipeline.
   * @throws Parser, validation, access or service failures for central
   *   handling.
   */
  async function media(request: Request, response: Response) {
    const result = await service.readMedia({
      ...target(request),
      range: request.get('range'),
    });
    const { start, end, isPartial } = result.range;
    response.status(isPartial ? 206 : 200).set({
      'Content-Type': result.mimeType,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      ETag: `"${result.version}"`,
      ...(isPartial
        ? { 'Content-Range': `bytes ${start}-${end}/${result.size}` }
        : {}),
    });
    await pipeline(result.stream, response);
  }
  return { create, list, detail, patch, replace, remove, media };
}
