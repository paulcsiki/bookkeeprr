// Re-export and wrap the canonical book-series schemas from @bookkeeprr/types.
// The shared package ships the zod schemas; this file re-exports them for
// mobile consumers and adds the list-response wrapper used by GET /api/book-series.
import { z } from 'zod';
import {
  BookSeriesContentType,
  BookSeriesSource,
  BookSeriesSummary,
  BookSeriesEntry,
  BookSeriesDetailResponse,
  BookSeriesCandidate,
  BookSeriesCandidateEntry,
  BookSeriesCandidateSource,
  MatchCandidatesResponse,
  ConvertToBookSeriesResponse,
} from '@bookkeeprr/types';

export {
  BookSeriesContentType,
  BookSeriesSource,
  BookSeriesSummary,
  BookSeriesEntry,
  BookSeriesDetailResponse,
  BookSeriesCandidate,
  BookSeriesCandidateEntry,
  BookSeriesCandidateSource,
  MatchCandidatesResponse,
  ConvertToBookSeriesResponse,
};
export type { BookSeriesSummary as BookSeriesSummaryType } from '@bookkeeprr/types';
export type { BookSeriesDetailResponse as BookSeriesDetailResponseType } from '@bookkeeprr/types';
export type { BookSeriesCandidate as BookSeriesCandidateType } from '@bookkeeprr/types';
export type { ConvertToBookSeriesResponse as ConvertToBookSeriesResponseType } from '@bookkeeprr/types';

// Inferred string-union types for use in function signatures.
export type BookSeriesContentTypeValue = z.infer<typeof BookSeriesContentType>;
export type BookSeriesSourceValue = z.infer<typeof BookSeriesSource>;

export const BookSeriesListResponse = z.object({
  bookSeries: z.array(BookSeriesSummary),
});
export type BookSeriesListResponse = z.infer<typeof BookSeriesListResponse>;

/**
 * POST /api/book-series/{id}/members: the refreshed detail plus `moved`, the
 * collections the title left (assign means move). Older servers omit `moved`.
 */
export const AssignMemberResponse = BookSeriesDetailResponse.extend({
  moved: z
    .array(z.object({ fromBookSeriesId: z.number().int() }))
    .optional()
    .default([]),
});
export type AssignMemberResponse = z.infer<typeof AssignMemberResponse>;
