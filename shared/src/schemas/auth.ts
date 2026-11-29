/**
 * @fileoverview Contrat source de l'authentification de 2stagram.
 *
 * Ce fichier définit les schémas Zod (v4) partagés entre le backend et le
 * frontend. Le fichier docs/api/auth.openapi.json est généré depuis ces schémas
 * et ne doit pas être modifié à la main.
 *
 * Dépendances : `zod` et `libphonenumber-js` (à installer dans `shared/` avec
 * `npm install libphonenumber-js -w @2stagram/shared`).
 */

import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Rôles reconnus (CHECK SQLite + Convention 5.1). Le terme « modo » est proscrit. */
export const USER_ROLES = ['user', 'moderator', 'admin'] as const;

/** Préfixe réservé aux comptes anonymisés. */
export const RESERVED_USERNAME_PREFIX = 'deleted_user_';

/** Pays par défaut pour interpréter un numéro saisi sans indicatif. */
const DEFAULT_PHONE_COUNTRY = 'FR';

/** Bornes des champs. */
const USERNAME_MIN = 3;
const USERNAME_MAX = 30;
const EMAIL_MAX = 254;
const PASSWORD_MIN = 15;
const PASSWORD_MAX = 128;
const IDENTIFIER_MAX = 254;
const RESET_TOKEN_MAX = 256;

/** Lettres, chiffres et tiret bas uniquement : exclut points, accents et émojis. */
const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

/** Au moins une lettre (D55). */
const HAS_LETTER_PATTERN = /[a-zA-Z]/;

/** Blocs pictographiques Unicode (émojis), formellement refusés. */
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

// ---------------------------------------------------------------------------
// Champs
// ---------------------------------------------------------------------------

/**
 * Nom d'utilisateur.
 *
 * Les majuscules sont conservées à l'affichage ; l'unicité insensible à la casse
 * est garantie en base par `COLLATE NOCASE`, pas ici.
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
 * Adresse email : espaces retirés, 254 caractères max, normalisation Unicode NFC
 * puis minuscules, puis validation. Compatible avec `CHECK (email = LOWER(email))`.
 */
export const emailSchema = z
  .string()
  .trim()
  .max(EMAIL_MAX)
  .transform((value) => value.normalize('NFC').toLowerCase())
  .pipe(z.email());

/**
 * Numéro de téléphone : accepté dans toute écriture usuelle, converti au format
 * international E.164 (ex. `+33612345678`). Rejeté s'il est invalide.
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
 * Mot de passe : 15 à 128 caractères, aucune règle de composition, émojis refusés.
 * Aucune normalisation, aucun trim, aucune troncature : accents et espaces
 * internes sont conservés tels quels.
 */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN)
  .max(PASSWORD_MAX)
  .refine((value) => !EMOJI_PATTERN.test(value), 'Les émojis sont refusés.');

/**
 * Mot de passe saisi à la connexion : on ne rejoue pas la politique de création
 * (une erreur de format ne doit pas se distinguer d'un mauvais mot de passe).
 * Seules les bornes techniques sont contrôlées.
 */
export const loginPasswordSchema = z.string().min(1).max(PASSWORD_MAX);

/** Identifiant de connexion unique : pseudo, email ou téléphone (résolu côté serveur, D12). */
export const identifierSchema = z.string().trim().min(1).max(IDENTIFIER_MAX);

/** Jeton de réinitialisation reçu par email (en clair ici, jamais persisté tel quel). */
export const resetTokenSchema = z.string().trim().min(1).max(RESET_TOKEN_MAX);

// ---------------------------------------------------------------------------
// Corps de requêtes (objets stricts : toute propriété inconnue est refusée)
// ---------------------------------------------------------------------------

/** POST /api/v1/auth/register : email obligatoire, téléphone facultatif. */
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

/** POST /api/v1/auth/logout : corps absent ou `{}`. */
export const logoutBodySchema = z.strictObject({}).optional();

/** POST /api/v1/auth/forgot-password (route différée, issue #52). */
export const forgotPasswordBodySchema = z.strictObject({
  email: emailSchema,
});

/** POST /api/v1/auth/reset-password (route différée, issue #52). */
export const resetPasswordBodySchema = z.strictObject({
  email: emailSchema,
  token: resetTokenSchema,
  newPassword: passwordSchema,
});

/** Aucun paramètre de query n'est accepté sur les routes d'authentification. */
export const emptyQuerySchema = z.strictObject({});

// ---------------------------------------------------------------------------
// Réponses
// ---------------------------------------------------------------------------

/**
 * Compte public, sans enveloppe `user`. L'identifiant est l'entier de la base
 * (Convention 10.3 : pas d'UUID). Mot de passe, hash et identifiant de session
 * n'apparaissent jamais ici : les propriétés inconnues sont retirées au parsing.
 */
export const publicUserSchema = z.object({
  id: z.number().int().positive(),
  username: z.string(),
  email: z.string(),
  role: z.enum(USER_ROLES),
});

/** Codes d'erreur publics de l'API d'authentification (liste du ticket #62). */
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

/** Format d'erreur `{ code, message, details }` ; `details` vaut `null` par défaut. */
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
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
