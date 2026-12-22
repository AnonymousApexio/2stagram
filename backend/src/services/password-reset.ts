import { createHash, randomBytes } from 'node:crypto';
import type { ResetPassword } from '@2stagram/shared';
import type { createResetStore } from '../repositories/password-reset.ts';
import type { PasswordHasher } from './password-hasher.ts';

export type SendResetEmail = (payload: {
  email: string;
  token: string;
}) => Promise<void>;
function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

/** Prepares a one-use capability without passing it to the HTTP serializer. */
export function createPasswordReset(
  store: ReturnType<typeof createResetStore>,
  hasher: PasswordHasher,
  send: SendResetEmail,
) {
  function prepare(email: string) {
    const token = randomBytes(32).toString('base64url');
    const hash = digest(token);
    const issued = store.issue(email, hash);
    return async () => {
      if (!issued || !store.find(email, hash)) return;
      try {
        await send({ email, token });
      } catch {
        // Discard transport errors entirely, including any embedded URL.
        store.discard(hash);
      }
    };
  }
  async function reset({ email, token, newPassword }: ResetPassword) {
    const hash = digest(token);
    if (!store.find(email, hash)) return false;
    const passwordHash = await hasher.hash(newPassword);
    // Recheck after the asynchronous hash, inside the write lock.
    return store.consume(email, hash, passwordHash);
  }
  return { prepare, reset };
}
