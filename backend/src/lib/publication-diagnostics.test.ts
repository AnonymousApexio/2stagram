import { describe, expect, it } from 'vitest';
import { describePublicationFailure } from './publication-diagnostics.ts';

describe('Safe error diagnostics', () => {
  it.each([null, undefined, 'DO_NOT_LOG', { code: 'DO_NOT_LOG' }])(
    'should_omit_untrusted_values_when_thrown_value_is_not_an_error',
    (error) =>
      expect(describePublicationFailure(error)).toEqual({
        type: 'NonError',
        code: 'UNEXPECTED_ERROR',
      }),
  );
  it('should_keep_safe_cause_when_error_wraps_a_storage_failure', () => {
    const cause = Object.assign(new Error('DO_NOT_LOG'), {
      code: 'SQLITE_BUSY',
    });
    expect(
      describePublicationFailure(new Error('DO_NOT_LOG', { cause })),
    ).toEqual({ type: 'Error', code: 'SQLITE_BUSY' });
  });
  it('should_omit_untrusted_code_and_name_when_error_contains_hostile_fields', () => {
    const error = Object.assign(new Error('DO_NOT_LOG'), {
      code: 'DO_NOT_LOG',
      name: 'DO_NOT_LOG',
    });
    expect(describePublicationFailure(error)).toEqual({
      type: 'Error',
      code: 'UNEXPECTED_ERROR',
    });
  });
  it('should_identify_type_error_when_no_system_code_exists', () => {
    expect(describePublicationFailure(new TypeError('DO_NOT_LOG'))).toEqual({
      type: 'TypeError',
      code: 'UNEXPECTED_ERROR',
    });
  });
});
