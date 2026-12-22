/**
 * @fileoverview Argon2id password hasher.
 *
 * OWASP policy: Argon2id, 19,456 KiB memory, 2 iterations, parallelism 1.
 * Only the PHC-formatted hash is exposed (salt and parameters are embedded).
 * Passwords are never normalized or truncated.
 */

import { randomBytes } from 'node:crypto';

import argon2 from 'argon2';

/** Password hashing policy parameters. */
const POLICY = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** PHC prefix of an Argon2id hash. */
const ARGON2ID_PREFIX = '$argon2id$';

/** Hashing operations used by the authentication service. */
export interface PasswordHasher {
  /** Hashes a password and returns the PHC-formatted digest. */
  hash(password: string): Promise<string>;
  /** Returns `true` when the password matches; `false` for invalid hashes. */
  verify(hash: string, password: string): Promise<boolean>;
  /** Returns `true` when the hash no longer matches the active policy. */
  needsRehash(hash: string): boolean;
  /**
   * Valid dummy hash computed once and verified for unknown accounts so
   * response timing does not reveal account existence.
   */
  getDummyHash(): Promise<string>;
}

/**
 * Creates an Argon2id password hasher.
 * @returns A database-independent password hasher.
 */
export function createPasswordHasher(): PasswordHasher {
  let dummyHash: Promise<string> | undefined;

  return {
    hash(password) {
      return argon2.hash(password, POLICY);
    },

    async verify(hash, password) {
      try {
        return await argon2.verify(hash, password);
      } catch {
        // Empty or malformed hash: reject without throwing to the caller.
        return false;
      }
    },

    needsRehash(hash) {
      if (!hash.startsWith(ARGON2ID_PREFIX)) return true;
      try {
        return argon2.needsRehash(hash, POLICY);
      } catch {
        return true;
      }
    },

    getDummyHash() {
      dummyHash ??= argon2
        .hash(randomBytes(32).toString('hex'), POLICY)
        .catch((error: unknown) => {
          dummyHash = undefined;
          throw error;
        });
      return dummyHash;
    },
  };
}
