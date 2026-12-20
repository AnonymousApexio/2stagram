import { createDocument } from 'zod-openapi';
import type { oas32 } from 'zod-openapi';
import { z } from 'zod';
import {
  hashtagSearchQuerySchema,
  hashtagSearchResponseSchema,
  createPostSchema,
  captionSchema,
  idempotencyKeySchema,
  patchPostSchema,
  postDetailSchema,
  postPathIdSchema,
  postPageSchema,
  postQuerySchema,
  postSchema,
  publicationErrorSchema,
  publicationSettingSchema,
} from '@2stagram/shared';
import { SESSION_COOKIE_NAME } from './session-store.ts';

// The lockfile contains Zod 4.5 and 4.6. Pass validated JSON Schema across that
// boundary, not branded instances or assertions hiding incompatible types.
const schemaType = z.enum([
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'null',
]);
const wireSchema: z.ZodType<oas32.SchemaObject> = z.lazy(() =>
  z.union([
    z.boolean(),
    z.looseObject({
      type: z.union([schemaType, z.array(schemaType)]).optional(),
      properties: z.record(z.string(), wireSchema).optional(),
      items: wireSchema.optional(),
      additionalProperties: wireSchema.optional(),
      anyOf: z.array(wireSchema).optional(),
      oneOf: z.array(wireSchema).optional(),
      allOf: z.array(wireSchema).optional(),
      not: wireSchema.optional(),
      required: z.array(z.string()).optional(),
      minimum: z.number().optional(),
      maximum: z.number().optional(),
      exclusiveMinimum: z.number().optional(),
      exclusiveMaximum: z.number().optional(),
      format: z.string().optional(),
      $ref: z.string().optional(),
    }),
  ]),
);
function schema(
  value: z.ZodType,
  io: 'input' | 'output' = 'input',
): oas32.SchemaObject {
  return wireSchema.parse(
    z.toJSONSchema(value, {
      io,
      target: 'draft-2020-12',
      override: (context) => {
        if (context.zodSchema === captionSchema)
          context.jsonSchema.maxLength = 2200;
      },
    }),
  );
}
function parameters(
  location: 'query' | 'path' | 'header',
  shape: z.ZodObject,
): oas32.ParameterObject[] {
  return Object.entries(shape.shape).map(([name, value]) => ({
    name,
    in: location,
    required: location === 'path' || !value.isOptional(),
    schema: schema(value),
  }));
}
/**
 * Generates the approved publication HTTP contract from shared schemas.
 * @returns An OpenAPI 3.1 document with input, output, error and media
 *   definitions.
 * @throws If schema conversion or OpenAPI generation rejects an
 *   inconsistent schema.
 */
