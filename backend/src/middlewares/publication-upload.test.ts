import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { monitorPublicationUpload } from './publication-upload.ts';
import { MAX_MULTIPART_BYTES } from '@2stagram/shared';

afterEach(() => vi.useRealTimers());
describe('Multipart transfer lifecycle', () => {
  it('should_reject_chunked_upload_when_accumulated_bytes_exceed_budget', () => {
    const stream = new PassThrough();
    const fail = vi.fn();
    monitorPublicationUpload(stream, fail);
    stream.emit('data', Buffer.alloc(MAX_MULTIPART_BYTES));
    expect(fail).not.toHaveBeenCalled();
    stream.emit('data', Buffer.from('x'));
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({ status: 413 }));
    expect(stream.listenerCount('data')).toBe(0);
    stream.destroy();
  });
  it('should_release_listeners_when_upload_is_aborted', () => {
    const stream = new PassThrough();
    const fail = vi.fn();
    monitorPublicationUpload(stream, fail);
    stream.emit('aborted');
    expect(fail).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'UPLOAD_ABORTED' }),
    );
    expect(stream.listenerCount('aborted')).toBe(0);
    stream.destroy();
  });
  it('should_reject_upload_when_timeout_expires', () => {
    vi.useFakeTimers();
    const stream = new PassThrough();
    const fail = vi.fn();
    monitorPublicationUpload(stream, fail);
    vi.advanceTimersByTime(120_000);
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({ status: 408 }));
    expect(vi.getTimerCount()).toBe(0);
    stream.destroy();
  });
  it('should_release_timer_when_parser_finishes_successfully', () => {
    vi.useFakeTimers();
    const stream = new PassThrough();
    const fail = vi.fn();
    const finish = monitorPublicationUpload(stream, fail);
    finish();
    finish();
    vi.advanceTimersByTime(120_000);
    expect(fail).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(stream.listenerCount('error')).toBe(0);
    stream.destroy();
  });
  it('should_forward_failure_when_upload_stream_errors', () => {
    const stream = new PassThrough();
    const fail = vi.fn();
    monitorPublicationUpload(stream, fail);
    const error = new Error('broken stream');
    stream.emit('error', error);
    expect(fail).toHaveBeenCalledWith(error);
    stream.destroy();
  });
});
