import { afterEach, expect, it, vi } from 'vitest';
import {
  getOwnProfile,
  updateProfile,
  profileFormSchema,
} from './profile-service';

const account = {
  id: 7,
  username: 'Alice',
  avatarUrl: null,
  createdAt: '2026-12-19T13:00:00.000Z',
  email: 'owner@example.org',
  phone: null,
  role: 'user',
  bio: null,
  postVisibility: 'friends',
  groupInvitePolicy: 'public',
};
afterEach(() => {
  vi.unstubAllGlobals();
});

it('should_strip_contacts_before_caching_private_preferences', async () => {
  const api = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(account)));
  vi.stubGlobal('fetch', api);
  const result = await getOwnProfile();
  expect(api.mock.calls[0]?.[0]).toBe('/api/v1/profile/me');
  expect(result).not.toHaveProperty('email');
  expect(result).not.toHaveProperty('phone');
  expect(result).not.toHaveProperty('role');
  expect(result.groupInvitePolicy).toBe('public');
});
it('should_send_only_the_selected_preference_when_updating_visibility', async () => {
  const api = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(account)));
  vi.stubGlobal('fetch', api);
  await updateProfile({ postVisibility: 'friends' });
  expect(api.mock.calls[0]).toMatchObject([
    '/api/v1/profile/me',
    {
      method: 'PATCH',
      body: '{"postVisibility":"friends"}',
      headers: { 'X-CSRF-Protection': '1' },
    },
  ]);
});
it('should_reject_an_empty_patch_or_a_target_id_before_writing', () => {
  const api = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', api);
  const foreign = { bio: 'bio', id: 10 };
  expect(() => updateProfile(foreign)).toThrow();
  expect(() => updateProfile({})).toThrow();
  expect(api).not.toHaveBeenCalled();
});
it('should_accept_a_trimmed_http_link_and_reject_unsafe_links', () => {
  const input = { postVisibility: 'public', groupInvitePolicy: 'friends' };
  expect(
    profileFormSchema.parse({ ...input, bio: '  https://example.org  ' }).bio,
  ).toBe('https://example.org');
  expect(
    profileFormSchema.safeParse({ ...input, bio: 'javascript:alert(1)' })
      .success,
  ).toBe(false);
});
