/* eslint-disable security/detect-non-literal-fs-filename -- Test paths come from the service's private temporary directory. */
import sharp from 'sharp';
import { existsSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as detector from 'file-type';
vi.mock('file-type', { spy: true });
const { execFile } = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile }));
import {
  processPublicationMedia,
  validateUpload,
  validateImageDimensions,
} from './publication-media.ts';
import { resolveMediaRange } from './publication-range.ts';
import { toPublicationErrorResponse } from './publication-errors.ts';

const LIMIT = 25 * 1024 * 1024;
const mp4 = Buffer.from(
  '000000186674797069736f6d0000020069736f6d69736f32000000086d646174',
  'hex',
);
afterEach(() => vi.restoreAllMocks());
const image = () =>
  sharp({ create: { width: 3, height: 2, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
const file = (buffer: Buffer) => ({
  buffer,
  originalName: 'photo.png',
  claimedMimeType: 'image/png',
});

describe('Publication media policy', () => {
  it('should_return_415_when_container_is_webm', async () => {
    const bytes = Buffer.from('webm container bytes');
    vi.mocked(detector.fileTypeFromBuffer).mockResolvedValueOnce({
      ext: 'webm',
      mime: 'video/webm',
    });
    await expect(processPublicationMedia(file(bytes))).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
  });
  it('should_reject_upload_when_signature_detector_fails', async () => {
    vi.mocked(detector.fileTypeFromBuffer).mockRejectedValueOnce(
      new Error('invalid header'),
    );
    await expect(
      processPublicationMedia(file(Buffer.from('broken'))),
    ).rejects.toMatchObject({ status: 415 });
  });
  it('should_reject_reencoded_image_when_output_exceeds_limit', async () => {
    const source = await image();
    const output = await sharp(source)
      .webp()
      .toBuffer({ resolveWithObject: true });
    vi.spyOn(sharp.prototype, 'toBuffer').mockResolvedValueOnce({
      ...output,
      data: Buffer.alloc(LIMIT + 1),
    });
    await expect(processPublicationMedia(file(source))).rejects.toMatchObject({
      status: 413,
    });
  });
  it.each([undefined, 0, -1, 1.5, Number.NaN, Infinity])(
    'should_reject_image_when_dimensions_are_not_positive_integers_%#',
    (width) => {
      expect(() => validateImageDimensions({ width, height: 2 })).toThrow();
    },
  );
  it.each([0, -1, Number.NaN, 1.5])(
    'should_reject_range_when_stored_size_is_invalid_%#',
    (size) => {
      expect(() => resolveMediaRange(undefined, size)).toThrow();
    },
  );
  it('should_reject_range_when_both_bounds_are_missing', () => {
    expect(() => resolveMediaRange('bytes=-', 100)).toThrow();
  });
  it.each([undefined, null, file(Buffer.alloc(0))])(
    'should_reject_upload_when_file_is_missing_null_or_empty_%#',
    async (input) => {
      await expect(processPublicationMedia(input)).rejects.toMatchObject({
        status: 400,
      });
    },
  );
  it('should_reject_upload_when_multiple_files_are_supplied', () => {
    expect(() =>
      validateUpload({ fileCount: 2, fileSize: 10, totalBytes: 20 }),
    ).toThrow();
  });
  it('should_accept_upload_when_file_size_equals_limit', () => {
    expect(() =>
      validateUpload({
        fileCount: 1,
        fileSize: LIMIT,
        totalBytes: LIMIT + 1024,
      }),
    ).not.toThrow();
  });
  it('should_reject_upload_when_file_size_exceeds_limit', async () => {
    await expect(
      processPublicationMedia(file(Buffer.alloc(LIMIT + 1))),
    ).rejects.toMatchObject({ status: 413 });
  });
  it('should_reject_upload_when_request_budget_is_exceeded', () => {
    expect(() =>
      validateUpload({
        fileCount: 1,
        fileSize: 100,
        totalBytes: 26 * 1024 * 1024 + 1,
      }),
    ).toThrow();
  });
  it('should_detect_format_when_client_metadata_is_misleading', async () => {
    const result = await processPublicationMedia({
      buffer: await image(),
      originalName: 'fake.exe',
      claimedMimeType: 'text/html',
    });
    expect(result.mimeType).toBe('image/webp');
    expect((await sharp(result.buffer).metadata()).format).toBe('webp');
  });
  it.each([
    Buffer.from('MZfake'),
    Buffer.from('<svg onload="alert(1)"/>'),
    Buffer.from('unrecognized'),
  ])(
    'should_reject_upload_when_signature_is_unknown_or_disallowed_%#',
    async (buffer) => {
      await expect(processPublicationMedia(file(buffer))).rejects.toMatchObject(
        { status: 415 },
      );
    },
  );
  it('should_reject_image_when_content_is_corrupted', async () => {
    const isValid = await image();
    await expect(
      processPublicationMedia(file(isValid.subarray(0, 35))),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('should_reject_image_when_pixel_count_exceeds_limit', () => {
    expect(() =>
      validateImageDimensions({ width: 8001, height: 5000, pages: 1 }),
    ).toThrow();
    expect(() =>
      validateImageDimensions({ width: 8000, height: 5000, pages: 1 }),
    ).not.toThrow();
  });
  it('should_reject_image_when_media_is_animated', () => {
    expect(() =>
      validateImageDimensions({ width: 1, height: 1, pages: 2 }),
    ).toThrow();
  });
  it('should_produce_safe_webp_when_image_contains_metadata_or_appended_payload', async () => {
    const source = await sharp(await image())
      .withMetadata({ exif: { IFD0: { Artist: 'PRIVATE EXIF' } } })
      .jpeg()
      .toBuffer();
    const result = await processPublicationMedia(
      file(Buffer.concat([source, Buffer.from('HOSTILE APPENDED PAYLOAD')])),
    );
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(
      result.buffer.includes(Buffer.from('HOSTILE APPENDED PAYLOAD')),
    ).toBe(false);
  });
  it('should_preserve_visual_orientation_when_image_has_exif_rotation', async () => {
    const source = await sharp(await image())
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const result = await processPublicationMedia(file(source));
    expect(result).toMatchObject({ width: 2, height: 3 });
    expect((await sharp(result.buffer).metadata()).orientation).toBeUndefined();
  });
  it('should_preserve_animation_when_gif_is_reencoded', async () => {
    const gif = await sharp(Buffer.from([255, 0, 0, 0, 255, 0]), {
      raw: { width: 1, height: 2, pageHeight: 1, channels: 3 },
    })
      .gif({ delay: [100, 200], loop: 2 })
      .toBuffer();
    const result = await processPublicationMedia(file(gif));
    const metadata = await sharp(result.buffer).metadata();
    expect(result).toMatchObject({
      mimeType: 'image/webp',
      width: 1,
      height: 1,
    });
    expect(metadata).toMatchObject({ pages: 2, delay: [100, 200], loop: 2 });
  });
  it('should_reject_gif_when_frames_cannot_be_decoded', async () => {
    await expect(
      processPublicationMedia(file(Buffer.from('GIF89a'))),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_IMAGE' });
  });
  it('should_return_only_the_cleaned_output_when_mp4_has_metadata', async () => {
    const original = Buffer.concat([mp4, Buffer.from('PRIVATE TAG')]);
    let tempFile = '';
    execFile.mockImplementationOnce((command, args, options, done) => {
      tempFile = args.at(-1);
      expect(command).toBe('exiftool');
      expect(args).toContain('-all=');
      expect(args).toEqual(
        expect.arrayContaining([
          '-QuickTime:CreateDate=',
          '-QuickTime:ModifyDate=',
          '-QuickTime:TrackCreateDate=',
          '-QuickTime:TrackModifyDate=',
          '-QuickTime:MediaCreateDate=',
          '-QuickTime:MediaModifyDate=',
        ]),
      );
      expect(options).toMatchObject({ shell: false, timeout: 15_000 });
      expect(readFileSync(tempFile)).toEqual(original);
      writeFileSync(tempFile, mp4);
      done(null, '', '');
    });
    const result = await processPublicationMedia(file(original));
    expect(result.mimeType).toBe('video/mp4');
    expect(result.buffer).toEqual(mp4);
    expect(result.width).toBeNull();
    expect(result.height).toBeNull();
    expect(tempFile).not.toBe('');
    expect(existsSync(dirname(tempFile))).toBe(false);
  });
  it.each([{ code: 'ENOENT' }, { code: 'EACCES' }, { killed: true }])(
    'should_fail_closed_when_exiftool_is_unavailable_%#',
    async (failure) => {
      let tempFile = '';
      execFile.mockImplementationOnce((...[, args, , done]) => {
        tempFile = args.at(-1);
        done(Object.assign(new Error('ExifTool unavailable'), failure), '', '');
      });
      await expect(processPublicationMedia(file(mp4))).rejects.toMatchObject({
        status: 503,
        code: 'MEDIA_PROCESSING_UNAVAILABLE',
      });
      expect(existsSync(dirname(tempFile))).toBe(false);
    },
  );
  it('should_reject_video_when_exiftool_reports_a_processing_error', async () => {
    execFile.mockImplementationOnce((...[, , , done]) => {
      done(Object.assign(new Error('invalid container'), { code: 1 }), '', '');
    });
    await expect(processPublicationMedia(file(mp4))).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_VIDEO',
    });
  });
  it('should_reject_video_when_processed_output_exceeds_the_size_limit', async () => {
    execFile.mockImplementationOnce((...[, args, , done]) => {
      truncateSync(args.at(-1), LIMIT + 1);
      done(null, '', '');
    });
    await expect(processPublicationMedia(file(mp4))).rejects.toMatchObject({
      status: 413,
      code: 'BODY_TOO_LARGE',
    });
  });
  it('should_reject_mp4_when_cleaned_output_is_not_mp4', async () => {
    execFile.mockImplementationOnce((...[, args, , done]) => {
      writeFileSync(args.at(-1), 'invalid output');
      done(null, '', '');
    });
    await expect(processPublicationMedia(file(mp4))).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_VIDEO',
    });
  });
  it('should_generate_storage_name_when_filename_is_hostile_or_very_long', async () => {
    const result = await processPublicationMedia({
      buffer: await image(),
      originalName: '../../' + 'x'.repeat(20_000),
      claimedMimeType: 'text/html',
    });
    expect(result.extension).toBe('webp');
    expect(result).not.toHaveProperty('originalName');
  });
  it.each([
    ['bytes=0-9', 0, 9],
    ['bytes=90-', 90, 99],
    ['bytes=-10', 90, 99],
    ['bytes=0-999', 0, 99],
  ])(
    'should_return_video_range_when_requested_range_is_valid_%s',
    (header, start, end) => {
      expect(resolveMediaRange(String(header), 100)).toEqual({
        start,
        end,
        isPartial: true,
      });
    },
  );
  it.each([
    'bytes=100-',
    'bytes=20-10',
    'bytes=-0',
    'bytes=0-1,3-4',
    'bad',
    'bytes=1e2-',
    'bytes=9007199254740993-',
  ])(
    'should_reject_video_range_when_range_is_unsatisfiable_or_unsupported_%s',
    (header) => {
      expect(() => resolveMediaRange(header, 100)).toThrow();
    },
  );
  it('should_return_safe_error_when_dependency_throws_sensitive_details', () => {
    expect(
      toPublicationErrorResponse(new Error('SQL password private path')),
    ).toEqual({
      status: 500,
      body: {
        code: 'INTERNAL_ERROR',
        message: 'Erreur interne.',
        details: null,
      },
    });
  });
  it('should_reject_gif_with_too_many_frames', async () => {
    const gif = await sharp(Buffer.from([255, 0, 0, 0, 255, 0]), {
      raw: { width: 1, height: 2, pageHeight: 1, channels: 3 },
    })
      .gif()
      .toBuffer();
    const meta = await sharp(gif, { animated: true }).metadata();
    vi.spyOn(sharp.prototype, 'metadata').mockResolvedValueOnce({
      ...meta,
      pages: 301,
    });
    await expect(processPublicationMedia(file(gif))).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_IMAGE',
      message: 'Animation trop longue (300 images maximum).',
    });
  });
  it('should_downscale_and_enforce_max_bytes_when_avatar_options_are_set', async () => {
    const big = await sharp({
      create: { width: 800, height: 600, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const resized = await processPublicationMedia({
      ...file(big),
      maxDimension: 512,
      maxBytes: 2 * 1024 * 1024,
    });
    expect(resized.width).toBeLessThanOrEqual(512);
    expect(resized.height).toBeLessThanOrEqual(512);
    await expect(
      processPublicationMedia({ ...file(big), maxDimension: 512, maxBytes: 1 }),
    ).rejects.toMatchObject({ status: 413, code: 'BODY_TOO_LARGE' });
  });
  it('should_pass_end_of_options_and_abort_signal_to_exiftool', async () => {
    const controller = new AbortController();
    execFile.mockImplementationOnce((...[, args, options, done]) => {
      expect(args.at(-2)).toBe('--');
      expect(options.signal).toBe(controller.signal);
      controller.abort();
      done(Object.assign(new Error('aborted'), { name: 'AbortError' }), '', '');
    });
    await expect(
      processPublicationMedia(file(mp4), controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
