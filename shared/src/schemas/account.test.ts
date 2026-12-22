import { it, expect } from 'vitest';
import {
  credentialsPatchSchema,
  passwordChangeSchema,
  deleteAccountSchema,
  avatarResponseSchema,
} from '../index.js';

it('should_validate_when_changing_credentials', () => {
  for (const input of [
    {},
    { email: null },
    { email: 'invalid' },
    { username: '__1' },
    { username: 'deleted_user_3' },
    { phone: 'x' },
    { id: 1, username: 'Alice' },
  ])
    expect(credentialsPatchSchema.safeParse(input).success).toBe(false);
  expect(
    credentialsPatchSchema.parse({
      username: ' Alice ',
      email: ' TEST@EXAMPLE.ORG ',
      phone: '06 12 34 56 78',
    }),
  ).toEqual({
    username: 'Alice',
    email: 'test@example.org',
    phone: '+33612345678',
  });
  expect(credentialsPatchSchema.parse({ phone: null })).toEqual({
    phone: null,
  });
});
it('should_guard_when_changing_password_or_avatar', () => {
  for (const newPassword of ['x'.repeat(14), 'a'.repeat(129), '🌍'.repeat(15)])
    expect(
      passwordChangeSchema.safeParse({ currentPassword: 'x', newPassword })
        .success,
    ).toBe(false);
  expect(
    passwordChangeSchema.safeParse({
      currentPassword: 'x',
      newPassword: 'x'.repeat(15),
    }).success,
  ).toBe(true);
  expect(deleteAccountSchema.safeParse({ password: '', id: 1 }).success).toBe(
    false,
  );
  expect(
    avatarResponseSchema.safeParse({ avatarUrl: 'https://other.example/x' })
      .success,
  ).toBe(false);
});
