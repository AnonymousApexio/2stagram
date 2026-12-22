import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  fetchMock,
  renderApp,
  jsonResponse,
  requestsTo,
} from './auth-test-utils';
const email = 'membre@example.test';
const token = 'a'.repeat(43);
const password = 'mot-de-passe-nouveau';
const path = '/reinitialisation#' + new URLSearchParams({ email, token });
function fill(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('should_show_neutral_feedback_and_submit_once_when_asking_for_a_link', async () => {
  renderApp('/connexion');
  fireEvent.click(screen.getByRole('link', { name: 'Mot de passe oublié ?' }));
  await screen.findByLabelText('Adresse e-mail');
  fill('Adresse e-mail', 'incorrect');
  click('Envoyer le lien');
  await screen.findByRole('alert');
  expect(fetchMock).not.toHaveBeenCalled();
  fill('Adresse e-mail', email);
  fetchMock.mockResolvedValue(
    jsonResponse(200, {
      message:
        'Si un compte est associé à cette adresse, vous recevrez un lien de réinitialisation.',
    }),
  );
  const submit = screen.getByRole('button', { name: 'Envoyer le lien' });
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByText(/Si un compte/);
  expect(requestsTo('/auth/forgot-password')).toEqual([{ email }]);
});
it('should_remove_the_fragment_and_confirm_password_before_sending', async () => {
  const router = renderApp(path);
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  fill('Nouveau mot de passe', 'court');
  click('Réinitialiser le mot de passe');
  await screen.findByRole('alert');
  expect(fetchMock).not.toHaveBeenCalled();
  fill('Nouveau mot de passe', password);
  fill('Confirmer le mot de passe', 'autre');
  click('Réinitialiser le mot de passe');
  await screen.findByText(/ne correspondent pas/);
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  fill('Confirmer le mot de passe', password);
  click('Réinitialiser le mot de passe');
  await screen.findByText(/Mot de passe réinitialisé/);
  expect(requestsTo('/auth/reset-password')).toEqual([
    { email, token, newPassword: password },
  ]);
  expect(router.state.location.pathname).toBe('/connexion');
});
it.each([401, 429, 503, 500])(
  'should_keep_public_recovery_accessible_after_%i',
  async (status) => {
    const router = renderApp(path);
    fetchMock.mockResolvedValue(
      jsonResponse(status, {
        code: 'AUTHENTICATION_FAILED',
        message: 'Interne',
      }),
    );
    fill('Nouveau mot de passe', password);
    fill('Confirmer le mot de passe', password);
    click('Réinitialiser le mot de passe');
    await screen.findByRole('alert');
    expect(screen.queryByText('Interne')).toBeNull();
    expect(router.state.location.pathname).toBe('/reinitialisation');
  },
);
it('should_offer_another_attempt_if_the_link_is_invalid', () => {
  renderApp('/reinitialisation#token=oops');
  expect(
    screen.getByRole('link', { name: 'Demander un autre lien' }),
  ).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});
