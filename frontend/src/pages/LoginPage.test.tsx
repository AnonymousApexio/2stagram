import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from '../router';
import {
  ACCOUNT,
  fetchMock,
  jsonResponse,
  renderApp,
  requestsTo,
} from './auth-test-utils';

function fill(identifier: string, password: string) {
  fireEvent.change(screen.getByLabelText('Pseudo, e-mail ou téléphone'), {
    target: { value: identifier },
  });
  fireEvent.change(screen.getByLabelText('Mot de passe'), {
    target: { value: password },
  });
}

function submitButton() {
  return screen.getByRole('button', { name: /Se connecter|Connexion…/ });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('should_disable_the_button_while_a_field_is_empty', () => {
    renderApp('/connexion');
    expect(submitButton()).toHaveProperty('disabled', true);
    fill('Python', '');
    expect(submitButton()).toHaveProperty('disabled', true);
    fill('Python', 'motdepasse-assez-long');
    expect(submitButton()).toHaveProperty('disabled', false);
  });

  it('should_open_the_home_page_when_credentials_are_valid', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, ACCOUNT));
    const router = renderApp('/connexion');
    fill('Python', 'motdepasse-assez-long');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Bonjour Python.')).toBeDefined();
    expect(router.state.location.pathname).toBe('/');
    expect(requestsTo('/auth/login')).toEqual([
      { identifier: 'Python', password: 'motdepasse-assez-long' },
    ]);
  });

  it('should_send_a_single_request_when_the_button_is_clicked_twice', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    renderApp('/connexion');
    fill('Python', 'motdepasse-assez-long');
    fireEvent.click(submitButton());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Connexion…' })).toBeDefined(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Connexion…' }));
    expect(requestsTo('/auth/login')).toHaveLength(1);
    answer(jsonResponse(200, ACCOUNT));
    expect(await screen.findByText('Bonjour Python.')).toBeDefined();
  });

  it('should_show_one_message_and_keep_the_input_when_credentials_are_wrong', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { code: 'AUTHENTICATION_FAILED', message: 'Non.' }),
    );
    renderApp('/connexion');
    fill('Python', 'motdepasse-assez-long');
    fireEvent.click(submitButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Identifiant ou mot de passe incorrect.',
    );
    expect(screen.getByLabelText('Pseudo, e-mail ou téléphone')).toHaveProperty(
      'value',
      'Python',
    );
  });

  it('should_keep_the_button_disabled_during_retry_after_when_rate_limited', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        429,
        { code: 'RATE_LIMITED', message: 'Trop.' },
        { 'Retry-After': '600' },
      ),
    );
    renderApp('/connexion');
    fill('Python', 'motdepasse-assez-long');
    fireEvent.click(submitButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Trop de tentatives. Réessayez dans 10 min.',
    );
    expect(submitButton()).toHaveProperty('disabled', true);
  });

  it('should_confirm_the_account_creation_when_coming_from_sign_up', () => {
    renderApp('/connexion', { registered: true });
    expect(screen.getByRole('status').textContent).toBe(
      'Compte créé. Vous pouvez vous connecter.',
    );
  });

  it('should_return_to_the_login_page_after_logout', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        url === '/api/v1/auth/me'
          ? jsonResponse(200, ACCOUNT)
          : new Response(null, { status: 204 }),
      ),
    );
    const router = renderApp('/');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Se déconnecter' }),
    );
    expect(
      await screen.findByRole('heading', { name: '2stagram' }),
    ).toBeDefined();
    expect(router.state.location.pathname).toBe('/connexion');
    expect(requestsTo('/auth/logout')).toHaveLength(1);
  });

  it('should_ignore_external_redirect_paths_after_login', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, ACCOUNT));
    const router = renderApp('/connexion', {
      from: { pathname: '//evil.example/phish' },
    });
    fill('Python', 'motdepasse-assez-long');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Bonjour Python.')).toBeDefined();
    expect(router.state.location.pathname).toBe('/');
  });

  it('should_purge_non_auth_cache_when_require_auth_receives_401', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { code: 'AUTHENTICATION_FAILED', message: 'Non.' }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 }, mutations: { retry: 0 } },
    });
    client.setQueryData(['private-messages', 7], { items: ['secret'] });
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/'] });
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/connexion'),
    );
    expect(client.getQueryData(['private-messages', 7])).toBeUndefined();
  });
});
