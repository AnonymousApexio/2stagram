import { describe, expect, it, vi } from 'vitest';

import type {
  UserRecord,
  UserRepository,
} from '../repositories/user-repository.ts';
import { AuthServiceError, createAuthService } from './auth-service.ts';
import type { PasswordHasher } from './password-hasher.ts';

function buildUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: 1,
    username: 'AnaxAB',
    email: 'anax@example.com',
    phone: '+33612345678',
    passwordHash: 'stored-hash',
    role: 'user',
    deletedAt: null,
    ...overrides,
  };
}

function createMocks() {
  const repository: UserRepository = {
    create: vi.fn((input) =>
      buildUser({
        username: input.username,
        email: input.email,
        phone: input.phone,
        passwordHash: input.passwordHash,
      }),
    ),
    findById: vi.fn(() => null),
    findByUsername: vi.fn(() => null),
    findByEmail: vi.fn(() => null),
    findByPhone: vi.fn(() => null),
    hasActiveBan: vi.fn(() => false),
    updatePasswordHash: vi.fn(),
  };

  const hasher: PasswordHasher = {
    hash: vi.fn(async () => 'new-argon2id-hash'),
    verify: vi.fn(async () => true),
    needsRehash: vi.fn(() => false),
    getDummyHash: vi.fn(async () => 'dummy-argon2id-hash'),
  };

  return {
    repository,
    hasher,
    service: createAuthService(repository, hasher),
  };
}

describe('auth service', () => {
  it('should_register_account_and_return_public_profile', async () => {
    const { service, repository, hasher } = createMocks();
    const result = await service.register({
      username: 'AnaxAB',
      email: 'anax@example.com',
      password: 'un-mot-de-passe-tres-long-et-sur',
      phone: '+33612345678',
    });

    expect(hasher.hash).toHaveBeenCalledWith(
      'un-mot-de-passe-tres-long-et-sur',
    );
    expect(repository.create).toHaveBeenCalledOnce();
    expect(result).toEqual({
      id: 1,
      username: 'AnaxAB',
      email: 'anax@example.com',
      role: 'user',
    });
  });

  it('should_reject_duplicate_identity_on_register', async () => {
    const { service, repository } = createMocks();
    vi.mocked(repository.findByEmail).mockReturnValue(buildUser());

    await expect(
      service.register({
        username: 'autre_pseudo',
        email: 'anax@example.com',
        password: 'un-mot-de-passe-tres-long-et-sur',
      }),
    ).rejects.toMatchObject({
      name: 'AuthServiceError',
      code: 'IDENTITY_UNAVAILABLE',
    } satisfies Partial<AuthServiceError>);
  });

  it('should_verify_dummy_hash_and_fail_when_account_is_unknown', async () => {
    const { service, hasher } = createMocks();

    await expect(
      service.login({
        identifier: 'inconnu',
        password: 'un-mot-de-passe-quelconque',
      }),
    ).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });

    expect(hasher.getDummyHash).toHaveBeenCalledOnce();
    expect(hasher.verify).toHaveBeenCalledWith(
      'dummy-argon2id-hash',
      'un-mot-de-passe-quelconque',
    );
  });

  it('should_login_by_username_email_or_phone_and_rehash_when_needed', async () => {
    const { service, repository, hasher } = createMocks();
    const user = buildUser();
    vi.mocked(repository.findByUsername).mockReturnValue(user);
    vi.mocked(repository.findByEmail).mockReturnValue(user);
    vi.mocked(repository.findByPhone).mockReturnValue(user);
    vi.mocked(repository.findById).mockReturnValue(user);
    vi.mocked(hasher.needsRehash).mockReturnValue(true);

    const byUsername = await service.login({
      identifier: 'AnaxAB',
      password: 'bon-mot-de-passe-long',
    });
    expect(byUsername.id).toBe(1);
    expect(repository.updatePasswordHash).toHaveBeenCalledWith(
      1,
      'new-argon2id-hash',
    );

    const byEmail = await service.login({
      identifier: 'ANAX@EXAMPLE.COM',
      password: 'bon-mot-de-passe-long',
    });
    expect(byEmail.id).toBe(1);

    const byPhone = await service.login({
      identifier: '06 12 34 56 78',
      password: 'bon-mot-de-passe-long',
    });
    expect(byPhone.id).toBe(1);
  });

  it('should_reject_banned_account_on_login_and_me', async () => {
    const { service, repository } = createMocks();
    const user = buildUser();
    vi.mocked(repository.findByUsername).mockReturnValue(user);
    vi.mocked(repository.findById).mockReturnValue(user);
    vi.mocked(repository.hasActiveBan).mockReturnValue(true);

    await expect(
      service.login({
        identifier: 'AnaxAB',
        password: 'bon-mot-de-passe-long',
      }),
    ).rejects.toMatchObject({
      code: 'AUTHENTICATION_FAILED',
      message: 'Identifiant ou mot de passe incorrect.',
    });

    expect(() => service.getCurrentUser(1)).toThrowError(AuthServiceError);
  });

  it('should_refuse_a_session_when_the_password_changed_during_verification', async () => {
    const { service, repository } = createMocks();
    vi.mocked(repository.findByUsername).mockReturnValue(buildUser());
    vi.mocked(repository.findById).mockReturnValue(
      buildUser({ passwordHash: 'changed' }),
    );
    await expect(
      service.login({ identifier: 'AnaxAB', password: 'a long test password' }),
    ).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
    expect(repository.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('should_include_avatar_url_when_user_has_avatar', () => {
    const { service, repository } = createMocks();
    vi.mocked(repository.findById).mockReturnValue(
      buildUser({ avatarPath: 'avatars/1.webp' }),
    );
    expect(service.getCurrentUser(1)).toMatchObject({
      id: 1,
      username: 'AnaxAB',
      avatarUrl: '/api/v1/users/AnaxAB/avatar',
    });
  });
});
