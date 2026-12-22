import { it, expect } from 'vitest';
import { photoEditField, photoEditsSchema } from './photo-edits.js';
const options = {
  rotation: 0,
  brightness: -100,
  contrast: 100,
  saturation: 0,
  preset: 'original',
  crop: { width: 50, height: 25, x: 50, y: 75 },
};
it('should_decode_exact_boundaries_when_reading_a_multipart_photo', () => {
  expect(photoEditField.parse(undefined)).toBeUndefined();
  expect(photoEditField.parse(JSON.stringify(options))).toEqual(options);
  expect(photoEditField.safeParse('not json').success).toBe(false);
  expect(photoEditField.safeParse(' '.repeat(513)).success).toBe(false);
});
it.each([
  { rotation: 120 },
  { saturation: NaN },
  { contrast: Infinity },
  { extra: 'value' },
  { crop: { ...options.crop, width: 0 } },
  { crop: { ...options.crop, x: 51 } },
  { crop: { ...options.crop, y: 76 } },
])('should_reject_an_invalid_edit_%j', (patch) => {
  expect(photoEditsSchema.safeParse({ ...options, ...patch }).success).toBe(
    false,
  );
});
