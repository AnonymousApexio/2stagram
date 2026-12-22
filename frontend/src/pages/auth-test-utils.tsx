import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, parsePath, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { appRoutes } from '../router';

/** Mocked `fetch`, installed by each test with `vi.stubGlobal`. */
export const fetchMock = vi.fn<typeof fetch>();

/** JSON response as the API would send it. */
export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Public account returned by login, register and `/auth/me`. */
export const ACCOUNT = {
  id: 7,
  username: 'Python',
  email: 'python@mail.fr',
  role: 'user',
};

/** Requests sent to a given API path, with their parsed JSON body. */
export function requestsTo(path: string) {
  return fetchMock.mock.calls
    .filter(([url]) => url === `/api/v1${path}`)
    .map(([, init]) =>
      typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : {},
    );
}

/**
 * Renders the whole application at an address, with a fresh query cache.
 * @returns The memory router, to read the current location.
 */
export function renderApp(path: string, state?: unknown) {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 }, mutations: { retry: 0 } },
  });
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [{ ...parsePath(path), state }],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
