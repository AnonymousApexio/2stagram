import { it, expect, vi, afterEach } from 'vitest';
import { configuredSender, recoveryLink } from './recovery-email.ts';
const input = { email: 'membre+test@example.test', token: 'A'.repeat(43) };
afterEach(() => vi.unstubAllGlobals());
it('should_never_use_an_untrusted_origin_or_incomplete_delivery_configuration', () => {
  expect(configuredSender({})).toBeUndefined();
  expect(() => configuredSender({ RESET_FROM: 'example' })).toThrow();
  expect(() =>
    configuredSender({
      RESET_FROM: 'me@example.test',
      RESEND_API_KEY: 'fake',
      RESET_PUBLIC_URL: 'http://outside.test',
    }),
  ).toThrow();
  expect(() =>
    recoveryLink('https://outside.test/other?test=1', input),
  ).toThrow();
});
it('should_deliver_a_private_link_in_a_fragment_only', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  const deliver = configuredSender({
    RESEND_API_KEY: 'fake',
    RESET_FROM: 'me@example.test',
    RESET_PUBLIC_URL: 'https://demo.example.test',
  });
  await deliver?.(input);
  expect(fetch).toHaveBeenCalledOnce();
  const [url, opts] = fetch.mock.calls[0] ?? [];
  expect(url).toBe('https://api.resend.com/emails');
  const body = JSON.parse(opts.body);
  expect(body.to).toEqual([input.email]);
  const link = new URL(recoveryLink('https://demo.example.test', input));
  expect(body.text).toContain(link.href);
  expect(link.search).toBe('');
  expect(link.pathname).toBe('/reinitialisation');
  const values = new URLSearchParams(link.hash.slice(1));
  expect(values.get('token')).toBe(input.token);
  expect(values.get('email')).toBe(input.email);
  fetch.mockResolvedValue(new Response('secret', { status: 500 }));
  await expect(deliver?.(input)).rejects.toThrow('Livraison impossible');
});
