import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createTestDatabase, insertValid } from './database-helpers.ts';
import { createAccountRepository } from '../../src/repositories/account.ts';
import { readAvatar } from '../../src/repositories/avatar.ts';

it('should_reject_a_stale_password_proof_when_hash_changed', () => {
  const db = createTestDatabase();
  try {
    const owner = { id: 1, sid: randomUUID() };
    insertValid(db, 'users');
    insertValid(db, 'sessions', {
      sid: owner.sid,
      expires_at: new Date(Date.now() + 60000).toISOString(),
    });
    const store = createAccountRepository(db);
    expect(() => store.secure(owner, 'obsolete')).toThrow(
      'Vérification impossible.',
    );
    expect(store.current(owner).username).toBe('kleiton');
  } finally {
    db.close();
  }
});
it('should_surface_configuration_errors_when_media_root_is_invalid', async () => {
  await expect(
    readAvatar('test-results/invalid\0root', randomUUID() + '.webp'),
  ).rejects.toMatchObject({ code: 'ERR_INVALID_ARG_VALUE' });
});
