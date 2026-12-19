import { expect, it } from 'vitest';
import { extractHashtags } from './hashtags.ts';

it('should_normalize_when_tags_repeat', () => {
  expect(extractHashtags('#Été #E\u0301TE\u0301 #été', null)).toEqual(['été']);
  expect(extractHashtags(null, null)).toEqual([]);
});
it('should_apply_bounds_when_extracting_tags', () => {
  const long = '𐐨'.repeat(100);
  expect(
    extractHashtags(
      '#1 #' + long + ' #' + long + 'x # #_ #photo_album🌴suite',
      null,
    ),
  ).toEqual(['1', long, 'photo_album']);
});
it('should_ignore_tags_when_resharing', () => {
  expect(extractHashtags('#photo', 1)).toEqual([]);
});
