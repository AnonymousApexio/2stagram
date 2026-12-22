import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT,
  fetchMock,
  jsonResponse,
  renderApp,
  requestsTo,
} from './auth-test-utils';

const VALID = {
  username: 'Python',
  email: 'python@mail.fr',
  phone: '',
  password: 'a'.repeat(15),
};

function fill(values: Partial<typeof VALID>) {
  const fields = { ...VALID, ...values };
  const entries: [string, string][] = [
    ['Pseudo', fields.username],
    ['Adresse e-mail', fields.email],
    ['Numéro de téléphone (facultatif)', fields.phone],
    ['Mot de passe', fields.password],
  ];
  for (const [label, value] of entries) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: /S’inscrire|Envoi…/ }));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RegisterPage', () => {
  it('should_send_no_phone_and_open_the_login_page_when_the_account_is_created', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, ACCOUNT));
    const router = renderApp('/inscription');
    fill({});
    submit();
    expect(
      await screen.findByText('Compte créé. Vous pouvez vous connecter.'),
    ).toBeDefined();
    expect(router.state.location.pathname).toBe('/connexion');
    expect(requestsTo('/auth/register')).toEqual([
      { username: 'Python', email: 'python@mail.fr', password: 'a'.repeat(15) },
    ]);
  });

  it.each([
    [14, false],
    [15, true],
    [128, true],
    [129, false],
  ])('should_check_a_password_of_%i_characters', async (length, accepted) => {
    fetchMock.mockResolvedValue(jsonResponse(201, ACCOUNT));
    renderApp('/inscription');
    fill({ password: 'a'.repeat(length) });
    submit();
    if (accepted) {
      await waitFor(() => expect(requestsTo('/auth/register')).toHaveLength(1));
    } else {
      expect(
        await screen.findByText(
          'Le mot de passe doit faire de 15 à 128 caractères, sans émoji.',
        ),
      ).toBeDefined();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('should_refuse_a_pseudo_without_a_letter', async () => {
    renderApp('/inscription');
    fill({ username: '12345' });
    submit();
    expect(
      await screen.findByText(
        '3 à 30 caractères : lettres sans accent, chiffres et _, avec au moins une lettre.',
      ),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should_require_the_email_even_with_a_phone', async () => {
    renderApp('/inscription');
    fill({ email: '', phone: '06 12 34 56 78' });
    submit();
    expect(
      await screen.findByText(
        'Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.',
      ),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should_send_a_single_request_when_the_button_is_clicked_twice', async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    renderApp('/inscription');
    fill({});
    submit();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Envoi…' })).toBeDefined(),
    );
    submit();
    expect(requestsTo('/auth/register')).toHaveLength(1);
  });

  it('should_explain_the_conflict_when_an_identity_is_already_used', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { code: 'IDENTITY_UNAVAILABLE', message: 'Pris.' }),
    );
    renderApp('/inscription');
    fill({});
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Ce pseudo, cette adresse e-mail ou ce numéro est déjà utilisé.',
    );
    expect(screen.getByLabelText('Pseudo')).toHaveProperty('value', 'Python');
  });
});

it('should_refuse_an_invalid_optional_phone_without_a_request', async () => {
  renderApp('/inscription');
  fill({ phone: '012' });
  submit();
  await screen.findByText(/Numéro invalide/);
  expect(requestsTo('/auth/register')).toHaveLength(0);
});
it.each([undefined, { 'Retry-After': '30' }])(
  'should_block_another_registration_after_a_rate_limit_%j',
  async (headers) => {
    fetchMock.mockResolvedValue(
      jsonResponse(429, { code: 'RATE_LIMITED' }, headers),
    );
    renderApp('/inscription');
    fill({});
    submit();
    await screen.findByRole('alert');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'S’inscrire' })).toHaveProperty(
        'disabled',
        true,
      ),
    );
    submit();
    expect(requestsTo('/auth/register')).toHaveLength(1);
  },
);
