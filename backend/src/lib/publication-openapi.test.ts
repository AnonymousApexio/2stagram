import { describe, expect, it } from 'vitest';
import { createPublicationOpenApi } from './publication-openapi.ts';

it('should_document_private_writes_when_the_contract_is_generated', () => {
  const paths = createPublicationOpenApi().paths;
  const send = paths?.['/api/v1/conversations/{conversationId}/messages']?.post;
  const read = paths?.['/api/v1/conversations/{conversationId}/read']?.post;
  expect(send?.responses).toHaveProperty('201');
  expect(read?.responses).toHaveProperty('204');
  expect(send?.requestBody).toHaveProperty('required', true);
  for (const op of [send, read]) {
    for (const status of ['400', '401', '403', '404', '500'])
      expect(op?.responses).toHaveProperty(status);
    expect(JSON.stringify(op?.parameters)).toContain('x-csrf-protection');
  }
});
describe('Publication API documentation', () => {
  it('should_omit_taken_at_when_openapi_contract_is_generated', () => {
    const document = createPublicationOpenApi();
    expect(JSON.stringify(document)).not.toContain('"takenAt"');
    expect(document.components?.schemas?.Post).toHaveProperty(
      'properties.publishedAt',
    );
    expect(document.components?.schemas?.Post).toHaveProperty(
      'properties.updatedAt',
    );
  });
  it('should_describe_actual_media_types_when_media_responses_are_generated', () => {
    const responses =
      createPublicationOpenApi().paths?.['/api/v1/posts/{postId}/media']?.get
        ?.responses;
    expect(responses?.['200']).toHaveProperty('content.image/webp');
    expect(responses?.['200']).toHaveProperty('content.video/mp4');
    expect(responses?.['200']).not.toHaveProperty('content.video/webm');
    expect(responses?.['206']).toHaveProperty('content.video/mp4');
    expect(responses?.['206']).not.toHaveProperty('content.image/webp');
    expect(responses?.['200']).not.toHaveProperty(
      'content.application/octet-stream',
    );
  });
  it('should_describe_approved_routes_when_openapi_is_generated', () => {
    const document = createPublicationOpenApi();
    expect(Object.keys(document.paths ?? {}).sort()).toEqual([
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/reset-password',
      '/api/v1/blocks',
      '/api/v1/blocks/{userId}',
      '/api/v1/comments/{commentId}',
      '/api/v1/comments/{commentId}/reaction',
      '/api/v1/conversations',
      '/api/v1/conversations/unread-count',
      '/api/v1/conversations/{conversationId}',
      '/api/v1/conversations/{conversationId}/members',
      '/api/v1/conversations/{conversationId}/members/me',
      '/api/v1/conversations/{conversationId}/members/{userId}',
      '/api/v1/conversations/{conversationId}/messages',
      '/api/v1/conversations/{conversationId}/messages/{messageId}',
      '/api/v1/conversations/{conversationId}/messages/{messageId}/attachment',
      '/api/v1/conversations/{conversationId}/read',
      '/api/v1/friends',
      '/api/v1/friends/requests',
      '/api/v1/friends/requests/{userId}',
      '/api/v1/friends/requests/{userId}/accept',
      '/api/v1/friends/requests/{userId}/decline',
      '/api/v1/friends/{userId}',
      '/api/v1/hashtags/search',
      '/api/v1/hashtags/trending',
      '/api/v1/hashtags/{hashtag}/posts',
      '/api/v1/moderation/reports',
      '/api/v1/moderation/reports/{reportId}',
      '/api/v1/moderation/reports/{reportId}/decision',
      '/api/v1/moderation/sanctions',
      '/api/v1/moderation/sanctions/{sanctionId}/lift',
      '/api/v1/notifications',
      '/api/v1/notifications/unread-count',
      '/api/v1/notifications/{notificationId}/read',
      '/api/v1/posts',
      '/api/v1/posts/{postId}',
      '/api/v1/posts/{postId}/comments',
      '/api/v1/posts/{postId}/media',
      '/api/v1/posts/{postId}/reaction',
      '/api/v1/posts/{postId}/reshares',
      '/api/v1/posts/{postId}/saved',
      '/api/v1/profile',
      '/api/v1/profile/avatar',
      '/api/v1/profile/change-password',
      '/api/v1/profile/credentials',
      '/api/v1/profile/me',
      '/api/v1/reports',
      '/api/v1/users',
      '/api/v1/users/me/publication-settings',
      '/api/v1/users/me/reposts',
      '/api/v1/users/me/saved-posts',
      '/api/v1/users/{username}',
      '/api/v1/users/{username}/avatar',
    ]);
    expect(document.paths?.['/api/v1/posts']?.post?.responses).toHaveProperty(
      '201',
    );
    expect(
      document.paths?.['/api/v1/posts/{postId}/media']?.get?.responses,
    ).toHaveProperty('206');
    expect(
      document.paths?.['/api/v1/posts/{postId}']?.patch?.responses,
    ).toHaveProperty('412');
    expect(document.components?.schemas).toHaveProperty('Post');
    expect(
      document.paths?.['/api/v1/posts/{postId}/comments']?.post?.responses,
    ).toHaveProperty('422');
    expect(
      document.paths?.['/api/v1/comments/{commentId}']?.delete?.responses,
    ).toHaveProperty('204');
    expect(
      document.paths?.['/api/v1/comments/{commentId}/reaction']?.put?.responses,
    ).toHaveProperty('200');
    expect(document.security).toEqual([{ sessionCookie: [] }]);
  });
  it('should_describe_global_visibility_setting_when_openapi_is_generated', () => {
    const setting =
      createPublicationOpenApi().paths?.[
        '/api/v1/users/me/publication-settings'
      ];
    expect(setting?.get?.responses).toHaveProperty('200');
    expect(setting?.patch?.responses).toHaveProperty('200');
    expect(setting?.patch?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'origin', in: 'header' }),
        expect.objectContaining({ name: 'x-csrf-protection', in: 'header' }),
      ]),
    );
  });
});

