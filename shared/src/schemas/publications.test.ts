import { describe, expect, it } from 'vitest';
import {
  createPostSchema,
  patchPostSchema,
  postIdSchema,
  postQuerySchema,
  idempotencyKeySchema,
  cursorSchema,
  encodePostCursor,
} from './publications.js';

describe('Publication input contracts', () => {
  it('should_round_trip_cursor_when_position_is_valid', () => {
    const position = { at: '2026-09-10T12:00:00.000Z', id: 'comment-1' };
    expect(cursorSchema.parse(encodePostCursor(position))).toEqual(position);
  });
  it.each([
    '%ZZ',
    '2026-09-10T12:00:00.000Z|id|extra',
    'bad-date|id',
    '2026-09-10T12:00:00.000Z|',
  ])(
    'should_reject_cursor_when_encoding_or_position_is_invalid_%#',
    (cursor) => {
      expect(cursorSchema.safeParse(cursor).success).toBe(false);
    },
  );
  it('should_leave_visibility_to_the_account_setting_when_create_input_is_valid', () => {
    expect(createPostSchema.parse({})).toEqual({ caption: null });
  });
  it('should_use_caption_and_user_id_when_publication_contract_is_serialized', () => {
    expect(createPostSchema.parse({ caption: 'Photo 📷' })).toEqual({
      caption: 'Photo 📷',
    });
    expect(
      postIdSchema.safeParse(42),
      'A public post identifier must be its positive integer database id.',
    ).toMatchObject({ success: true });
    expect(postIdSchema.safeParse('42').success).toBe(false);
  });
  it.each([undefined, null, '', 'public', 'friends', 'private', 'PUBLIC', 1])(
    'should_reject_visibility_when_client_supplies_it_%#',
    (visibility) => {
      expect(createPostSchema.safeParse({ visibility }).success).toBe(false);
      expect(patchPostSchema.safeParse({ visibility }).success).toBe(false);
    },
  );
  it.each(['', ' \t\n '])(
    'should_reject_caption_when_text_is_empty_or_whitespace_%#',
    (caption) => {
      expect(createPostSchema.safeParse({ caption }).success).toBe(false);
      expect(patchPostSchema.safeParse({ caption }).success).toBe(false);
    },
  );
  it('should_allow_clearing_caption_when_patch_uses_null', () => {
    expect(patchPostSchema.parse({ caption: null })).toEqual({ caption: null });
  });
  it.each([null, 42, [], {}])(
    'should_reject_caption_when_value_is_null_or_not_a_string_%#',
    (caption) =>
      expect(createPostSchema.safeParse({ caption }).success).toBe(false),
  );
  it('should_accept_caption_when_unicode_length_reaches_limit', () => {
    expect(createPostSchema.parse({ caption: '😀'.repeat(2200) }).caption).toBe(
      '😀'.repeat(2200),
    );
  });
  it.each(['a'.repeat(2201), '😀'.repeat(2201), 'a'.repeat(100_000)])(
    'should_reject_caption_when_unicode_length_exceeds_limit_%#',
    (caption) =>
      expect(createPostSchema.safeParse({ caption }).success).toBe(false),
  );
  it('should_preserve_text_when_caption_contains_unicode_and_emojis', () => {
    const caption = 'Été à Paris 👩🏽‍💻\n你好 — مرحبا — e\u0301';
    expect(createPostSchema.parse({ caption }).caption).toBe(caption);
  });
  it.each([
    'user_id',
    'storageKey',
    'createdAt',
    'updatedAt',
    'version',
    'unknown',
  ])(
    'should_reject_fields_when_client_supplies_server_owned_or_unknown_properties_%s',
    (field) => {
      const input = { caption: 'hello', [field]: 'forged' };
      expect(createPostSchema.safeParse(input).success).toBe(false);
      expect(patchPostSchema.safeParse(input).success).toBe(false);
    },
  );
  it.each([
    undefined,
    null,
    '',
    '2026-09-01T14:00:00+02:00',
    '2099-01-01T00:00:00Z',
    '2026-02-30T00:00:00Z',
    'yesterday',
    '2026-09-01T12:00:00',
    'a'.repeat(100_000),
    'Été 📷',
    [],
    "<script>alert(1)</script>'; DROP TABLE posts; --",
  ])('should_reject_removed_field_when_taken_at_is_supplied_%#', (takenAt) => {
    for (const schema of [createPostSchema, patchPostSchema]) {
      const result = schema.safeParse({ caption: 'Hello', takenAt });
      expect(result.success).toBe(false);
      if (!result.success)
        expect(result.error.issues).toContainEqual({
          code: 'unrecognized_keys',
          keys: ['takenAt'],
          path: [],
          message: expect.any(String),
        });
    }
  });
  it.each([undefined, null, '', '../etc/passwd', 'x'.repeat(500)])(
    'should_reject_identifier_when_post_id_is_missing_empty_or_malformed_%#',
    (id) => expect(postIdSchema.safeParse(id).success).toBe(false),
  );
  it('should_reject_patch_when_no_editable_field_is_supplied', () => {
    expect(patchPostSchema.safeParse({}).success).toBe(false);
  });
  it.each([
    { limit: '0' },
    { limit: '-1' },
    { limit: '1.5' },
    { limit: '51' },
    { limit: '' },
    { limit: ['20', '30'] },
    { cursor: '' },
    { cursor: 'bad' },
    { cursor: 'x'.repeat(2000) },
    { userId: 'invalid id' },
    { user_id: 'alice' },
    { unknown: 'x' },
  ])('should_reject_pagination_when_limit_or_cursor_is_invalid_%#', (query) => {
    expect(postQuerySchema.safeParse(query).success).toBe(false);
  });
  it.each([undefined, null, '', 'a b', 'x'.repeat(129)])(
    'should_reject_creation_when_idempotency_key_is_missing_or_invalid_%#',
    (key) => expect(idempotencyKeySchema.safeParse(key).success).toBe(false),
  );
  it('should_treat_caption_as_text_when_it_contains_html_or_sql_payloads', () => {
    const caption = "<script>alert(1)</script>'; DROP TABLE posts; --";
    expect(createPostSchema.parse({ caption }).caption).toBe(caption);
  });
  it.each(['__proto__', 'constructor', 'prototype'])(
    'should_reject_input_when_object_contains_prototype_pollution_keys_%s',
    (key) => {
      const input: unknown = JSON.parse(`{"${key}":{"isAdmin":true}}`);
      expect(createPostSchema.safeParse(input).success).toBe(false);
      expect(patchPostSchema.safeParse(input).success).toBe(false);
      expect(Object.hasOwn({}, 'isAdmin')).toBe(false);
    },
  );
});
