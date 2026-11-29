import { z } from 'zod';

// Book series are per-format: ebooks OR audiobooks only.
export const BookSeriesContentType = z.enum(['ebook', 'audiobook']);
export const BookSeriesSource = z.enum([
  'manual',
  'openlibrary',
  'itunes',
  'audible',
  'googlebooks',
]);

export const BookSeriesSummary = z.object({
  id: z.number().int(),
  name: z.string(),
  contentType: BookSeriesContentType,
  coverUrl: z.string().nullable(),
  totalBooks: z.number().int().nullable(),
  memberCount: z.number().int(),
  source: BookSeriesSource,
});
export type BookSeriesSummary = z.infer<typeof BookSeriesSummary>;

export const BookSeriesEntry = z.object({
  position: z.number().nullable(),
  title: z.string(),
  externalRef: z.string().nullable(),
  coverUrl: z.string().nullable(),
  owned: z.boolean(),
  seriesId: z.number().int().nullable(), // set when owned
});
export type BookSeriesEntry = z.infer<typeof BookSeriesEntry>;

export const BookSeriesDetailResponse = BookSeriesSummary.extend({
  description: z.string().nullable(),
  books: z.array(BookSeriesEntry),
});
export type BookSeriesDetailResponse = z.infer<typeof BookSeriesDetailResponse>;

export const CreateBookSeriesBody = z.object({
  name: z.string().trim().min(1).max(200),
  contentType: BookSeriesContentType,
  description: z.string().nullable().optional(),
  coverUrl: z.string().url().nullable().optional(),
});
export const UpdateBookSeriesBody = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().nullable().optional(),
    coverUrl: z.string().url().nullable().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'at least one field required' });

export const AddMemberBody = z.object({
  seriesId: z.number().int().positive(),
  position: z.number().nullable().optional(),
});

// --- Convert-to-collection (candidate discovery + convert/match) ---

/** Provider-identified candidates only - 'manual' is not a matchable source. */
export const BookSeriesCandidateSource = z.enum([
  'openlibrary',
  'itunes',
  'audible',
  'googlebooks',
]);
export type BookSeriesCandidateSource = z.infer<typeof BookSeriesCandidateSource>;

export const BookSeriesCandidateEntry = z.object({
  position: z.number().nullable(),
  title: z.string(),
  externalRef: z.string().nullable(),
  coverUrl: z.string().nullable(),
});
export type BookSeriesCandidateEntry = z.infer<typeof BookSeriesCandidateEntry>;

export const BookSeriesCandidate = z.object({
  source: BookSeriesCandidateSource,
  contentType: BookSeriesContentType,
  externalId: z.string().min(1),
  name: z.string().min(1),
  coverUrl: z.string().nullable(),
  description: z.string().nullable(),
  totalBooks: z.number().int().nullable(),
  entries: z.array(BookSeriesCandidateEntry),
  /** Which of the request's seriesIds this saga matched (empty in query mode). */
  matchedSeriesIds: z.array(z.number().int()),
});
export type BookSeriesCandidate = z.infer<typeof BookSeriesCandidate>;

export const MatchCandidatesBody = z
  .object({
    contentType: BookSeriesContentType,
    seriesIds: z.array(z.number().int().positive()).min(1).max(50).optional(),
    query: z.string().trim().min(1).max(200).optional(),
  })
  .refine((b) => (b.seriesIds !== undefined) !== (b.query !== undefined), {
    message: 'exactly one of seriesIds or query required',
  });
export type MatchCandidatesBody = z.infer<typeof MatchCandidatesBody>;

export const MatchCandidatesResponse = z.object({
  candidates: z.array(BookSeriesCandidate),
});
export type MatchCandidatesResponse = z.infer<typeof MatchCandidatesResponse>;

export const ConvertToBookSeriesBody = z
  .object({
    seriesIds: z.array(z.number().int().positive()).min(1).max(50),
    candidate: BookSeriesCandidate.optional(),
    manualName: z.string().trim().min(1).max(200).optional(),
    /** Merge the titles into this existing collection (no candidate or name). */
    targetBookSeriesId: z.number().int().positive().optional(),
  })
  .refine(
    (b) =>
      [b.candidate, b.manualName, b.targetBookSeriesId].filter((v) => v !== undefined).length === 1,
    { message: 'exactly one of candidate, manualName or targetBookSeriesId required' },
  );
export type ConvertToBookSeriesBody = z.infer<typeof ConvertToBookSeriesBody>;

export const ConvertToBookSeriesResponse = z.object({
  bookSeriesId: z.number().int(),
  /** True when the titles merged into an existing collection instead of creating one. */
  merged: z.boolean(),
  moved: z.array(z.object({ seriesId: z.number().int(), fromBookSeriesId: z.number().int() })),
});
export type ConvertToBookSeriesResponse = z.infer<typeof ConvertToBookSeriesResponse>;

export const MatchBookSeriesBody = z.object({ candidate: BookSeriesCandidate });
export type MatchBookSeriesBody = z.infer<typeof MatchBookSeriesBody>;
