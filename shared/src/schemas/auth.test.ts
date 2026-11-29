/**
 * @fileoverview Tests unitaires des schémas d'authentification (PR 1 de #62).
 *
 * Nommage : should_X_when_Y. Aucune dépendance à la base de données.
 */

import { describe, expect, it } from 'vitest';

import {
  apiErrorSchema,
  emailSchema,
  emptyQuerySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  loginPasswordSchema,
  logoutBodySchema,
  passwordSchema,
  phoneSchema,
  publicUserSchema,
  registerBodySchema,
  resetPasswordBodySchema,
  usernameSchema,
} from './auth.js';

const VALID_PASSWORD = 'a'.repeat(15);

describe('usernameSchema', () => {
  it('should_keep_case_when_username_is_valid', () => {
    expect(usernameSchema.parse('Kleiton')).toBe('Kleiton');
  });

  it('should_trim_surrounding_spaces_when_username_has_them', () => {
    expect(usernameSchema.parse('  Kleiton  ')).toBe('Kleiton');
  });

  it.each([['k_12345'], ['abc'], ['a'.repeat(30)]])(
    'should_accept_username_when_valid (%s)',
    (value) => {
      expect(usernameSchema.safeParse(value).success).toBe(true);
    },
  );

  it.each([
    ['empty', ''],
    ['too short', 'ab'],
    ['too long', 'a'.repeat(31)],
    ['dot', 'kle.iton'],
    ['accent', 'kléiton'],
    ['dash', 'kle-iton'],
    ['space inside', 'kle iton'],
    ['emoji', 'kle😀iton'],
    ['digits only', '12345'],
    ['underscores only', '___'],
    ['digits and underscore only', '123_'],
    ['reserved prefix', 'deleted_user_5'],
    ['reserved prefix uppercase', 'DELETED_USER_5'],
  ])('should_reject_username_when_%s', (label, value) => {
    expect(usernameSchema.safeParse(value).success).toBe(false);
  });
});

describe('emailSchema', () => {
  it('should_lowercase_and_trim_when_email_has_uppercase_and_spaces', () => {
    expect(emailSchema.parse('  Louis@Example.FR ')).toBe('louis@example.fr');
  });

  it.each([
    ['empty', ''],
    ['double at', 'a@@b.fr'],
    ['no at', 'pas un mail'],
    ['inner space', 'a b@test.fr'],
    ['over 254 characters', `${'a'.repeat(250)}@test.fr`],
  ])('should_reject_email_when_%s', (label, value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });
});

describe('phoneSchema', () => {
  it.each([['06 12 34 56 78'], ['+33 6 12 34 56 78'], ['0612345678']])(
    'should_convert_to_e164_when_phone_is_written_as_%s',
    (value) => {
      expect(phoneSchema.parse(value)).toBe('+33612345678');
    },
  );

  it.each([
    ['empty', ''],
    ['letters', 'abcdefghij'],
    ['too short', '123'],
  ])('should_reject_phone_when_%s', (label, value) => {
    expect(phoneSchema.safeParse(value).success).toBe(false);
  });
});

