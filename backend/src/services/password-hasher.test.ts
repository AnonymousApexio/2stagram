/**
 * @fileoverview Tests unitaires du hacheur de mots de passe Argon2id.
 *
 * Politique attendue : Argon2id, 19 456 Kio de mémoire, 2 itérations,
 * parallélisme 1, hash au format PHC. Aucune dépendance à la base de données.
 */

import argon2 from 'argon2';
import { describe, expect, it } from 'vitest';

import { createPasswordHasher } from './password-hasher.js';

const PASSWORD = 'correct horse battery staple';
/** Lit les paramètres du hash PHC (m, p, t) sans dépendre de leur ordre. */
function readParameters(hash: string): string[] {
  return (hash.split('$')[3] ?? '').split(',').sort();
}

describe('createPasswordHasher', () => {
  const hasher = createPasswordHasher();

  describe('hash', () => {
    it('should_return_argon2id_phc_hash_when_password_is_hashed', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(hash.startsWith('$argon2id$')).toBe(true);
    });

    it('should_use_policy_parameters_when_password_is_hashed', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(readParameters(hash)).toEqual(['m=19456', 'p=1', 't=2']);
    });

    it('should_not_contain_plain_password_when_password_is_hashed', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(hash).not.toContain(PASSWORD);
    });

    it('should_return_different_hashes_when_same_password_is_hashed_twice', async () => {
      const first = await hasher.hash(PASSWORD);
      const second = await hasher.hash(PASSWORD);
      expect(first).not.toBe(second);
    });
  });

  describe('verify', () => {
    it('should_return_true_when_password_matches', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(await hasher.verify(hash, PASSWORD)).toBe(true);
    });

    it('should_return_false_when_password_is_wrong', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(await hasher.verify(hash, 'wrong password')).toBe(false);
    });

    it('should_return_true_when_password_has_accents_and_inner_spaces', async () => {
      const password = 'une phrase très longue é à ü';
      const hash = await hasher.hash(password);
      expect(await hasher.verify(hash, password)).toBe(true);
    });

    it('should_return_false_when_password_differs_only_by_surrounding_space', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(await hasher.verify(hash, ` ${PASSWORD}`)).toBe(false);
    });

    it('should_reject_when_password_differs_only_after_72_bytes', async () => {
      const prefix = 'a'.repeat(99);
      const hash = await hasher.hash(`${prefix}b`);
      expect(await hasher.verify(hash, `${prefix}b`)).toBe(true);
      expect(await hasher.verify(hash, `${prefix}c`)).toBe(false);
    });

    it('should_return_false_when_hash_is_malformed', async () => {
      expect(await hasher.verify('not-a-phc-hash', PASSWORD)).toBe(false);
    });

    it('should_return_false_when_hash_is_empty', async () => {
      expect(await hasher.verify('', PASSWORD)).toBe(false);
    });
  });

  describe('needsRehash', () => {
    it('should_return_false_when_hash_follows_current_policy', async () => {
      const hash = await hasher.hash(PASSWORD);
      expect(hasher.needsRehash(hash)).toBe(false);
    });

    it('should_return_true_when_hash_uses_weaker_memory_cost', async () => {
      const weakHash = await argon2.hash(PASSWORD, {
        type: argon2.argon2id,
        memoryCost: 4096,
        timeCost: 2,
        parallelism: 1,
      });
      expect(hasher.needsRehash(weakHash)).toBe(true);
    });

    it('should_return_true_when_hash_is_not_argon2id', async () => {
      const argon2iHash = await argon2.hash(PASSWORD, {
        type: argon2.argon2i,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      expect(hasher.needsRehash(argon2iHash)).toBe(true);
    });
  });

  describe('getDummyHash', () => {
    it('should_return_valid_argon2id_hash_when_dummy_hash_is_requested', async () => {
      const dummy = await hasher.getDummyHash();
      expect(dummy.startsWith('$argon2id$')).toBe(true);
      expect(readParameters(dummy)).toEqual(['m=19456', 'p=1', 't=2']);
    });

    it('should_return_same_dummy_hash_when_requested_twice', async () => {
      const first = await hasher.getDummyHash();
      const second = await hasher.getDummyHash();
      expect(second).toBe(first);
    });

    it('should_return_false_when_password_is_verified_against_dummy_hash', async () => {
      const dummy = await hasher.getDummyHash();
      expect(await hasher.verify(dummy, PASSWORD)).toBe(false);
    });
  });
});
