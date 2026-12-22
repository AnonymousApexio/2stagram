import { it, expect } from 'vitest';
import {
  patchProfileSchema,
  memberSearchQuerySchema,
  profilePostsQuerySchema,
  encodePostCursor,
} from '../index.js';

it('should_validate_when_editing_bio', () => {
  const bio = 'https://example.com/ ' + '🌍'.repeat(479);
  expect(Array.from(bio)).toHaveLength(500);
  expect(patchProfileSchema.parse({ bio: ' ' + bio + ' ' })).toEqual({ bio });
  expect(
    patchProfileSchema.parse({ bio: 'Site: https://example.com' }),
  ).toEqual({ bio: 'Site: https://example.com' });
  for (const value of [null, '', '  '])
    expect(patchProfileSchema.parse({ bio: value })).toEqual({ bio: null });
  for (const value of [
    bio + 'a',
    'javascript:alert(1)',
    '-javascript:alert(1)',
    '.javascript:alert(1)',
    '-data:text/html,x',
    'voir ftp://example.com',
    'https://',
    'a\0b',
  ])
    expect(patchProfileSchema.safeParse({ bio: value }).success).toBe(false);
  const start = performance.now();
  expect(
    patchProfileSchema.safeParse({ bio: 'a-'.repeat(50_000) }).success,
  ).toBe(false);
  expect(performance.now() - start).toBeLessThan(100);
});
it('should_preserve_when_fields_are_omitted', () => {
  for (const patch of [
    { bio: 'OK' },
    { postVisibility: 'friends' },
    { groupInvitePolicy: 'public' },
  ])
    expect(patchProfileSchema.parse(patch)).toEqual(patch);
  for (const patch of [
    {},
    { id: 2, bio: 'x' },
    { groupInvitePolicy: 'all' },
    { postVisibility: 'private' },
    { bio: null, role: 'admin' },
  ])
    expect(patchProfileSchema.safeParse(patch).success).toBe(false);
});

it('should_parse_when_paging_profiles_and_members', () => {
  expect(
    memberSearchQuerySchema.parse({ q: '  a_', cursor: 'Kleiton|2' }),
  ).toEqual({ q: 'a_', cursor: ['Kleiton', 2], limit: 20 });
  for (const q of ['a'.repeat(31), 'a\0b'])
    expect(memberSearchQuerySchema.safeParse({ q }).success).toBe(false);
  const position = { id: 1, at: '2026-12-19T13:00:00.000Z' };
  expect(
    profilePostsQuerySchema.parse({ cursor: encodePostCursor(position) }),
  ).toEqual({ cursor: position, limit: 20 });
  expect(
    profilePostsQuerySchema.safeParse({
      cursor: encodePostCursor({ ...position, id: 'bad' }),
    }).success,
  ).toBe(false);
});
