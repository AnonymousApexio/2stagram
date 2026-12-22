import { it, expect } from 'vitest';
import {
  createReportSchema,
  reportDetailSchema,
  reportSummarySchema,
} from '../index.js';

it('should_validate_when_reporting', () => {
  const base = { targetType: 'user', targetId: 1, reason: 'other' };
  const details = '🙂'.repeat(2000);
  expect(
    createReportSchema.parse({ ...base, details: ' ' + details + ' ' }),
  ).toEqual({ ...base, details });
  for (const value of [undefined, null, '', '  ', 'x\0y', details + 'a'])
    expect(
      createReportSchema.safeParse({ ...base, details: value }).success,
    ).toBe(false);
  for (const extra of [
    { targetId: 0 },
    { targetId: 1.5 },
    { reason: 'unknown' },
    { targetType: 'message' },
    { postId: 1 },
    { reporterId: 2 },
    { targetSnapshot: 'forged' },
    { status: 'resolved' },
  ])
    expect(
      createReportSchema.safeParse({ ...base, details, ...extra }).success,
    ).toBe(false);
});
it('should_minimize_when_projecting_reports', () => {
  const summary = {
    reportId: 1,
    targetType: 'post',
    reason: 'spam',
    reportedAt: '2026-12-20T20:00:00.000Z',
  };
  const detail = {
    ...summary,
    details: null,
    snapshot: null,
    target: null,
    context: null,
  };
  expect(reportSummarySchema.parse(summary)).toEqual(summary);
  expect(reportDetailSchema.parse(detail)).toEqual(detail);
  expect(reportSummarySchema.safeParse(detail).success).toBe(false);
  for (const extra of [
    { reporterId: 2 },
    { moderatorId: 3 },
    { email: 'hidden' },
    { context: { postId: 1, caption: null, mediaPath: 'hidden' } },
  ])
    expect(reportDetailSchema.safeParse({ ...detail, ...extra }).success).toBe(
      false,
    );
});
