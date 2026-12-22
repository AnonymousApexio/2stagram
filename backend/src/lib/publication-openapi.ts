import { createDocument } from 'zod-openapi';
import type { oas32 } from 'zod-openapi';
import { z } from 'zod';
import {
  decisionSchema,
  sanctionsSchema,
  createReportSchema,
  reportCreatedSchema,
  reportPageSchema,
  reportDetailSchema,
  conversationPageSchema,
  messageTextSchema,
  sendMessageSchema,
  readMessagesSchema,
  sentMessageSchema,
  messagePageSchema,
  createConversationSchema,
  conversationCreatedSchema,
  renameConversationSchema,
  renamedConversationSchema,
  addMemberSchema,
  addedMemberSchema,
  privateConversationParamsSchema,
  privatePageQuerySchema,
  notificationPageSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  forgotPasswordResponseSchema,
  unreadCountSchema,
  emptyQuerySchema,
  friendParamsSchema,
  sendFriendRequestSchema,
  sentFriendRequestSchema,
  acceptedFriendSchema,
  friendListQuerySchema,
  friendListSchema,
  friendRequestsQuerySchema,
  friendRequestsSchema,
  hashtagParamsSchema,
  hashtagPostsQuerySchema,
  hashtagSearchQuerySchema,
  hashtagSearchResponseSchema,
  hashtagTrendingQuerySchema,
  hashtagTrendingResponseSchema,
  patchProfileSchema,
  myProfileSchema,
  publicProfileSchema,
  profilePostsQuerySchema,
  credentialsPatchSchema,
  credentialsSchema,
  passwordChangeSchema,
  deleteAccountSchema,
  avatarResponseSchema,
  profileParamsSchema,
  memberSearchQuerySchema,
  memberSearchResponseSchema,
  reshareResultSchema,
  reshareInputSchema,
  collectionQuerySchema,
  feedPostSchema,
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
  commentContentSchema,
  newCommentSchema,
  editCommentSchema,
  commentSchema,
  commentPageSchema,
  threadQuerySchema,
  commentCountsSchema,
  commentVoteSchema,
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
        if (context.zodSchema === messageTextSchema)
          context.jsonSchema.maxLength = 5000;
        if (
          context.zodSchema === captionSchema ||
          context.zodSchema === commentContentSchema
        )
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
  const friendHeaders = parameters('header', mutationHeaders);
  const friendTarget = [
    ...parameters('path', friendParamsSchema),
    ...friendHeaders,
  ];
  const friendErrors = { ...readErrors, 403: errors[403], 404: errors[404] };
  const change = (operationId: string) => ({
    operationId,
    parameters: friendTarget,
    responses: { ...friendErrors, 204: { description: 'Opération effectuée' } },
  });
  const members = (operationId: string) => ({
    operationId,
    parameters: parameters('query', friendListQuerySchema),
    responses: {
      ...readErrors,
      200: { description: 'Liste paginée', ...json(friendListSchema) },
    },
  });
  const versionHeaders = parameters(
    'header',
    mutationHeaders.extend({ 'if-match': z.string().regex(/^"[0-9]{1,15}"$/) }),
  );
  const edits = z.string().max(512).optional().meta({
    description:
      'Photo uniquement. JSON optionnel avec rotation (0, 90, 180 ou 270), preset (original, mono, sepia, vivid, cool, warm), brightness, contrast et saturation de -100 à 100 et crop facultatif en pourcentages x, y, width et height après rotation.',
  });
  const file = z.string().meta({
    format: 'binary',
    description:
      'Un fichier, maximum 25 Mio : JPEG, PNG, WebP statique, GIF (300 images maximum) ou MP4.',
  });
  const postResponse = {
    description: 'Publication',
    content: {
      'application/json': { schema: { $ref: '#/components/schemas/Post' } },
    },
    headers: { ETag: { schema: schema(z.string()) } },
  };
  const commentPath = parameters(
    'path',
    z.object({ commentId: postPathIdSchema }),
  );
  const commentHeaders = mutationHeaders.extend({
    'x-csrf-protection': z.literal('1'),
  });
  const commentMutation = parameters('header', commentHeaders);
  const privateWriteParameters = [
    ...parameters('path', privateConversationParamsSchema),
    ...commentMutation,
  ];
  const removeFromConversation = (
    operationId: string,
    key?: 'messageId' | 'userId',
  ) => ({
    operationId,
    parameters: [
      ...privateWriteParameters,
      ...(key
        ? parameters('path', z.strictObject({ [key]: postPathIdSchema }))
        : []),
    ],
    responses: { ...friendErrors, 204: { description: 'Opération effectuée' } },
  });
  const commentResult = {
    description: 'Commentaire visible',
    ...json(commentSchema),
  };
  const votes = {
    description: 'Réaction du membre et compteurs globaux',
    ...json(commentCountsSchema),
  };
  return createDocument({
    openapi: '3.1.0',
    info: {
      title: '2stagram — Publication',
      version: '1.0.0',
      description:
        'Les routes de publication nécessitent une session valide. Voir docs/api/README.md.',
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
      '/api/v1/auth/forgot-password': {
        post: {
          operationId: 'requestPasswordReset',
          security: [],
          parameters: friendHeaders,
          description:
            'Demande de lien à usage unique. Réponse identique pour toute adresse valide. Le dernier lien expire après dix minutes.',
          requestBody: {
            required: true,
            ...json(forgotPasswordSchema, 'input'),
          },
          responses: {
            200: {
              description: 'Demande reçue',
              ...json(forgotPasswordResponseSchema),
            },
            400: errors[400],
            403: errors[403],
            429: errors[429],
            503: errors[503],
          },
        },
      },
      '/api/v1/auth/reset-password': {
        post: {
          operationId: 'confirmPasswordReset',
          security: [],
          parameters: friendHeaders,
          description:
            'Consomme le jeton et révoque toutes les sessions. Une nouvelle connexion est nécessaire.',
          requestBody: {
            required: true,
            ...json(resetPasswordSchema, 'input'),
          },
          responses: {
            ...readErrors,
            204: { description: 'Mot de passe réinitialisé' },
            403: errors[403],
            429: errors[429],
          },
        },
      },
      '/api/v1/conversations/unread-count': {
        get: {
          operationId: 'unreadMessageCount',
          description:
            'Total de messages non lus dans les fils du membre, en excluant les messages masqués et supprimés.',
          responses: {
            ...readErrors,
            200: {
              description: 'Total des messages non lus',
              ...json(unreadCountSchema),
            },
          },
        },
      },
      '/api/v1/reports': {
        post: {
          operationId: 'createReport',
          description:
            'Session active. Une cible accessible par signalement. Détails obligatoires pour other, 1 à 2 000 caractères Unicode. Le profil de la personne connectée est exclu.',
          parameters: commentMutation,
          requestBody: { required: true, ...json(createReportSchema, 'input') },
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            409: {
              description: 'Cible déjà signalée par ce membre',
              ...json(publicationErrorSchema),
            },
            201: {
              description: 'Signalement en attente',
              ...json(reportCreatedSchema),
            },
          },
        },
      },
      '/api/v1/moderation/reports/{reportId}/decision': {
        post: {
          operationId: 'decideReport',
          description:
            'Modération. Classer le dossier ou avertir ou bannir le membre avec un motif explicite.',
          parameters: [
            ...friendHeaders,
            ...parameters(
              'path',
              z.strictObject({ reportId: postPathIdSchema }),
            ),
          ],
          requestBody: { required: true, ...json(decisionSchema, 'input') },
          responses: {
            ...friendErrors,
            409: errors[409],
            204: { description: 'Décision enregistrée' },
          },
        },
      },
      '/api/v1/moderation/sanctions': {
        get: {
          operationId: 'activeSanctions',
          parameters: parameters('query', profilePostsQuerySchema),
          responses: {
            ...readErrors,
            403: errors[403],
            200: {
              description: 'Sanctions actives par date décroissante',
              ...json(sanctionsSchema),
            },
          },
        },
      },
      '/api/v1/moderation/sanctions/{sanctionId}/lift': {
        post: {
          operationId: 'liftSanction',
          parameters: [
            ...friendHeaders,
            ...parameters(
              'path',
              z.strictObject({ sanctionId: postPathIdSchema }),
            ),
          ],
          responses: {
            ...friendErrors,
            204: { description: 'Sanction levée' },
          },
        },
      },
      '/api/v1/moderation/reports': {
        get: {
          operationId: 'listPendingReports',
          description:
            'Modérateur ou administrateur. File par date UTC puis identifiant croissants, limite de 1 à 50, 20 par défaut.',
          parameters: parameters('query', profilePostsQuerySchema),
          responses: {
            ...readErrors,
            403: errors[403],
            200: {
              description: 'Signalements en attente',
              ...json(reportPageSchema),
            },
          },
        },
      },
      '/api/v1/moderation/reports/{reportId}': {
        get: {
          operationId: 'getPendingReport',
          description:
            'Modérateur ou administrateur. Preuve figée, cible actuelle et seul contexte immédiat autorisé. Lecture sans changement de statut.',
          parameters: parameters(
            'path',
            z.strictObject({ reportId: postPathIdSchema }),
          ),
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            200: {
              description: 'Dossier en attente',
              ...json(reportDetailSchema),
            },
          },
        },
      },

      '/api/v1/conversations/{conversationId}': {
        patch: {
          operationId: 'renameGroup',
          description:
            'Créateur uniquement. Date de modification renvoyée sans stockage supplémentaire.',
          parameters: privateWriteParameters,
          requestBody: {
            required: true,
            ...json(renameConversationSchema, 'input'),
          },
          responses: {
            ...friendErrors,
            200: {
              description: 'Groupe renommé',
              ...json(renamedConversationSchema),
            },
          },
        },
      },
      '/api/v1/conversations/{conversationId}/members': {
        post: {
          operationId: 'addGroupMember',
          description:
            'Tout membre actif. Blocages et invitations vérifiés pour le groupe.',
          parameters: privateWriteParameters,
          requestBody: { required: true, ...json(addMemberSchema, 'input') },
          responses: {
            ...friendErrors,
            409: errors[409],
            201: { description: 'Membre ajouté', ...json(addedMemberSchema) },
          },
        },
      },
      '/api/v1/conversations/{conversationId}/members/me': {
        delete: removeFromConversation('leaveGroup'),
      },
      '/api/v1/conversations/{conversationId}/members/{userId}': {
        delete: removeFromConversation('removeGroupMember', 'userId'),
      },
      '/api/v1/conversations/{conversationId}/messages/{messageId}/attachment':
        {
          get: {
            operationId: 'readMessageAttachment',
            description:
              'Droits du membre et visibilité du message vérifiés à chaque lecture. Réponse privée sans cache.',
            parameters: [
              ...parameters(
                'path',
                privateConversationParamsSchema.extend({
                  messageId: postPathIdSchema,
                }),
              ),
              ...parameters(
                'header',
                z.object({ range: z.string().optional() }),
              ),
            ],
            responses: {
              ...readErrors,
              404: errors[404],
              416: errors[416],
              200: {
                description: 'Média complet',
                content: {
                  'image/webp': { schema: schema(file) },
                  'video/mp4': { schema: schema(file) },
                },
              },
              206: {
                description: 'Plage unique',
                content: {
                  'image/webp': { schema: schema(file) },
                  'video/mp4': { schema: schema(file) },
                },
              },
            },
          },
        },
      '/api/v1/conversations/{conversationId}/messages/{messageId}': {
        delete: removeFromConversation('deleteOwnMessage', 'messageId'),
      },
      '/api/v1/conversations': {
        post: {
          operationId: 'openConversation',
          parameters: commentMutation,
          description:
            'Destinataire unique ou groupe nommé avec liste des invités. Le créateur est ajouté automatiquement.',
          requestBody: {
            required: true,
            ...json(createConversationSchema, 'input'),
          },
          responses: {
            ...friendErrors,
            200: {
              description: 'Conversation privée existante',
              ...json(conversationCreatedSchema),
            },
            201: {
              description: 'Conversation créée',
              ...json(conversationCreatedSchema),
            },
          },
        },
        get: {
          operationId: 'listPrivateConversations',
          description:
            'Conversations privées et groupes du membre connecté, par date de création puis identifiant décroissants. Un blocage exclut le fil privé et masque les messages entre les deux membres du groupe. Limite de 1 à 50, 20 par défaut.',
          parameters: parameters('query', privatePageQuerySchema),
          responses: {
            ...readErrors,
            200: {
              description: 'Correspondants et nombres de messages non lus',
              ...json(conversationPageSchema),
            },
          },
        },
      },
      '/api/v1/conversations/{conversationId}/read': {
        post: {
          operationId: 'markPrivateMessagesRead',
          parameters: privateWriteParameters,
          description:
            'Avance uniquement la borne du lecteur à la date du message ciblé, ou du dernier visible sans borne. Les messages historiques de même date sont lus ensemble. Aucun recul.',
          requestBody: {
            required: false,
            ...json(readMessagesSchema, 'input'),
          },
          responses: {
            ...friendErrors,
            204: { description: 'Lecture confirmée, sans corps.' },
          },
        },
      },
      '/api/v1/conversations/{conversationId}/messages': {
        post: {
          operationId: 'sendPrivateMessage',
          parameters: privateWriteParameters,
          description:
            'Texte JSON ou fichier unique en multipart (champ file, 25 Mio maximum). Aucune URL fournie par le client. De 1 à 5 000 caractères Unicode après suppression des espaces périphériques, sans NUL. Chaque envoi est distinct, sans lecture implicite ni déduplication.',
          requestBody: {
            required: true,
            content: {
              ...json(sendMessageSchema, 'input').content,
              'multipart/form-data': {
                schema: schema(z.strictObject({ file })),
              },
            },
          },
          responses: {
            ...friendErrors,
            413: errors[413],
            415: errors[415],
            429: errors[429],
            201: {
              description: 'Message créé par le membre connecté.',
              ...json(sentMessageSchema),
            },
          },
        },
        get: {
          operationId: 'listPrivateMessages',
          description:
            'Messages du plus récent au plus ancien, sans modification du compteur de lecture. Les textes supprimés ou bloqués sont masqués. Le curseur est propre au compte et à la conversation.',
          parameters: [
            ...parameters('path', privateConversationParamsSchema),
            ...parameters('query', privatePageQuerySchema),
          ],
          responses: {
            ...readErrors,
            404: errors[404],
            200: {
              description:
                'Historique et métadonnées des pièces jointes autorisées',
              ...json(messagePageSchema),
            },
          },
        },
      },
      '/api/v1/notifications': {
        get: {
          operationId: 'listNotifications',
          description:
            'Notifications du destinataire par date UTC puis identifiant décroissants. Limite de 1 à 50, 20 par défaut. Acteur masqué pour la modération. Lien nul si la publication est inaccessible.',
          parameters: parameters('query', profilePostsQuerySchema),
          responses: {
            ...readErrors,
            200: {
              description: 'Notifications visibles',
              ...json(notificationPageSchema),
            },
          },
        },
      },
      '/api/v1/notifications/unread-count': {
        get: {
          operationId: 'countUnreadNotifications',
          responses: {
            ...readErrors,
            200: {
              description: 'Nombre de notifications visibles non lues',
              ...json(unreadCountSchema),
            },
          },
        },
      },
      '/api/v1/notifications/{notificationId}/read': {
        patch: {
          operationId: 'markNotificationRead',
          parameters: [
            ...parameters(
              'path',
              z.strictObject({ notificationId: postPathIdSchema }),
            ),
            ...parameters(
              'header',
              mutationHeaders.extend({ 'x-csrf-protection': z.literal('1') }),
            ),
          ],
          requestBody: { required: false, ...json(emptyQuerySchema, 'input') },
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            204: { description: 'Notification lue ou déjà lue' },
          },
        },
      },

      '/api/v1/friends': { get: members('listFriends') },
      '/api/v1/blocks': { get: members('listBlocks') },
      '/api/v1/blocks/{userId}': {
        post: change('blockUser'),
        delete: change('unblockUser'),
      },
      '/api/v1/friends/{userId}': { delete: change('removeFriend') },
      '/api/v1/friends/requests': {
        get: {
          operationId: 'listFriendRequests',
          parameters: parameters('query', friendRequestsQuerySchema),
          responses: {
            ...readErrors,
            200: {
              description: 'Demandes reçues ou envoyées',
              ...json(friendRequestsSchema),
            },
          },
        },
        post: {
          operationId: 'sendFriendRequest',
          parameters: friendHeaders,
          requestBody: {
            required: true,
            ...json(sendFriendRequestSchema, 'input'),
          },
          responses: {
            ...friendErrors,
            409: errors[409],
            429: errors[429],
            201: {
              description: 'Demande envoyée',
              ...json(sentFriendRequestSchema),
            },
          },
        },
      },
      '/api/v1/friends/requests/{userId}': {
        delete: change('cancelFriendRequest'),
      },
      '/api/v1/friends/requests/{userId}/decline': {
        post: change('declineFriendRequest'),
      },
      '/api/v1/friends/requests/{userId}/accept': {
        post: {
          operationId: 'acceptFriendRequest',
          parameters: friendTarget,
          responses: {
            ...friendErrors,
            200: {
              description: 'Amitié confirmée',
              ...json(acceptedFriendSchema),
            },
          },
        },
      },

      '/api/v1/users': {
        get: {
          operationId: 'searchMembers',
          description:
            'Préfixe de pseudo littéral de 1 à 30 caractères. Limite de 1 à 50, 20 par défaut.',
          parameters: parameters('query', memberSearchQuerySchema),
          responses: {
            ...readErrors,
            200: {
              description: 'Membres accessibles',
              ...json(memberSearchResponseSchema),
            },
          },
        },
      },
      '/api/v1/users/{username}': {
        get: {
          operationId: 'getPublicProfile',
          security: [{ sessionCookie: [] }, {}],
          description:
            'posts est un tableau de Post du fil. nextCursor est à la racine. Sans session, seules les publications publiques sont incluses.',
          parameters: [
            ...parameters('path', profileParamsSchema),
            ...parameters('query', profilePostsQuerySchema),
          ],
          responses: {
            ...readErrors,
            404: errors[404],
            200: {
              description: 'Profil public et publications visibles',
              ...json(publicProfileSchema),
            },
          },
        },
      },
      '/api/v1/profile': {
        delete: {
          operationId: 'deleteAccount',
          description:
            'Confirmation dans l’interface et mot de passe actuel. Anonymise le compte et révoque toutes les sessions.',
          parameters: friendHeaders,
          requestBody: {
            required: true,
            ...json(deleteAccountSchema, 'input'),
          },
          responses: {
            ...readErrors,
            413: errors[413],
            403: errors[403],
            429: errors[429],
            204: { description: 'Compte supprimé' },
          },
        },
      },
      '/api/v1/profile/change-password': {
        post: {
          operationId: 'changePassword',
          parameters: friendHeaders,
          requestBody: {
            required: true,
            ...json(passwordChangeSchema, 'input'),
          },
          responses: {
            ...readErrors,
            413: errors[413],
            403: errors[403],
            429: errors[429],
            204: { description: 'Mot de passe modifié et session renouvelée' },
          },
        },
      },
      '/api/v1/profile/credentials': {
        patch: {
          operationId: 'updateCredentials',
          description:
            'Au moins un champ. E-mail obligatoire, téléphone effacé avec null. Session renouvelée.',
          parameters: friendHeaders,
          requestBody: {
            required: true,
            ...json(credentialsPatchSchema, 'input'),
          },
          responses: {
            ...readErrors,
            413: errors[413],
            403: errors[403],
            409: errors[409],
            200: {
              description: 'Identifiants privés',
              ...json(credentialsSchema),
            },
          },
        },
      },
      '/api/v1/profile/avatar': {
        post: {
          operationId: 'setAvatar',
          description:
            'Photo JPEG, PNG ou WebP de 2 Mio maximum, convertie en WebP.',
          parameters: friendHeaders,
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['avatar'],
                  properties: { avatar: { type: 'string', format: 'binary' } },
                },
              },
            },
          },
          responses: {
            ...readErrors,
            403: errors[403],
            408: errors[408],
            413: errors[413],
            415: errors[415],
            429: errors[429],
            200: {
              description: 'Photo enregistrée',
              ...json(avatarResponseSchema),
            },
          },
        },
        delete: {
          operationId: 'removeAvatar',
          parameters: friendHeaders,
          responses: {
            ...readErrors,
            403: errors[403],
            204: { description: 'Photo retirée' },
          },
        },
      },
      '/api/v1/users/{username}/avatar': {
        get: {
          operationId: 'getAvatar',
          security: [{ sessionCookie: [] }, {}],
          parameters: parameters('path', profileParamsSchema),
          responses: {
            ...readErrors,
            404: errors[404],
            200: {
              description: 'Photo du profil visible',
              content: {
                'image/webp': { schema: { type: 'string', format: 'binary' } },
              },
            },
          },
        },
      },
      '/api/v1/profile/me': {
        get: {
          operationId: 'getMyProfile',
          responses: {
            ...readErrors,
            404: errors[404],
            200: { description: 'Profil personnel', ...json(myProfileSchema) },
          },
        },
        patch: {
          operationId: 'patchMyProfile',
          description:
            'Au moins un champ. Une bio vide efface la description. Les champs omis sont préservés.',
          parameters: parameters('header', mutationHeaders),
          requestBody: { required: true, ...json(patchProfileSchema, 'input') },
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            413: errors[413],
            200: {
              description: 'Profil personnel actualisé',
              ...json(myProfileSchema),
            },
          },
        },
      },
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
      '/api/v1/hashtags/trending': {
        get: {
          operationId: 'trendingHashtags',
          description:
            'Instantané public sur sept jours, actualisé à la demande après 60 secondes. Limite de 1 à 50, 20 par défaut.',
          parameters: [...parameters('query', hashtagTrendingQuerySchema)],
          responses: {
            ...readErrors,
            '200': {
              description: 'Tendances publiques sur sept jours',
              ...json(hashtagTrendingResponseSchema),
            },
          },
        },
      },
      '/api/v1/hashtags/{hashtag}/posts': {
        get: {
          operationId: 'listHashtagPosts',
          description:
            'Nom sans #. Visibilité vérifiée avant pagination par curseur. Limite de 1 à 50, 20 par défaut.',
          parameters: [
            ...parameters('path', hashtagParamsSchema),
            ...parameters('query', hashtagPostsQuerySchema),
          ],
          responses: {
            ...readErrors,
            '200': {
              description: 'Publications accessibles',
              ...json(postPageSchema),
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
                schema: schema(createPostSchema.extend({ file, edits })),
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
          responses: {
            ...errors,
            '200': { ...postResponse, ...json(feedPostSchema) },
          },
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
      '/api/v1/users/me/saved-posts': {
        get: {
          operationId: 'listSavedPosts',
          parameters: parameters('query', collectionQuerySchema),
          responses: {
            ...errors,
            200: {
              description: 'Enregistrements privés visibles',
              ...json(postPageSchema),
            },
          },
        },
      },
      '/api/v1/users/me/reposts': {
        get: {
          operationId: 'listMyReshares',
          parameters: parameters('query', collectionQuerySchema),
          responses: {
            ...errors,
            200: { description: 'Mes repartages', ...json(postPageSchema) },
          },
        },
      },
      '/api/v1/posts/{postId}/saved': {
        put: {
          operationId: 'savePost',
          parameters: [...path, ...friendHeaders],
          responses: {
            ...errors,
            204: { description: 'Publication enregistrée' },
          },
        },
        delete: {
          operationId: 'unsavePost',
          parameters: [...path, ...friendHeaders],
          responses: {
            ...errors,
            204: { description: 'Enregistrement retiré' },
          },
        },
      },
      '/api/v1/posts/{postId}/reshares': {
        post: {
          operationId: 'createReshare',
          description:
            'Repartage avec légende facultative et sans média. Visibilité et auteurs de toute la chaîne vérifiés à chaque envoi et rejeu.',
          parameters: [
            ...path,
            ...parameters(
              'header',
              commentHeaders.extend({
                'idempotency-key': idempotencyKeySchema,
              }),
            ),
          ],
          requestBody: { required: true, ...json(reshareInputSchema, 'input') },
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            409: errors[409],
            422: {
              description: 'Maillon visible réservé aux amis',
              ...json(publicationErrorSchema),
            },
            200: {
              description: 'Rejeu autorisé',
              ...json(reshareResultSchema),
            },
            201: { description: 'Cadre créé', ...json(reshareResultSchema) },
          },
        },
      },
      '/api/v1/posts/{postId}/reaction': {
        parameters: path,
        get: {
          operationId: 'getPostReaction',
          responses: { ...readErrors, 404: errors[404], 200: votes },
        },
        put: {
          operationId: 'setPostReaction',
          description:
            'Choix idempotent. Un nouveau PUT identique conserve le vote et sa date initiale. Un choix opposé remplace le vote.',
          parameters: commentMutation,
          requestBody: { required: true, ...json(commentVoteSchema, 'input') },
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            200: votes,
          },
        },
        delete: {
          operationId: 'removePostReaction',
          description:
            'Retrait du seul vote du membre, même si déjà absent. Aucun corps attendu.',
          parameters: commentMutation,
          responses: {
            ...readErrors,
            403: errors[403],
            404: errors[404],
            200: votes,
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
                schema: schema(z.strictObject({ file, edits })),
              },
            },
          },
          responses: { ...errors, '200': postResponse },
        },
      },
      '/api/v1/posts/{postId}/comments': {
        parameters: path,
        get: {
          operationId: 'listPostComments',
          parameters: parameters('query', threadQuerySchema),
          responses: {
            ...errors,
            '200': {
              description: 'Racines et réponses par ordre chronologique',
              ...json(commentPageSchema),
            },
          },
        },
        post: {
          operationId: 'createPostComment',
          description:
            'Clé propre au membre et aux commentaires pendant 24 heures. La création et la réservation sont atomiques. Une même demande renvoie le commentaire encore accessible, un contenu différent renvoie 409. Un parent d’une autre publication renvoie 422.',
          parameters: parameters(
            'header',
            commentHeaders.extend({ 'idempotency-key': idempotencyKeySchema }),
          ),
          requestBody: { required: true, ...json(newCommentSchema, 'input') },
          responses: {
            ...errors,
            '200': {
              ...commentResult,
              description:
                'Commentaire renvoyé en cas de rejeu avec réservation durable',
            },
            '201': {
              ...commentResult,
              description: 'Création avec réservation durable uniquement',
            },
            '409': {
              ...errors[409],
              description:
                'Clé de réservation durable déjà utilisée pour une autre demande',
            },
            '503': {
              description:
                'Création indisponible sans réservation durable de commentaire',
              content: {
                'application/json': {
                  schema: schema(publicationErrorSchema, 'output'),
                  example: {
                    code: 'COMMENTS_UNAVAILABLE',
                    message: 'Création temporairement indisponible.',
                    details: null,
                  },
                },
              },
            },
            '422': {
              description: 'Parent sur une autre publication',
              ...json(publicationErrorSchema),
            },
          },
        },
      },
      '/api/v1/comments/{commentId}': {
        parameters: [...commentPath, ...commentMutation],
        patch: {
          operationId: 'editComment',
          requestBody: { required: true, ...json(editCommentSchema, 'input') },
          responses: { ...errors, '200': commentResult },
        },
        delete: {
          operationId: 'deleteComment',
          responses: {
            ...errors,
            '204': { description: 'Commentaire supprimé' },
          },
        },
      },
      '/api/v1/comments/{commentId}/reaction': {
        parameters: [...commentPath, ...commentMutation],
        put: {
          operationId: 'setCommentReaction',
          requestBody: { required: true, ...json(commentVoteSchema, 'input') },
          responses: { ...errors, '200': votes },
        },
        delete: {
          operationId: 'removeCommentReaction',
          responses: { ...errors, '200': votes },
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
