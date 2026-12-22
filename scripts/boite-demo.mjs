// This local tool is never served by the application.
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@') || /\s/.test(email)) {
  console.error(
    'Utilisation : node scripts/boite-demo.mjs adresse@example.test',
  );
  process.exitCode = 1;
} else {
  try {
    const { port, secret } = JSON.parse(readFileSync('data/.mailbox', 'utf8'));
    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      typeof secret !== 'string'
    )
      throw new Error();
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(secret + ' ' + email + '\n'),
    );
    socket.setTimeout(4000, () => socket.destroy(new Error()));
    let body = '';
    socket.on('data', (chunk) => {
      body += chunk.toString('utf8');
    });
    socket.on('end', () =>
      console.log(body || 'Aucun message disponible pour cette adresse.'),
    );
    socket.on('error', () => {
      console.error('Boîte de démonstration inactive.');
      process.exitCode = 1;
    });
  } catch {
    console.error('Boîte de démonstration inactive.');
    process.exitCode = 1;
  }
}
