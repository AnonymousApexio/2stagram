import {
  photoEditsSchema,
  captionSchema,
  MAX_MEDIA_BYTES,
} from '@2stagram/shared';
import { z } from 'zod';
export const mediaTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
];
export const schema = z.object({
  edits: photoEditsSchema.optional(),
  file: z
    .file()
    .min(1, 'Le fichier est vide.')
    .max(MAX_MEDIA_BYTES, 'Le fichier dépasse 25 Mio.')
    .mime(
      mediaTypes,
      'Choisissez une image JPEG, PNG, WebP, GIF ou une vidéo MP4.',
    )
    .optional(),
  caption: z
    .string()
    .refine(
      (value) => !value.trim() || captionSchema.safeParse(value).success,
      'La description dépasse 2 200 caractères.',
    ),
});
export type Draft = z.infer<typeof schema>;
