import { z } from 'zod';
import {
  BookSeriesSummary,
  BookSeriesDetailResponse as DetailResponse,
  CreateBookSeriesBody,
  UpdateBookSeriesBody,
  AddMemberBody,
  BookSeriesCandidate,
  MatchCandidatesBody,
  MatchCandidatesResponse,
  ConvertToBookSeriesBody,
  ConvertToBookSeriesResponse,
  MatchBookSeriesBody,
} from '@bookkeeprr/types';

export {
  CreateBookSeriesBody,
  UpdateBookSeriesBody,
  AddMemberBody,
  BookSeriesCandidate,
  MatchCandidatesBody,
  MatchCandidatesResponse,
  ConvertToBookSeriesBody,
  ConvertToBookSeriesResponse,
  MatchBookSeriesBody,
};
export const BookSeriesSummaryResponse = BookSeriesSummary;
export const BookSeriesListResponse = z.object({ bookSeries: z.array(BookSeriesSummary) });
export const BookSeriesDetailResponse = DetailResponse;
/** POST /api/book-series/{id}/members: the detail plus the collections the
 *  title was moved out of (empty when it was in none or already here). */
export const BookSeriesAddMemberResponse = DetailResponse.extend({
  moved: z.array(z.object({ fromBookSeriesId: z.number().int() })),
});
export const BookSeriesDeleteResponse = z.object({ ok: z.literal(true) });
export const BookSeriesMemberDeleteResponse = z.object({ ok: z.literal(true) });
export const BookSeriesRefreshResponse = z.object({ ok: z.literal(true) });
