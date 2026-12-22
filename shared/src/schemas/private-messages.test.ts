import { it, expect } from 'vitest';
import { privatePageQuerySchema } from '../index.js';

it('should_reject_query_when_bounds_are_invalid', () => {
  for (const bad of [
    { limit: '0' },
    { limit: '51' },
    { limit: '1.2' },
    { limit: '-1' },
    { limit: ['1', '2'] },
    { userId: 1 },
    { cursor: 'abc' },
    { cursor: '' },
  ]) {
    expect(privatePageQuerySchema.safeParse(bad).success).toBe(false);
  }
  expect(privatePageQuerySchema.parse({})).toEqual({ limit: 20 });
  expect(privatePageQuerySchema.parse({ limit: '50' })).toEqual({ limit: 50 });
});
