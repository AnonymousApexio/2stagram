import { describe, expect, it } from 'vitest';
import { createPublicationOpenApi } from './publication-openapi.ts';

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
      '/api/v1/hashtags/search',
      '/api/v1/posts',
      '/api/v1/posts/{postId}',
      '/api/v1/posts/{postId}/media',
      '/api/v1/users/me/publication-settings',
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