export function createPublicationOpenApi() {
  const json = (value: z.ZodType, io: 'input' | 'output' = 'output') => ({
    content: { 'application/json': { schema: schema(value, io) } },
  });
  const errors = Object.fromEntries(
    [400, 401, 403, 404, 408, 409, 412, 413, 415, 416, 428, 429, 500, 503].map(
      (status) => [
        status,
        {
          description: `Erreur ${status} — voir le guide publication`,
          ...json(publicationErrorSchema),
        },
      ],
    ),
  );
  const readErrors = {
    400: errors[400],
    401: errors[401],
    500: errors[500],
    503: errors[503],
  };
  const path = parameters('path', z.object({ postId: postPathIdSchema }));
  const mutationHeaders = z.object({
    origin: z.url(),
    'x-csrf-protection': z.string().min(1),
  });
  const versionHeaders = parameters(
    'header',
    mutationHeaders.extend({ 'if-match': z.string().regex(/^"[0-9]{1,15}"$/) }),
  );
  const file = z.string().meta({
    format: 'binary',
    description:
      'Un fichier, maximum 25 Mio : JPEG, PNG, WebP statique, GIF ou MP4.',
  });
  const postResponse = {
    description: 'Publication',
    content: {
      'application/json': { schema: { $ref: '#/components/schemas/Post' } },
    },
    headers: { ETag: { schema: schema(z.string()) } },
  };
  return createDocument({
    openapi: '3.1.0',
    info: {
      title: '2stagram — Publication',
      version: '1.0.0',
      description:
        'Les routes de publication nécessitent une session valide. Voir docs/publication-integration.md.',
    },
    security: [{ sessionCookie: [] }],
    components: {
      schemas: { Post: schema(postSchema, 'output') },
      securitySchemes: {
        sessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: SESSION_COOKIE_NAME,
          description: 'Cookie de session HttpOnly défini à la connexion.',
        },
      },
    },
    paths: {
      '/api/v1/hashtags/search': {
        get: {
          operationId: 'searchHashtags',
          description:
            'Préfixe littéral de 1 à 100 caractères, # initial facultatif. Limite de 1 à 50, 20 par défaut.',
          parameters: [...parameters('query', hashtagSearchQuerySchema)],
          responses: {
            ...readErrors,
            '200': {
              description: 'Hashtags accessibles',
              ...json(hashtagSearchResponseSchema),
            },
          },
        },
      },
      '/api/v1/posts': {
        get: {
          operationId: 'listPosts',
          parameters: parameters('query', postQuerySchema),
          responses: {
            ...errors,
            '200': {
              description: 'Page filtrée selon les droits',
              ...json(postPageSchema),
            },
          },
        },
        post: {
          operationId: 'createPost',
          parameters: parameters(
            'header',
            mutationHeaders.extend({ 'idempotency-key': idempotencyKeySchema }),
          ),
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: schema(createPostSchema.extend({ file })),
              },
            },
          },
          responses: {
            ...errors,
            '201': { ...postResponse, description: 'Créée' },
            '200': { ...postResponse, description: 'Rejeu, même publication' },
          },
        },
      },
      '/api/v1/posts/{postId}': {
        get: {
          operationId: 'getPost',
          parameters: path,
          responses: {
            ...errors,
            '200': {
              description: 'Détail de la publication',
              ...json(postDetailSchema),
              headers: { ETag: { schema: schema(z.string()) } },
            },
          },
        },
        patch: {
          operationId: 'updatePost',
          parameters: [...path, ...versionHeaders],
          requestBody: { required: true, ...json(patchPostSchema, 'input') },
          responses: { ...errors, '200': postResponse },
        },
        delete: {
          operationId: 'deletePost',
          parameters: [...path, ...versionHeaders],
          responses: {
            ...errors,
            '204': {
              description:
                'Publication inaccessible ; nettoyage enregistré ou terminé',
            },
          },
        },
      },
      '/api/v1/posts/{postId}/media': {
        get: {
          operationId: 'readPostMedia',
          parameters: [
            ...path,
            ...parameters('header', z.object({ range: z.string().optional() })),
          ],
          responses: {
            ...errors,
            '200': {
              description: 'Média complet, private/no-cache',
              content: {
                'image/webp': { schema: schema(file) },
                'video/mp4': { schema: schema(file) },
              },
            },
            '206': {
              description: 'Plage vidéo unique',
              content: {
                'video/mp4': { schema: schema(file) },
              },
            },
          },
        },
        put: {
          operationId: 'replacePostMedia',
          parameters: [...path, ...versionHeaders],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: schema(z.strictObject({ file })),
              },
            },
          },
          responses: { ...errors, '200': postResponse },
        },
      },
      '/api/v1/users/me/publication-settings': {
        get: {
          operationId: 'getPublicationSetting',
          responses: {
            ...errors,
            '200': {
              description: 'Réglage global de visibilité du compte',
              ...json(publicationSettingSchema),
            },
          },
        },
        patch: {
          operationId: 'updatePublicationSetting',
          parameters: parameters('header', mutationHeaders),
          requestBody: {
            required: true,
            ...json(publicationSettingSchema, 'input'),
          },
          responses: {
            ...errors,
            '200': {
              description: 'Réglage du compte enregistré',
              ...json(publicationSettingSchema),
            },
          },
        },
      },
    },
  });
}
