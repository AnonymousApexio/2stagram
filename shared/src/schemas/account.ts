import { z } from 'zod';
import {
  usernameSchema,
  emailSchema,
  phoneSchema,
  passwordSchema,
  loginPasswordSchema,
} from './auth.js';
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const credentialsPatchSchema = z
  .strictObject({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined));
export type CredentialsPatch = z.infer<typeof credentialsPatchSchema>;
export const credentialsSchema = z.strictObject({
  username: usernameSchema,
  email: z.string(),
  phone: z.string().nullable(),
});
export const passwordChangeSchema = z.strictObject({
  currentPassword: loginPasswordSchema,
  newPassword: passwordSchema,
});
export const deleteAccountSchema = z.strictObject({
  password: loginPasswordSchema,
});
export const avatarResponseSchema = z.strictObject({
  avatarUrl: z.string().regex(/^\/api\/v1\/users\/[a-zA-Z0-9_]{3,30}\/avatar$/),
});
