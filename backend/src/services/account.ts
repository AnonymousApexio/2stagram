import {
  credentialsPatchSchema,
  credentialsSchema,
  deleteAccountSchema,
  passwordChangeSchema,
  avatarResponseSchema,
  MAX_AVATAR_BYTES,
} from '@2stagram/shared';
import { fileTypeFromBuffer } from 'file-type';
import type {
  createAccountRepository,
  Owner,
} from '../repositories/account.ts';
import { denied } from '../repositories/account.ts';
import type { createPasswordHasher } from './password-hasher.ts';
import { createPublicationStorageWorkflow } from './publication-storage-workflow.ts';
import type { PublicationRuntime } from '../routes/publications.ts';
import type { InputFile } from './publication-types.ts';
import { PublicationError } from '../lib/publication-errors.ts';

/** Verifies current credentials and compensates media writes on failure. */
export function createAccountService(
  store: ReturnType<typeof createAccountRepository>,
  hasher: ReturnType<typeof createPasswordHasher>,
  runtime: PublicationRuntime,
) {
  const media =
    runtime.service?.mediaWorkflow ??
    createPublicationStorageWorkflow(runtime.dependencies);
  function credentials(owner: Owner, input: unknown) {
    return credentialsSchema.parse(
      store.credentials(owner, credentialsPatchSchema.parse(input)),
    );
  }
  async function prove(owner: Owner, password: string) {
    const { hash } = store.current(owner);
    if (!(await hasher.verify(hash, password))) throw denied();
    return hash;
  }
  async function change(owner: Owner, input: unknown) {
    const { currentPassword, newPassword } = passwordChangeSchema.parse(input);
    const hash = await prove(owner, currentPassword);
    store.secure(owner, hash, await hasher.hash(newPassword));
  }
  async function remove(owner: Owner, input: unknown) {
    const { password } = deleteAccountSchema.parse(input);
    const keys = store.secure(owner, await prove(owner, password));
    for (const key of keys) await media.cleanupKey(key);
  }
  async function upload(
    owner: Owner,
    file: InputFile | undefined,
    signal: AbortSignal,
  ) {
    if (!file?.buffer.length)
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Photo manquante.');
    const type = await fileTypeFromBuffer(file.buffer).catch(() => undefined);
    if (!type || !['image/jpeg', 'image/webp', 'image/png'].includes(type.mime))
      throw new PublicationError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Format refusé.',
      );
    const stored = await media.store(
      { ...file, maxDimension: 512, maxBytes: MAX_AVATAR_BYTES },
      signal,
    );
    let result;
    try {
      signal.throwIfAborted();
      result = store.changeAvatar(owner, stored.key);
    } catch (error) {
      await media.compensate(stored.key);
      throw error;
    }
    media.release(stored.key);
    if (result.avatar) await media.cleanupKey(result.avatar);
    return avatarResponseSchema.parse({
      avatarUrl: '/api/v1/users/' + result.username + '/avatar',
    });
  }
  async function clear(owner: Owner) {
    const previous = store.changeAvatar(owner, null);
    if (previous.avatar) await media.cleanupKey(previous.avatar);
  }
  return { credentials, change, remove, upload, clear, avatar: store.avatar };
}
