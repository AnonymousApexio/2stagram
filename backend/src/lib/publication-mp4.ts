import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileTypeFromBuffer } from 'file-type';
import { MAX_MEDIA_BYTES } from '@2stagram/shared';
import { PublicationError } from './publication-errors.ts';

const runExifTool = promisify(execFile);

function invalidVideo(cause?: unknown): PublicationError {
  return new PublicationError(
    400,
    'INVALID_VIDEO',
    'Vidéo MP4 illisible ou invalide.',
    { cause },
  );
}

/**
 * Removes MP4 container metadata with ExifTool before permanent storage.
 * @param buffer - Size-checked MP4 input.
 * @returns Processed MP4 bytes, with no fallback to the original input.
 * @throws PublicationError if ExifTool cannot process the video or the
 *   result is invalid or too large.
 */
export async function removeMp4Metadata(
  buffer: Buffer,
  signal?: AbortSignal,
): Promise<Buffer> {
  signal?.throwIfAborted();
  const tempRoot = resolve(tmpdir());
  const directory = await mkdtemp(join(tempRoot, '2stagram-mp4-'));
  if (dirname(directory) !== tempRoot)
    throw new Error('Unexpected temporary directory.');
  const file = join(directory, 'upload.mp4');
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed basename inside the private temporary directory.
    await writeFile(file, buffer, { flag: 'wx', mode: 0o600 });
    await stripContainerMetadata(file, signal);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Same fixed basename, with no request path.
    if ((await stat(file)).size > MAX_MEDIA_BYTES)
      throw new PublicationError(
        413,
        'BODY_TOO_LARGE',
        'Vidéo traitée trop volumineuse.',
      );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Same fixed basename, with no request path.
    const result = await readFile(file);
    const type = await fileTypeFromBuffer(result).catch(() => undefined);
    if (type?.mime !== 'video/mp4') throw invalidVideo();
    return result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function stripContainerMetadata(
  file: string,
  signal?: AbortSignal,
): Promise<void> {
  try {
    // ExifTool's bulk deletion leaves fixed QuickTime timestamps intact.
    await runExifTool(
      'exiftool',
      [
        '-config',
        '',
        '-overwrite_original',
        '-all=',
        '-QuickTime:CreateDate=',
        '-QuickTime:ModifyDate=',
        '-QuickTime:TrackCreateDate=',
        '-QuickTime:TrackModifyDate=',
        '-QuickTime:MediaCreateDate=',
        '-QuickTime:MediaModifyDate=',
        '--',
        file,
      ],
      {
        shell: false,
        timeout: 15_000,
        maxBuffer: 64 * 1024,
        windowsHide: true,
        signal,
      },
    );
  } catch (cause) {
    if (signal?.aborted) throw cause;
    if (
      cause &&
      typeof cause === 'object' &&
      (('code' in cause &&
        (cause.code === 'ENOENT' || cause.code === 'EACCES')) ||
        ('killed' in cause && cause.killed))
    )
      throw new PublicationError(
        503,
        'MEDIA_PROCESSING_UNAVAILABLE',
        'Traitement vidéo indisponible.',
        { cause },
      );
    throw invalidVideo(cause);
  }
}
