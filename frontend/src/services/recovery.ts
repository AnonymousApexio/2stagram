import {
  forgotPasswordResponseSchema,
  type ForgotPassword,
  type ResetPassword,
} from '@2stagram/shared';
import { apiRequest } from './api-client';

/** Requests a link without checking whether the email address is registered. */
export function requestReset(body: ForgotPassword) {
  return apiRequest('/auth/forgot-password', {
    method: 'POST',
    body,
    schema: forgotPasswordResponseSchema,
    redirectOnUnauthorized: false,
  });
}
/** Leaves token errors on the public recovery screen. */
export function confirmReset(body: ResetPassword) {
  return apiRequest('/auth/reset-password', {
    method: 'POST',
    body,
    redirectOnUnauthorized: false,
  });
}
