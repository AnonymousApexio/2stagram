import { emptyQuerySchema, photoEditField } from '@2stagram/shared';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { inputFile, withUpload } from '../middlewares/publication-upload.ts';
import type { createPublicationService } from '../services/publications.ts';
import type { Actor } from '../services/publication-types.ts';

type Service = ReturnType<typeof createPublicationService>;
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
      const { edits, ...input } = request.body;
      const file = inputFile(request);
      const parsed = photoEditField.parse(edits);
      const result = await service.create({
        actor: identity(request),
        input,
        file: file && parsed ? { ...file, edits: parsed } : file,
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
    // Bookmark changes do not increment the publication version.
    response.set('Cache-Control', 'private, no-store');
    if (result.post.media !== null && !result.post.saved)
      response.set('ETag', '"' + result.post.version + '"');
    response.json(result);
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
      const { edits } = z
        .strictObject({ edits: photoEditField })
        .parse(request.body);
      const file = inputFile(request);
      sendPost(
        response,
        await service.replace({
          ...target(request),
          file: file && edits ? { ...file, edits } : file,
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
    // The client may have navigated away while storage was opening the file.
    try {
      if (response.destroyed || request.aborted) return;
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
    } finally {
      result.stream.destroy();
    }
  }
  function reshare(request: Request, response: Response) {
    emptyQuerySchema.parse(request.query);
    const { postId, replayed } = service.reshare(
      identity(request),
      request.params.postId,
      request.body,
      request.get('Idempotency-Key'),
    );
    response.status(replayed ? 200 : 201).json({ postId });
  }
  return { reshare, create, list, detail, patch, replace, remove, media };
}
