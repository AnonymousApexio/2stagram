export interface RecoveryMail {
  email: string;
  token: string;
}
type Configuration = Record<string, string | undefined>;
function trustedBase(origin: string) {
  const url = new URL(origin);
  const local =
    url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !local) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error('Origine de récupération invalide.');
  return url;
}

/** Never use the incoming Host header or put recovery credentials into a request path. */
export function recoveryLink(origin: string, mail: RecoveryMail) {
  const link = trustedBase(origin);
  link.pathname = '/reinitialisation';
  link.hash = new URLSearchParams({
    email: mail.email,
    token: mail.token,
  }).toString();
  return link.href;
}

/** Constructs an optional HTTPS mail adapter. No secret is ever written to server logs. */
export function configuredSender(config: Configuration) {
  const {
    RESET_PUBLIC_URL: origin,
    RESET_FROM: from,
    RESEND_API_KEY: key,
  } = config;
  if (!origin && !from && !key) return undefined;
  if (!origin || !from || !key)
    throw new Error('Configuration de récupération incomplète.');
  trustedBase(origin);
  return async (mail: RecoveryMail) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [mail.email],
        subject: '2stagram - Réinitialiser votre mot de passe',
        text:
          'Ouvrez ce lien dans les dix minutes pour choisir un nouveau mot de passe.\n\n' +
          recoveryLink(origin, mail) +
          '\n\nSi vous n’avez pas fait cette demande, ignorez cet e-mail.',
      }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Livraison impossible');
  };
}
