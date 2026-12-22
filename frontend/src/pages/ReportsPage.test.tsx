import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { renderApp, ACCOUNT, jsonResponse } from './auth-test-utils';

const at = '2026-12-20T14:00:00.000Z';
const summary = {
  reportId: 9,
  targetType: 'post',
  reason: 'harassment',
  reportedAt: at,
};
const send = vi.fn<typeof fetch>();
function open(path: string, role = 'user') {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/me'))
      return jsonResponse(200, { ...ACCOUNT, role });
    if (url.endsWith('/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    if (url.includes('/users/'))
      return jsonResponse(200, {
        id: 5,
        username: 'Alice',
        avatarUrl: null,
        bio: null,
        createdAt: at,
        friendsCount: 0,
        posts: [],
        nextCursor: null,
      });
    return send(url, options);
  });
  renderApp(path);
}
afterEach(() => {
  cleanup();
  send.mockReset();
  vi.unstubAllGlobals();
});
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

it('should_require_details_and_send_once_when_reporting_a_profile', async () => {
  open('/profil/Alice');
  await click('Signaler ce profil');
  await click('Envoyer le signalement');
  await screen.findByText('Choisissez un motif.');
  await click('Annuler');
  expect(send).not.toHaveBeenCalled();
  await click('Signaler ce profil');
  fireEvent.change(screen.getByLabelText('Motif'), {
    target: { value: 'other' },
  });
  const details = screen.getByRole('textbox', { name: /Précisions/ });
  await click('Envoyer le signalement');
  await screen.findByText('Précisez le motif du signalement.');
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(details, { target: { value: '🎵'.repeat(2001) } });
  await click('Envoyer le signalement');
  await screen.findByText('Limitez les précisions à 2 000 caractères.');
  const body = '🎵'.repeat(2000);
  fireEvent.change(details, { target: { value: body } });
  send.mockResolvedValueOnce(
    jsonResponse(201, { reportId: 9, status: 'pending', reportedAt: at }),
  );
  const submit = screen.getByRole('button', { name: 'Envoyer le signalement' });
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByText('Signalement envoyé.');
  expect(send).toHaveBeenCalledOnce();
  const [url, options] = send.mock.calls[0] ?? [];
  expect(url).toBe('/api/v1/reports');
  expect(options?.method).toBe('POST');
  expect(JSON.parse(String(options?.body))).toEqual({
    targetType: 'user',
    targetId: 5,
    reason: 'other',
    details: body,
  });
  expect(new Headers(options?.headers).get('X-CSRF-Protection')).toBe('1');
});

it.each([
  [403, /Actualisez/],
  [404, /indisponible/],
  [409, /déjà signalé/],
  [500, /Échec/],
] as const)(
  'should_explain_when_reporting_fails_%s',
  async (status, message) => {
    open('/profil/Alice');
    await click('Signaler ce profil');
    fireEvent.change(screen.getByLabelText('Motif'), {
      target: { value: 'spam' },
    });
    send.mockResolvedValueOnce(
      jsonResponse(status, { code: 'ERROR', message: 'Interne' }),
    );
    await click('Envoyer le signalement');
    await screen.findByText(message);
    expect(screen.queryByText('Interne')).toBeNull();
  },
);
it('should_avoid_requests_when_visiting_without_role', async () => {
  open('/moderation');
  await screen.findByText('Accès réservé à la modération.');
  expect(screen.queryByRole('link', { name: 'Modération' })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
it('should_close_the_queue_when_permission_is_revoked', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [summary], nextCursor: null }),
    )
    .mockResolvedValueOnce(jsonResponse(403, { code: 'FORBIDDEN' }));
  open('/moderation', 'moderator');
  await click('Consulter le signalement 9');
  await screen.findByText('Accès réservé à la modération.');
  expect(screen.queryByText(/Harcèlement/)).toBeNull();
});
it('should_retry_when_listing_fails', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(503, { code: 'ERROR' }))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  open('/moderation', 'admin');
  await click('Réessayer');
  await screen.findByText('Aucun signalement en attente.');
});

