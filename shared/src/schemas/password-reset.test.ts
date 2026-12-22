import { it, expect } from 'vitest';
import {
  forgotPasswordSchema,
  forgotPasswordResponseSchema,
  resetPasswordSchema,
} from '../index.js';

it('should_normalize_when_requesting_recovery', () => {
  expect(forgotPasswordSchema.parse({ email: ' Alice@Example.test ' })).toEqual(
    { email: 'alice@example.test' },
  );
  for (const email of [
    null,
    undefined,
    '',
    'a',
    'a'.repeat(260) + '@example.test',
  ])
    expect(forgotPasswordSchema.safeParse({ email }).success).toBe(false);
  expect(
    forgotPasswordSchema.safeParse({ email: 'a@example.org', token: 'extra' })
      .success,
  ).toBe(false);
  expect(
    forgotPasswordResponseSchema.safeParse({ message: 'ok' }).success,
  ).toBe(true);
  expect(
    forgotPasswordResponseSchema.safeParse({ message: 'ok', token: 'extra' })
      .success,
  ).toBe(false);
});
it('should_enforce_auth_policy_when_resetting', () => {
  const data = {
    email: 'a@example.test',
    token: 'x'.repeat(43),
    newPassword: 'é'.repeat(15),
  };
  expect(resetPasswordSchema.safeParse(data).success).toBe(true);
  for (const patch of [
    { email: null },
    { newPassword: 'a'.repeat(14) },
    { newPassword: 'a'.repeat(129) },
    { newPassword: 'a'.repeat(15) + '😀' },
    { token: '' },
    { token: null },
    { token: undefined },
    { token: 'a'.repeat(129) },
    { userId: 1 },
  ])
    expect(resetPasswordSchema.safeParse({ ...data, ...patch }).success).toBe(
      false,
    );
});
