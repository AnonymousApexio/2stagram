import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiRequest, setUnauthorizedHandler } from './api-client';

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function sentInit(): RequestInit {
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('fetch was not called');
  return call[1] ?? {};
}

function sentHeaders(): Record<string, string> {
  return (sentInit().headers ?? {}) as Record<string, string>;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  setUnauthorizedHandler(undefined);
  vi.unstubAllGlobals();
});

describe('apiRequest', () => {
  it('should_prefix_the_path_and_send_the_session_cookie_when_reading', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));
    await apiRequest('/auth/me');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/auth/me');
    expect(sentInit().credentials).toBe('same-origin');
    expect(sentHeaders()['X-CSRF-Protection']).toBeUndefined();
  });

  it('should_add_the_csrf_header_and_json_body_when_mutating', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const result = await apiRequest('/auth/logout', {
      method: 'POST',
      body: {},
    });
    expect(result).toBeUndefined();
    expect(sentHeaders()['X-CSRF-Protection']).toBe('1');
    expect(sentHeaders()['Content-Type']).toBe('application/json');
    expect(sentInit().body).toBe('{}');
  });

  it('should_let_the_browser_set_the_boundary_when_uploading_a_file', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 1 }));
    const form = new FormData();
    form.append('caption', 'Bonjour');
    await apiRequest('/posts', { method: 'POST', body: form });
    expect(sentInit().body).toBe(form);
    expect(sentHeaders()['Content-Type']).toBeUndefined();
    expect(sentHeaders()['X-CSRF-Protection']).toBe('1');
  });

  it('should_expose_the_contract_code_when_the_api_refuses', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(403, {
        code: 'CSRF_REJECTED',
        message: 'Requête refusée.',
        details: null,
      }),
    );
    const error = await apiRequest('/posts', { method: 'POST' }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: 'CSRF_REJECTED' });
  });

  it('should_read_retry_after_when_rate_limited', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        429,
        { code: 'RATE_LIMITED', message: 'Trop de tentatives.' },
        { 'Retry-After': '120' },
      ),
    );
    await expect(
      apiRequest('/auth/login', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 120 });
  });

  it('should_return_a_generic_error_when_the_error_body_is_not_json', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>502</html>', { status: 502 }),
    );
    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL_ERROR',
    });
  });

  it('should_return_a_network_error_when_the_server_is_unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('should_call_the_unauthorized_handler_when_the_session_expired', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    fetchMock.mockResolvedValue(
      jsonResponse(401, { code: 'AUTHENTICATION_FAILED', message: 'Non.' }),
    );
    await expect(apiRequest('/posts')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('should_not_redirect_when_a_401_is_expected_by_the_caller', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    fetchMock.mockResolvedValue(
      jsonResponse(401, { code: 'AUTHENTICATION_FAILED', message: 'Non.' }),
    );
    await expect(
      apiRequest('/auth/me', { redirectOnUnauthorized: false }),
    ).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('should_reject_a_payload_that_breaks_the_shared_schema', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: 'abc' }));
    await expect(
      apiRequest('/auth/me', { schema: z.object({ id: z.number() }) }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