describe('passwordSchema', () => {
  it.each([
    ['15 characters', 'a'.repeat(15)],
    ['128 characters', 'a'.repeat(128)],
  ])('should_accept_password_when_%s', (label, value) => {
    expect(passwordSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ['14 characters', 'a'.repeat(14)],
    ['129 characters', 'a'.repeat(129)],
    ['empty', ''],
  ])('should_reject_password_when_%s', (label, value) => {
    expect(passwordSchema.safeParse(value).success).toBe(false);
  });

  it('should_reject_password_when_it_contains_an_emoji', () => {
    expect(passwordSchema.safeParse('motdepasse1234😀').success).toBe(false);
  });

  it('should_keep_accents_and_spaces_untouched_when_password_is_valid', () => {
    const value = '  une phrase très longue é  ';
    expect(passwordSchema.parse(value)).toBe(value);
  });
});

describe('loginPasswordSchema', () => {
  it('should_accept_short_password_when_logging_in', () => {
    expect(loginPasswordSchema.safeParse('x').success).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['129 characters', 'a'.repeat(129)],
  ])('should_reject_login_password_when_%s', (label, value) => {
    expect(loginPasswordSchema.safeParse(value).success).toBe(false);
  });
});

describe('registerBodySchema', () => {
  const base = {
    username: 'Louis_2',
    password: VALID_PASSWORD,
    email: 'Louis@Example.fr',
  };

  it('should_accept_body_when_only_email_is_given_as_contact', () => {
    const parsed = registerBodySchema.parse(base);
    expect(parsed.email).toBe('louis@example.fr');
    expect(parsed.phone).toBeUndefined();
  });

  it('should_store_phone_as_e164_when_email_and_phone_are_given', () => {
    const parsed = registerBodySchema.parse({
      ...base,
      phone: '06 12 34 56 78',
    });
    expect(parsed.phone).toBe('+33612345678');
  });

  it('should_reject_body_when_email_is_missing_even_with_phone', () => {
    const result = registerBodySchema.safeParse({
      username: base.username,
      password: base.password,
      phone: '06 12 34 56 78',
    });
    expect(result.success).toBe(false);
  });

  it('should_reject_body_when_password_is_missing', () => {
    expect(
      registerBodySchema.safeParse({
        username: base.username,
        email: base.email,
      }).success,
    ).toBe(false);
  });

  it('should_reject_body_when_role_is_sent_by_client', () => {
    expect(
      registerBodySchema.safeParse({ ...base, role: 'admin' }).success,
    ).toBe(false);
  });

  it('should_reject_body_when_phone_is_invalid', () => {
    expect(
      registerBodySchema.safeParse({ ...base, phone: 'abc' }).success,
    ).toBe(false);
  });

  it('should_reject_body_when_value_is_null', () => {
    expect(
      registerBodySchema.safeParse({ ...base, username: null }).success,
    ).toBe(false);
  });
});

describe('loginBodySchema', () => {
  it('should_trim_identifier_when_it_has_surrounding_spaces', () => {
    const parsed = loginBodySchema.parse({
      identifier: '  Kleiton  ',
      password: 'x',
    });
    expect(parsed.identifier).toBe('Kleiton');
  });

  it('should_reject_body_when_identifier_is_empty', () => {
    expect(
      loginBodySchema.safeParse({ identifier: '  ', password: 'x' }).success,
    ).toBe(false);
  });

  it('should_reject_body_when_unknown_property_is_present', () => {
    expect(
      loginBodySchema.safeParse({
        identifier: 'Kleiton',
        password: 'x',
        remember: true,
      }).success,
    ).toBe(false);
  });
});

describe('logoutBodySchema', () => {
  it.each([
    ['absent', undefined],
    ['empty object', {}],
  ])('should_accept_logout_body_when_%s', (label, value) => {
    expect(logoutBodySchema.safeParse(value).success).toBe(true);
  });

  it('should_reject_logout_body_when_it_has_a_property', () => {
    expect(logoutBodySchema.safeParse({ all: true }).success).toBe(false);
  });
});

describe('forgotPasswordBodySchema', () => {
  it('should_normalize_email_when_forgot_password_is_requested', () => {
    expect(
      forgotPasswordBodySchema.parse({ email: 'Louis@Example.FR' }).email,
    ).toBe('louis@example.fr');
  });

  it('should_reject_body_when_unknown_property_is_present', () => {
    expect(
      forgotPasswordBodySchema.safeParse({ email: 'a@b.fr', extra: 1 }).success,
    ).toBe(false);
  });
});

describe('resetPasswordBodySchema', () => {
  const base = {
    email: 'a@b.fr',
    token: 'token-value',
    newPassword: VALID_PASSWORD,
  };

  it('should_accept_body_when_all_fields_are_valid', () => {
    expect(resetPasswordBodySchema.safeParse(base).success).toBe(true);
  });

  it('should_reject_body_when_new_password_is_too_short', () => {
    expect(
      resetPasswordBodySchema.safeParse({ ...base, newPassword: 'court' })
        .success,
    ).toBe(false);
  });

  it('should_reject_body_when_token_is_missing', () => {
    expect(
      resetPasswordBodySchema.safeParse({
        email: base.email,
        newPassword: base.newPassword,
      }).success,
    ).toBe(false);
  });
});

describe('emptyQuerySchema', () => {
  it('should_accept_query_when_it_is_empty', () => {
    expect(emptyQuerySchema.safeParse({}).success).toBe(true);
  });

  it('should_reject_query_when_it_has_a_parameter', () => {
    expect(emptyQuerySchema.safeParse({ page: '1' }).success).toBe(false);
  });
});

describe('publicUserSchema', () => {
  const base = {
    id: 1,
    username: 'Kleiton',
    email: 'k@example.fr',
    role: 'user',
  };

  it('should_accept_public_user_when_id_is_a_number', () => {
    expect(publicUserSchema.safeParse(base).success).toBe(true);
  });

  it('should_reject_public_user_when_id_is_a_string', () => {
    expect(publicUserSchema.safeParse({ ...base, id: '1' }).success).toBe(
      false,
    );
  });

  it.each([['modo'], ['superadmin']])(
    'should_reject_public_user_when_role_is_%s',
    (role) => {
      expect(publicUserSchema.safeParse({ ...base, role }).success).toBe(false);
    },
  );

  it('should_strip_secret_fields_when_parsing_public_user', () => {
    const parsed = publicUserSchema.parse({
      ...base,
      passwordHash: 'secret',
      sessionId: 'sid',
    });
    expect(parsed).toEqual(base);
  });
});

describe('apiErrorSchema', () => {
  it('should_accept_error_when_details_is_null', () => {
    expect(
      apiErrorSchema.safeParse({
        code: 'RATE_LIMITED',
        message: 'Trop de tentatives.',
        details: null,
      }).success,
    ).toBe(true);
  });

  it('should_reject_error_when_code_is_unknown', () => {
    expect(
      apiErrorSchema.safeParse({
        code: 'SOMETHING_ELSE',
        message: 'x',
        details: null,
      }).success,
    ).toBe(false);
  });
});
