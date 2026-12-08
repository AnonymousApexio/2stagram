/**
 * @fileoverview Hacheur de mots de passe Argon2id.
 *
 * Politique (OWASP) : Argon2id, 19 456 Kio de mémoire, 2 itérations,
 * parallélisme 1. Seul le hash au format PHC est exposé : le sel et les
 * paramètres y sont inclus. Aucune normalisation ni troncature du mot de passe.
 */

import { randomBytes } from 'node:crypto';

import argon2 from 'argon2';

/** Paramètres de la politique de hachage. */
const POLICY = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Préfixe PHC d'un hash Argon2id. */
const ARGON2ID_PREFIX = '$argon2id$';

/** Opérations de hachage utilisées par le service d'authentification. */
export interface PasswordHasher {
  /** Hache un mot de passe et renvoie le hash au format PHC. */
  hash(password: string): Promise<string>;
  /** Renvoie `true` si le mot de passe correspond ; `false` si le hash est invalide. */
  verify(hash: string, password: string): Promise<boolean>;
  /** Renvoie `true` si le hash ne suit pas la politique actuelle. */
  needsRehash(hash: string): boolean;
  /**
   * Hash factice valide, calculé une seule fois. Vérifié pour un compte
   * inconnu afin que le temps de réponse ne révèle pas son absence.
   */
  getDummyHash(): Promise<string>;
}

/**
 * Crée un hacheur Argon2id.
 * @returns Un hacheur indépendant de toute base de données.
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
        // Hash vide ou mal formé : refus, jamais d'exception vers l'appelant.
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
