/**
 * @fileoverview Logique métier de l'authentification : inscription, connexion,
 * résolution d'identifiant unique (D12), re-hachage transparent et contrôle des bans.
 */

import {
  phoneSchema,
  type LoginBody,
  type PublicUser,
  type RegisterBody,
} from '@2stagram/shared';

import type {
  UserRecord,
  UserRepository,
} from '../repositories/user-repository.ts';
import type { PasswordHasher } from './password-hasher.ts';

/** Code d'erreur métier levé par {@link AuthService}. */
export type AuthServiceErrorCode =
  'IDENTITY_UNAVAILABLE' | 'AUTHENTICATION_FAILED';

/**
 * Erreur métier structurée traduite ensuite en réponse HTTP par le contrôleur.
 */
export class AuthServiceError extends Error {
  readonly code: AuthServiceErrorCode;

  constructor(code: AuthServiceErrorCode, message: string) {
    super(message);
    this.name = 'AuthServiceError';
    this.code = code;
  }
}

/** Opérations métier d'authentification. */
export interface AuthService {
  register(input: RegisterBody): Promise<PublicUser>;
  login(input: LoginBody): Promise<PublicUser>;
  getCurrentUser(userId: number): PublicUser;
}

function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    ...(user.avatarPath
      ? { avatarUrl: '/api/v1/users/' + user.username + '/avatar' }
      : {}),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('SQLITE_CONSTRAINT_UNIQUE')
  );
}

function resolveUserByIdentifier(
  repository: UserRepository,
  identifier: string,
): UserRecord | null {
  if (identifier.includes('@')) {
    const normalizedEmail = identifier.normalize('NFC').toLowerCase();
    return repository.findByEmail(normalizedEmail);
  }
  const parsedPhone = phoneSchema.safeParse(identifier);
  if (parsedPhone.success) {
    return repository.findByPhone(parsedPhone.data);
  }
  return repository.findByUsername(identifier);
}

/**
 * Crée le service d'authentification.
 */
export function createAuthService(
  repository: UserRepository,
  passwordHasher: PasswordHasher,
): AuthService {
  return {
    async register(input) {
      const phone = input.phone ?? null;
      const conflict =
        repository.findByUsername(input.username) !== null ||
        repository.findByEmail(input.email) !== null ||
        (phone !== null && repository.findByPhone(phone) !== null);

      if (conflict) {
        throw new AuthServiceError(
          'IDENTITY_UNAVAILABLE',
          'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.',
        );
      }

      const passwordHash = await passwordHasher.hash(input.password);
      try {
        const created = repository.create({
          username: input.username,
          email: input.email,
          phone,
          passwordHash,
        });
        return toPublicUser(created);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new AuthServiceError(
            'IDENTITY_UNAVAILABLE',
            'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.',
          );
        }
        throw error;
      }
    },

    async login(input) {
      const candidate = resolveUserByIdentifier(repository, input.identifier);
      if (!candidate || candidate.deletedAt !== null) {
        const dummyHash = await passwordHasher.getDummyHash();
        await passwordHasher.verify(dummyHash, input.password);
        throw new AuthServiceError(
          'AUTHENTICATION_FAILED',
          'Identifiant ou mot de passe incorrect.',
        );
      }

      const validPassword = await passwordHasher.verify(
        candidate.passwordHash,
        input.password,
      );
      const upgradedHash =
        validPassword && passwordHasher.needsRehash(candidate.passwordHash)
          ? await passwordHasher.hash(input.password)
          : null;

      // The account can change while Argon2 runs. Recheck before writing or signing in.
      const current = validPassword ? repository.findById(candidate.id) : null;
      if (
        !current ||
        current.deletedAt !== null ||
        current.passwordHash !== candidate.passwordHash ||
        repository.hasActiveBan(current.id)
      ) {
        throw new AuthServiceError(
          'AUTHENTICATION_FAILED',
          'Identifiant ou mot de passe incorrect.',
        );
      }
      if (upgradedHash) repository.updatePasswordHash(current.id, upgradedHash);
      return toPublicUser(current);
    },

    getCurrentUser(userId) {
      const user = repository.findById(userId);
      if (
        !user ||
        user.deletedAt !== null ||
        repository.hasActiveBan(user.id)
      ) {
        throw new AuthServiceError(
          'AUTHENTICATION_FAILED',
          'Session invalide ou expirée.',
        );
      }
      return toPublicUser(user);
    },
  };
}
