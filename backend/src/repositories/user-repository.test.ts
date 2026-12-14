import { afterEach, describe, expect, it } from 'vitest';

import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
} from '../../tests/integration/database-helpers.ts';
import { createUserRepository } from './user-repository.ts';

const databases: ReturnType<typeof createTestDatabase>[] = [];

function openIsolatedDb() {
  const db = createTestDatabase();
  databases.push(db);
  return db;
}

afterEach(() => {
  while (databases.length > 0) {
    databases.pop()?.close();
  }
});

describe('user repository', () => {
  it('should_create_and_find_user_by_id_username_email_and_phone', () => {
    const repo = createUserRepository(openIsolatedDb());
    const created = repo.create({
      username: 'AnaxAB',
      email: 'anax@example.com',
      phone: '+33612345678',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$salt$hash',
    });

    expect(created.id).toBe(1);
    expect(created.username).toBe('AnaxAB');
    expect(created.role).toBe('user');
    expect(repo.findById(1)?.email).toBe('anax@example.com');
    expect(repo.findByUsername('anaxab')?.id).toBe(1);
    expect(repo.findByEmail('anax@example.com')?.id).toBe(1);
    expect(repo.findByPhone('+33612345678')?.id).toBe(1);
    expect(repo.findById(999)).toBeNull();
  });

  it('should_detect_only_active_bans_and_update_password_hash', () => {
    const db = openIsolatedDb();
    insertTwoUsers(db);
    const repo = createUserRepository(db);

    expect(repo.hasActiveBan(1)).toBe(false);

    insertValid(db, 'user_sanctions', {
      user_id: 1,
      moderator_id: 2,
      sanction_type: 'warning',
      reason: 'avertissement',
    });
    expect(repo.hasActiveBan(1)).toBe(false);

    insertValid(db, 'user_sanctions', {
      user_id: 1,
      moderator_id: 2,
      sanction_type: 'ban',
      reason: 'bannissement actif',
    });
    expect(repo.hasActiveBan(1)).toBe(true);

    repo.updatePasswordHash(1, 'new-hash-value');
    expect(repo.findById(1)?.passwordHash).toBe('new-hash-value');
  });
});
