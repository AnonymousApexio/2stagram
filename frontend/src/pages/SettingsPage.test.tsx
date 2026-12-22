import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { ACCOUNT, fetchMock, jsonResponse, renderApp } from './auth-test-utils';

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url === '/api/v1/notifications/unread-count' ||
    url === '/api/v1/conversations/unread-count'
      ? Promise.resolve(jsonResponse(200, { unreadCount: 0 }))
      : fetchMock(url, init),
  );
  fetchMock.mockReset().mockResolvedValueOnce(jsonResponse(200, ACCOUNT));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('should_confirm_the_new_audience_only_after_saving', async () => {
  fetchMock
    .mockResolvedValueOnce(jsonResponse(200, { postVisibility: 'public' }))
    .mockResolvedValueOnce(jsonResponse(200, { postVisibility: 'friends' }));
  renderApp('/parametres');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Réserver à mes amis' }),
  );
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH'),
  ).toHaveLength(0);
  fireEvent.click(screen.getByText('Confirmer'));
  expect(await screen.findByText('Visibilité enregistrée.')).toBeDefined();
  expect(
    screen.getByText('Seuls vos amis peuvent voir vos publications.'),
  ).toBeDefined();
});
it('should_preserve_the_old_audience_when_a_change_fails', async () => {
  fetchMock
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(jsonResponse(200, { postVisibility: 'friends' }))
    .mockRejectedValueOnce(new Error());
  renderApp('/parametres');
  fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
  const btn = await screen.findByRole('button', {
    name: 'Rendre mes publications publiques',
  });
  fireEvent.click(btn);
  fireEvent.click(screen.getByText('Annuler'));
  expect(
    fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH'),
  ).toHaveLength(0);
  fireEvent.click(screen.getByText('Rendre mes publications publiques'));
  fireEvent.click(screen.getByText('Confirmer'));
  expect(
    await screen.findByText('La modification a échoué. Réessayez.'),
  ).toBeDefined();
  expect(
    screen.getByText('Seuls vos amis peuvent voir vos publications.'),
  ).toBeDefined();
});
it('should_not_claim_logout_if_server_cannot_be_reached', async () => {
  fetchMock
    .mockResolvedValueOnce(jsonResponse(200, { postVisibility: 'friends' }))
    .mockRejectedValueOnce(new Error());
  const router = renderApp('/parametres');
  await screen.findByText('Confidentialité');
  fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
  expect(
    await screen.findByText('La déconnexion a échoué. Réessayez.'),
  ).toBeDefined();
  expect(router.state.location.pathname).toBe('/parametres');
});
