import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from './router';

const fetchMock = vi.fn<typeof fetch>();

function renderAt(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function meResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('routes', () => {
  it('should_redirect_to_the_login_page_when_there_is_no_session', async () => {
    fetchMock.mockResolvedValue(
      meResponse(401, { code: 'AUTHENTICATION_FAILED', message: 'Non.' }),
    );
    const router = renderAt('/');
    expect(
      await screen.findByRole('heading', { name: '2stagram' }),
    ).toBeDefined();
    expect(router.state.location.pathname).toBe('/connexion');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('should_show_the_protected_page_when_the_session_is_valid', async () => {
    fetchMock.mockResolvedValue(
      meResponse(200, {
        id: 1,
        username: 'Kleiton',
        email: 'k@example.com',
        role: 'user',
      }),
    );
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: 'Accueil' }),
    ).toBeDefined();
  });

  it('should_offer_a_retry_when_the_session_check_fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderAt('/');
    expect(
      await screen.findByText('Impossible de vérifier votre session.'),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeDefined();
  });

  it('should_open_public_pages_without_checking_the_session', () => {
    renderAt('/inscription');
    expect(
      screen.getByRole('heading', { name: 'Créer un compte' }),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should_show_the_404_page_for_an_unknown_address', () => {
    renderAt('/nimporte-quoi');
    expect(
      screen.getByRole('heading', { name: 'Page introuvable' }),
    ).toBeDefined();
    expect(
      screen.getByRole('link', { name: 'Retour à l’accueil' }),
    ).toBeDefined();
  });
});
