import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchMock, jsonResponse, renderApp } from './auth-test-utils';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('should_stay_on_public_route_when_a_guest_requests_an_unknown_member', async () => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock
    .mockReset()
    .mockResolvedValueOnce(jsonResponse(401, {}))
    .mockResolvedValueOnce(jsonResponse(404, {}));
  const router = renderApp('/profil/Alice');
  await screen.findByText('Profil introuvable.');
  expect(router.state.location.pathname).toBe('/profil/Alice');
  expect(
    screen.getByRole('link', { name: 'Accueil' }).getAttribute('href'),
  ).toBe('/');
});
