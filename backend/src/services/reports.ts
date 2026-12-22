import {
  createReportSchema,
  decisionSchema,
  encodePostCursor,
  postPathIdSchema,
  profilePostsQuerySchema,
  type ReportDetail,
  type ReportPage,
} from '@2stagram/shared';
import type { createReportRepository } from '../repositories/reports.ts';
import { PublicationError } from '../lib/publication-errors.ts';

/**
 * Validates member input and constructs the pending queue cursor.
 * @param store - Report persistence and scoped projections.
 * @returns Submission and review services.
 */
export function createReportService(
  store: ReturnType<typeof createReportRepository>,
) {
  function create(viewer: number, input: unknown) {
    const body = createReportSchema.parse(input);
    if (body.targetType === 'user' && body.targetId === viewer)
      throw new PublicationError(400, 'VALIDATION_ERROR', 'Cible invalide.');
    return store.create(viewer, body);
  }
  function list(viewer: number, input: unknown): ReportPage {
    const query = profilePostsQuerySchema.parse(input);
    const rows = store.list(viewer, query);
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodePostCursor({ at: last.reportedAt, id: last.reportId })
          : null,
    };
  }
  function detail(viewer: number, id: unknown): ReportDetail {
    return store.detail(viewer, postPathIdSchema.parse(id));
  }
  return {
    create,
    list,
    detail,
    active: store.active,
    decide(viewer: number, id: unknown, input: unknown) {
      store.decide(
        viewer,
        postPathIdSchema.parse(id),
        decisionSchema.parse(input),
      );
    },
    lift(viewer: number, id: unknown) {
      store.lift(viewer, postPathIdSchema.parse(id));
    },
  };
}
