import { randomUUID } from 'node:crypto';

/** Creates three fresh identities in memory for a single grouped run. */
export default function prepareMembers() {
  for (const role of ['desktop', 'mobile', 'peer']) {
    process.env['E2E_USER_' + role] =
      'test' + randomUUID().replaceAll('-', '').slice(0, 12);
    process.env['E2E_PASS_' + role] = randomUUID();
  }
}
