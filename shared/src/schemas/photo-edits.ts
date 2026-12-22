import { z } from 'zod';
const level = z.number().int().min(-100).max(100);
const percent = z.number().min(0).max(100);
export const photoEditsSchema = z.strictObject({
  rotation: z.union([
    z.literal(0),
    z.literal(90),
    z.literal(180),
    z.literal(270),
  ]),
  preset: z.enum(['original', 'mono', 'sepia', 'vivid', 'cool', 'warm']),
  brightness: level,
  contrast: level,
  saturation: level,
  crop: z
    .strictObject({
      x: percent,
      y: percent,
      width: percent.positive(),
      height: percent.positive(),
    })
    .refine(
      ({ x, y, width, height }) =>
        x + width <= 100.000001 && y + height <= 100.000001,
    )
    .optional(),
});
export type PhotoEdits = z.infer<typeof photoEditsSchema>;
/** Reads the optional JSON field of a multipart upload, rejecting extra fields. */
export const photoEditField = z
  .string()
  .max(512)
  .transform((input, ctx) => {
    try {
      return JSON.parse(input) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Réglages invalides.' });
      return z.NEVER;
    }
  })
  .pipe(photoEditsSchema)
  .optional();
