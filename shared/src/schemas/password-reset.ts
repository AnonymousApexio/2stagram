import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth.js';

/** Public recovery request with the registration email normalization. */
export const forgotPasswordSchema = z.strictObject({ email: emailSchema });
export type ForgotPassword = z.infer<typeof forgotPasswordSchema>;

/** Opaque input. Only a stored digest can authorize the change. */
export const resetPasswordSchema = forgotPasswordSchema.extend({
  token: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export type ResetPassword = z.infer<typeof resetPasswordSchema>;

/** Never include delivery status or personal information. */
export const forgotPasswordResponseSchema = z.strictObject({
  message: z.string().min(1),
});
export type ForgotPasswordResponse = z.infer<
  typeof forgotPasswordResponseSchema
>;
