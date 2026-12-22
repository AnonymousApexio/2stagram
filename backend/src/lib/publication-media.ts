import { applyPhotoEdits } from './photo-edits.ts';
import sharp from 'sharp';
import { fileTypeFromBuffer } from 'file-type';
import {
  MAX_IMAGE_PIXELS,
  MAX_MEDIA_BYTES,
  MAX_MULTIPART_BYTES,
} from '@2stagram/shared';
import { PublicationError } from './publication-errors.ts';
import { removeMp4Metadata } from './publication-mp4.ts';
import type {
  InputFile,
  ProcessedMedia,
} from '../services/publication-types.ts';

/**
 * Rejects invalid counts and byte sizes before media decoding.
 * @param input - File count, file byte length and whole request byte
 *   length.
 * @returns Normally only for one nonempty file within the fixed limits.
 * @throws PublicationError 400 for missing/empty files or 413 for excess
 *   size.
 */
export function validateUpload(input: {
  fileCount: number;
  fileSize: number;
  totalBytes: number;
}): void {
  if (input.fileCount !== 1 || input.fileSize <= 0)
    throw new PublicationError(
      400,
      'FILE_REQUIRED',
      'Un seul fichier non vide est requis.',
    );
  if (
    input.fileSize > MAX_MEDIA_BYTES ||
    input.totalBytes > MAX_MULTIPART_BYTES
  ) {
    throw new PublicationError(
      413,
      'BODY_TOO_LARGE',
      'Fichier ou requête trop volumineux.',
    );
  }
}

/**
 * Enforces positive integer dimensions and a single static image.
 * @param input - Decoded pixel width, height and optional page count.
 * @returns Normally when the image stays within the pixel limit.
 * @throws PublicationError 400 for invalid dimensions, animation or excess
 *   pixels.
 */
export function validateImageDimensions(input: {
  width?: number;
  height?: number;
  pages?: number;
}): void {
  if (
    !input.width ||
    !input.height ||
    !Number.isInteger(input.width) ||
    !Number.isInteger(input.height) ||
    input.width < 1 ||
    input.height < 1 ||
    input.width * input.height > MAX_IMAGE_PIXELS ||
    (input.pages ?? 1) !== 1
  ) {
    throw new PublicationError(
      400,
      'INVALID_IMAGE',
      'Image trop grande, animée ou invalide.',
    );
  }
}

const MAX_GIF_FRAMES = 300;

async function reencodeImage(
  buffer: Buffer,
  isGif: boolean,
  options?: Pick<InputFile, 'edits' | 'maxDimension' | 'maxBytes'>,
): Promise<ProcessedMedia> {
  const edits = options?.edits;
  const maxBytes = options?.maxBytes ?? MAX_MEDIA_BYTES;
  try {
    const decoder = sharp(buffer, {
      limitInputPixels: MAX_IMAGE_PIXELS,
      failOn: 'warning',
      animated: isGif,
    });
    const metadata = await decoder.metadata();
    const pages = metadata.pages ?? 1;
    if (isGif && pages > MAX_GIF_FRAMES)
      throw new PublicationError(
        400,
        'INVALID_IMAGE',
        'Animation trop longue (300 images maximum).',
      );
    const frameHeight = metadata.pageHeight ?? metadata.height ?? 0;
    validateImageDimensions({
      width: metadata.width,
      height: isGif ? frameHeight * pages : metadata.height,
      pages: isGif ? 1 : pages,
    });
    if (edits && pages > 1)
      throw new PublicationError(
        400,
        'INVALID_IMAGE',
        'Retouche indisponible sur les animations.',
      );
    decoder.autoOrient();
    if (edits)
      applyPhotoEdits(
        decoder,
        edits,
        metadata.autoOrient.width,
        metadata.autoOrient.height,
      );
    if (options?.maxDimension)
      decoder.resize(options.maxDimension, options.maxDimension, {
        fit: 'inside',
        withoutEnlargement: true,
      });
    const output = await decoder
      .webp()
      .timeout({ seconds: 15 })
      .toBuffer({ resolveWithObject: true });
    if (output.data.length > maxBytes)
      throw new PublicationError(
        413,
        'BODY_TOO_LARGE',
        'Image traitée trop volumineuse.',
      );
    return {
      buffer: output.data,
      extension: 'webp',
      mimeType: 'image/webp',
      width: output.info.width,
      height: output.info.pageHeight ?? output.info.height,
    };
  } catch (error) {
    if (error instanceof PublicationError) throw error;
    throw new PublicationError(
      400,
      'INVALID_IMAGE',
      'Image illisible ou invalide.',
    );
  }
}

/**
 * Detects bytes and re-encodes images without trusting client metadata.
 * @param file - Uploaded bytes with untrusted name and declared MIME, or no
 *   file.
 * @returns WebP image bytes and dimensions, or MP4 bytes processed by ExifTool.
 * @throws PublicationError 400 for invalid images, 413 for size, or 415 for
 *   format.
 */
export async function processPublicationMedia(
  file: InputFile | null | undefined,
  signal?: AbortSignal,
): Promise<ProcessedMedia> {
  if (!file)
    throw new PublicationError(400, 'FILE_REQUIRED', 'Un fichier est requis.');
  validateUpload({
    fileCount: 1,
    fileSize: file.buffer.length,
    totalBytes: file.buffer.length,
  });
  let detected;
  try {
    detected = await fileTypeFromBuffer(file.buffer);
  } catch {
    throw new PublicationError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Format de fichier non pris en charge.',
    );
  }
  if (
    detected &&
    ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(
      detected.mime,
    )
  )
    return reencodeImage(file.buffer, detected.mime === 'image/gif', {
      edits: file.edits,
      maxDimension: file.maxDimension,
      maxBytes: file.maxBytes,
    });
  if (detected?.mime === 'video/mp4') {
    if (file.edits)
      throw new PublicationError(
        400,
        'INVALID_IMAGE',
        'Retouche réservée aux photos.',
      );
    return {
      buffer: await removeMp4Metadata(file.buffer, signal),
      mimeType: detected.mime,
      extension: 'mp4',
      width: null,
      height: null,
    };
  }
  throw new PublicationError(
    415,
    'UNSUPPORTED_MEDIA_TYPE',
    'Format de fichier non pris en charge.',
  );
}