const target = {
  targetType: 'comment',
  targetId: 6,
  author: { id: 5, username: 'Alice' },
  text: 'Texte sauvegardé',
  createdAt: at,
  mediaType: null,
};
it('should_scope_evidence_when_browsing_the_next_page', async () => {
  const second = { ...summary, reportId: 10, targetType: 'comment' };
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [summary], nextCursor: 'opaque' }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [second], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, {
        ...second,
        details: 'Compte usurpé',
        snapshot: target,
        target: null,
        context: { postId: 1, caption: 'Légende' },
      }),
    )
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  open('/moderation', 'admin');
  await click('Voir plus de signalements');
  expect(send.mock.calls[1]?.[0]).toContain('cursor=opaque');
  await click('Consulter le signalement 10');
  expect(send.mock.calls[2]?.[0]).toBe('/api/v1/moderation/reports/10');
  await screen.findByText('Texte sauvegardé');
  screen.getByText('Compte usurpé');
  screen.getByText('Contenu indisponible.');
  screen.getByText('Légende');
  await click('Retour aux signalements');
  await screen.findByText('Aucun signalement en attente.');
  expect(screen.queryByText('Texte sauvegardé')).toBeNull();
});
it.each([404, 200])(
  'should_hide_details_when_missing_or_mismatched_%s',
  async (status) => {
    send
      .mockResolvedValueOnce(
        jsonResponse(200, { items: [summary], nextCursor: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse(status, {
          ...summary,
          reportId: 55,
          details: 'Interne',
          snapshot: null,
          target: null,
          context: null,
        }),
      );
    open('/moderation', 'moderator');
    await click('Consulter le signalement 9');
    await screen.findByText('Signalement indisponible.');
    expect(screen.queryByText('Interne')).toBeNull();
  },
);
it('should_show_media_types_when_evidence_has_changed', async () => {
  const post = { ...target, targetType: 'post', text: null };
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [summary], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, {
        ...summary,
        details: null,
        snapshot: { ...post, mediaType: 'photo' },
        target: { ...post, mediaType: 'video' },
        context: null,
      }),
    );
  open('/moderation', 'moderator');
  await click('Consulter le signalement 9');
  await screen.findByText('Photo');
  screen.getByText('Vidéo');
});

it('should_confirm_an_explicit_action_when_a_reviewer_opens_a_case', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [summary], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, {
        ...summary,
        details: null,
        snapshot: null,
        target: { ...target, targetType: 'post' },
        context: null,
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  open('/moderation', 'moderator');
  await click('Consulter le signalement 9');
  await click('Avertir');
  await click('Confirmer la décision');
  await screen.findByText(/motif de 1 à 200/);
  fireEvent.change(screen.getByLabelText('Motif de la décision'), {
    target: { value: 'Spam' },
  });
  await click('Confirmer la décision');
  await screen.findByText('Aucun signalement en attente.');
  expect(send.mock.calls[2]?.[0]).toBe('/api/v1/moderation/reports/9/decision');
  expect(JSON.parse(String(send.mock.calls[2]?.[1]?.body))).toEqual({
    action: 'warning',
    reason: 'Spam',
  });
});
it('should_allow_reversal_from_the_active_sanctions_view', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }))
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [
          {
            id: 2,
            username: 'Alice',
            type: 'ban',
            reason: 'Test',
            createdAt: at,
          },
        ],
        nextCursor: null,
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  open('/moderation', 'admin');
  await screen.findByText('Aucun signalement en attente.');
  await click('Sanctions actives');
  await click('Lever la sanction');
  await click('Confirmer la levée');
  await screen.findByText('Aucune sanction active.');
  expect(send.mock.calls[2]?.[0]).toBe('/api/v1/moderation/sanctions/2/lift');
});

it.each([
  [403, /Action non autorisée/],
  [404, /dossier a déjà/],
  [409, /déjà suspendu/],
  [500, /pu être confirmée/],
] as const)('should_explain_a_refused_decision_%i', async (status, label) => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [summary], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, {
        ...summary,
        details: null,
        snapshot: null,
        target: { ...target, targetType: 'post' },
        context: null,
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse(status, { code: 'ERROR', message: 'Interne' }),
    );
  open('/moderation', 'admin');
  await click('Consulter le signalement 9');
  await click('Bannir');
  await click('Annuler');
  await click('Classer sans suite');
  await click('Confirmer la décision');
  await screen.findByText(label);
  expect(screen.queryByText('Interne')).toBeNull();
});
it('should_hide_active_sanctions_after_reviewer_access_is_lost', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }))
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [
          {
            id: 2,
            username: 'Alice',
            type: 'warning',
            reason: 'Test',
            createdAt: at,
          },
        ],
        nextCursor: 'abc',
      }),
    )
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }))
    .mockResolvedValueOnce(jsonResponse(403, { code: 'FORBIDDEN' }));
  open('/moderation', 'admin');
  await screen.findByText('Aucun signalement en attente.');
  await click('Sanctions actives');
  await click('Voir plus de sanctions');
  await click('Lever la sanction');
  await click('Annuler');
  await click('Lever la sanction');
  await click('Confirmer la levée');
  await screen.findByText('Sanctions indisponibles.');
  expect(screen.queryByText('Test')).toBeNull();
});