it('should_document_unavailable_creation_when_comment_storage_is_missing', () => {
  const post =
    createPublicationOpenApi().paths?.['/api/v1/posts/{postId}/comments']?.post;
  expect(post?.description).toContain('24 heures');
  expect(post?.responses).toHaveProperty('409');
  expect(post?.responses?.['503']).toHaveProperty(
    'content.application/json.example.code',
    'COMMENTS_UNAVAILABLE',
  );
  expect(post?.responses?.['201']).toHaveProperty(
    'description',
    expect.stringContaining('réservation durable'),
  );
  expect(post?.responses?.['200']).toHaveProperty(
    'description',
    expect.stringContaining('rejeu'),
  );
});

it('should_expose_only_public_fields_when_describing_notifications', () => {
  const paths = createPublicationOpenApi().paths;
  const list = paths?.['/api/v1/notifications']?.get;
  expect(list?.responses).toHaveProperty('200');
  expect(
    paths?.['/api/v1/notifications/unread-count']?.get?.responses,
  ).toHaveProperty('200');
  const mark = paths?.['/api/v1/notifications/{notificationId}/read']?.patch;
  for (const status of ['204', '400', '401', '403', '404'])
    expect(mark?.responses).toHaveProperty(status);
  expect(JSON.stringify(list)).not.toMatch(
    /recipientId|actorId|reportId|sanctionId|messageId|commentId|email|phone|role/,
  );
});

it('should_describe_all_methods_when_publishing_post_reaction_contract', () => {
  const path =
    createPublicationOpenApi().paths?.['/api/v1/posts/{postId}/reaction'];
  for (const operation of [path?.get, path?.put, path?.delete]) {
    for (const code of ['200', '400', '401', '404', '500'])
      expect(operation?.responses).toHaveProperty(code);
  }
  expect(path?.put?.requestBody).toHaveProperty('required', true);
  expect(path?.delete?.requestBody).toBeUndefined();
  expect(path?.put?.description).toContain('idempotent');
});

it('should_describe_reshares_when_generating_the_publication_contract', () => {
  const paths = createPublicationOpenApi().paths;
  const create = paths?.['/api/v1/posts/{postId}/reshares']?.post;
  expect(create?.requestBody).toHaveProperty('required', true);
  for (const status of [200, 201, 400, 401, 403, 404, 409, 422])
    expect(create?.responses).toHaveProperty(String(status));
  for (const operation of [
    paths?.['/api/v1/posts']?.get,
    paths?.['/api/v1/posts/{postId}']?.get,
  ]) {
    const response = JSON.stringify(operation?.responses?.['200']);
    expect(response).toContain('sourcePostId');
    expect(response).toContain('rootPostId');
  }
});

it('should_limit_operations_when_documenting_reports', () => {
  const paths = createPublicationOpenApi().paths;
  const create = paths?.['/api/v1/reports']?.post;
  expect(create?.responses).toHaveProperty('201');
  expect(create?.responses).toHaveProperty('409');
  for (const route of [
    paths?.['/api/v1/moderation/reports'],
    paths?.['/api/v1/moderation/reports/{reportId}'],
  ]) {
    expect(Object.keys(route ?? {})).toEqual(['get']);
    expect(route?.get?.responses).toHaveProperty('403');
    expect(JSON.stringify(route)).not.toMatch(
      /reporterId|moderatorId|email|phone|displayPath|sanitizedPath/,
    );
  }
});

it('should_document_conversation_members_and_guard_all_writes', () => {
  const paths = createPublicationOpenApi().paths;
  const operations = [
    paths?.['/api/v1/conversations']?.post,
    paths?.['/api/v1/conversations/{conversationId}']?.patch,
    paths?.['/api/v1/conversations/{conversationId}/members']?.post,
    paths?.['/api/v1/conversations/{conversationId}/members/me']?.delete,
    paths?.['/api/v1/conversations/{conversationId}/members/{userId}']?.delete,
    paths?.['/api/v1/conversations/{conversationId}/messages/{messageId}']
      ?.delete,
  ];
  for (const op of operations) {
    expect(JSON.stringify(op?.parameters)).toContain('x-csrf-protection');
    expect(op?.responses).toHaveProperty('403');
  }
  const out = JSON.stringify(
    paths?.['/api/v1/conversations']?.get?.responses?.[200],
  );
  for (const field of [
    'members',
    'createdById',
    'username',
    'conversationId',
    'lastMessage',
    'isMasked',
  ])
    expect(out).toContain(field);
  expect(out).not.toMatch(/email|phone|password|lastReadAt/);
});

it('should_document_binary_reads_and_exclusive_file_uploads', () => {
  const paths = createPublicationOpenApi().paths;
  const post = paths?.['/api/v1/conversations/{conversationId}/messages']?.post;
  expect(post?.requestBody).toHaveProperty(
    'content.multipart/form-data.schema.required',
    ['file'],
  );
  expect(post?.requestBody).toHaveProperty('content.application/json');
  const get =
    paths?.[
      '/api/v1/conversations/{conversationId}/messages/{messageId}/attachment'
    ]?.get;
  for (const status of ['200', '206', '401', '404', '416'])
    expect(get?.responses).toHaveProperty(status);
  expect(JSON.stringify(get)).not.toContain('filePath');
});
