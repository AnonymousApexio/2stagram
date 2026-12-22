import { randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { once } from 'node:events';
import {
  recoveryLink,
  type RecoveryMail,
} from '../backend/src/services/recovery-email.ts';

/** Operator-only mail sink for the local demo. The file contains no email or reset link. */
export async function demoMailbox(data: string, origin: string) {
  const secret = randomBytes(32).toString('hex');
  const inbox = new Map<string, { url: string; until: number }>();
  const purge = () => {
    for (const [key, value] of inbox)
      if (value.until <= Date.now()) inbox.delete(key);
  };
  const channel = createServer((socket) => {
    socket.setTimeout(3000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let request = '';
    socket.on('data', (part) => {
      request += part.toString('utf8');
      if (request.length > 512) {
        socket.destroy();
        return;
      }
      if (!request.includes('\n')) return;
      const [provided, address] = request.trim().split(' ');
      if (
        !provided ||
        !address ||
        Buffer.byteLength(provided) !== secret.length ||
        !timingSafeEqual(Buffer.from(provided), Buffer.from(secret))
      ) {
        socket.destroy();
        return;
      }
      purge();
      const mail = inbox.get(address);
      inbox.delete(address);
      socket.end(mail?.url ?? '');
    });
  });
  channel.listen(0, '127.0.0.1');
  await once(channel, 'listening');
  const address = channel.address();
  if (!address || typeof address === 'string')
    throw new Error('Boîte locale indisponible.');
  const mailboxFile = join(data, '.mailbox');
  rmSync(mailboxFile, { force: true });
  writeFileSync(mailboxFile, JSON.stringify({ port: address.port, secret }), {
    flag: 'wx',
    mode: 0o600,
  });
  channel.unref();
  const timer = setInterval(purge, 60000);
  timer.unref();
  return {
    send: async (mail: RecoveryMail) => {
      purge();
      if (inbox.size >= 256 && !inbox.has(mail.email))
        throw new Error('Boîte locale pleine.');
      inbox.set(mail.email, {
        url: recoveryLink(origin, mail),
        until: Date.now() + 600000,
      });
    },
    close: () => {
      clearInterval(timer);
      inbox.clear();
      channel.close();
      rmSync(mailboxFile, { force: true });
    },
  };
}
