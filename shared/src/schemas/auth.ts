/**
 * @fileoverview Shared authentication contract for 2stagram.
 *
 * Defines Zod (v4) schemas shared between backend and frontend.
 */

import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Allowed roles (SQLite CHECK + Convention 5.1). */
export const USER_ROLES = ['user', 'moderator', 'admin'] as const;

/** Reserved prefix for anonymized accounts. */
export const RESERVED_USERNAME_PREFIX = 'deleted_user_';

/** Default country used to parse phone numbers without a country code. */
const DEFAULT_PHONE_COUNTRY = 'FR';

/** Field bounds. */
const USERNAME_MIN = 3;
const USERNAME_MAX = 30;
const EMAIL_MAX = 254;
const PASSWORD_MIN = 15;
const PASSWORD_MAX = 128;
const IDENTIFIER_MAX = 254;

/** Letters, digits and underscores only: excludes dots, accents and emojis. */
const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

/** At least one letter (D55). */
const HAS_LETTER_PATTERN = /[a-zA-Z]/;

/** Unicode pictographic blocks (emojis), explicitly forbidden. */
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

/**
 * Username.
 *
 * Case is preserved for display; case-insensitive uniqueness is enforced in
 * SQLite with `COLLATE NOCASE`, not here.
 */
export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(USERNAME_PATTERN, 'Lettres, chiffres et tiret bas uniquement.')
  .regex(HAS_LETTER_PATTERN, 'Doit contenir au moins une lettre.')
  .refine(
    (value) => !value.toLowerCase().startsWith(RESERVED_USERNAME_PREFIX),
    'Ce préfixe est réservé.',
  );

/**
 * Email address: trimmed, max 254 chars, NFC-normalized and lowercased,
 * then validated. Matches `CHECK (email = LOWER(email))`.
 */
export const emailSchema = z
  .string()
  .trim()
  .max(EMAIL_MAX)
  .transform((value) => value.normalize('NFC').toLowerCase())
  .pipe(z.email());

/**
 * Phone number: accepted in common formats and converted to international
 * E.164 (e.g. `+33612345678`). Rejected when invalid.
 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const parsed = parsePhoneNumberFromString(value, DEFAULT_PHONE_COUNTRY);
    if (!parsed || !parsed.isValid()) {
      ctx.issues.push({
        code: 'custom',
        message: 'Numéro de téléphone invalide.',
        input: value,
      });
      return z.NEVER;
    }
    return parsed.format('E.164');
  });

/**
 * Password: 15 to 128 characters, no composition rules, emojis rejected.
 * No normalization, trimming or truncation: accents and spaces are preserved.
 */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN)
  .max(PASSWORD_MAX)
  .refine((value) => !EMOJI_PATTERN.test(value), 'Les émojis sont refusés.');

/**
 * Login password: creation policy is not replayed so format errors do not
 * distinguish from wrong passwords. Only technical bounds are enforced.
 */
export const loginPasswordSchema = z.string().min(1).max(PASSWORD_MAX);

/** Single login identifier: username, email or phone (resolved server-side, D12). */
export const identifierSchema = z.string().trim().min(1).max(IDENTIFIER_MAX);

// ---------------------------------------------------------------------------
// Request bodies (strict objects: unknown properties are rejected)
// ---------------------------------------------------------------------------

/** POST /api/v1/auth/register: email required, phone optional. */
export const registerBodySchema = z.strictObject({
  username: usernameSchema,
  password: passwordSchema,
  email: emailSchema,
  phone: phoneSchema.optional(),
});

/** POST /api/v1/auth/login */
export const loginBodySchema = z.strictObject({
  identifier: identifierSchema,
  password: loginPasswordSchema,
});

/** POST /api/v1/auth/logout: empty body or `{}`. */
export const logoutBodySchema = z.strictObject({}).optional();

/** No query parameters are accepted on authentication routes. */
export const emptyQuerySchema = z.strictObject({});

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/**
 * Public account payload without a `user` wrapper. The identifier is the
 * database integer (Convention 10.3: no UUID). Passwords, hashes and session
 * IDs are never exposed: unknown properties are stripped on parse.
 */
export const publicUserSchema = z.object({
  id: z.number().int().positive(),
  username: z.string(),
  email: z.string(),
  role: z.enum(USER_ROLES),
  avatarUrl: z.string().nullable().optional(),
});

/** Public error codes of the authentication API. */
export const AUTH_ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_JSON',
  'AUTHENTICATION_FAILED',
  'CSRF_REJECTED',
  'FORBIDDEN',
  'IDENTITY_UNAVAILABLE',
  'BODY_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;

/** Error envelope `{ code, message, details }`; `details` defaults to `null`. */
export const apiErrorSchema = z.object({
  code: z.enum(AUTH_ERROR_CODES),
  message: z.string(),
  details: z.unknown().nullable(),
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type UserRole = (typeof USER_ROLES)[number];
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];
export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
