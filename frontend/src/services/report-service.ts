import {
  reportCreatedSchema,
  reportPageSchema,
  reportDetailSchema,
  type CreateReport,
} from '@2stagram/shared';
import { apiRequest, ApiError } from './api-client';

export const reasons = {
  spam: 'Spam',
  harassment: 'Harcèlement',
  offensive_content: 'Contenu offensant',
  other: 'Autre',
} satisfies Record<CreateReport['reason'], string>;

/** Submits a single report, leaving identity and evidence to the server. */
export function submitReport(body: CreateReport) {
  return apiRequest('/reports', {
    method: 'POST',
    body,
    schema: reportCreatedSchema,
  });
}

/** Loads pending reports for the current reviewer in server order. */
export function listReports(cursor: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  return apiRequest('/moderation/reports?' + params, {
    schema: reportPageSchema,
  });
}

/** Loads the selected case, refusing any mismatched report. */
export async function getReport(id: number) {
  const item = await apiRequest('/moderation/reports/' + id, {
    schema: reportDetailSchema,
  });
  if (item.reportId !== id)
    throw new ApiError(200, 'INVALID_RESPONSE', 'Signalement inattendu.');
  return item;
}
