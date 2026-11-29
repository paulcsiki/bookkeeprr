import { z } from 'zod';

// GET /api/series/:id/acquisition - live per-unit acquisition state.
export const UnitState = z.enum([
  'owned',
  'importing',
  'downloading',
  'queued',
  'searching',
  'missing',
  'upcoming',
  'unmonitored',
]);
export type UnitState = z.infer<typeof UnitState>;

export const AcquisitionUnit = z.object({
  unitId: z.number().int(),
  // A unit kind this client does not know yet becomes "other", which no tab
  // shows, instead of rejecting the whole response.
  kind: z.enum(['volume', 'chapter', 'other']).catch('other'),
  number: z.number(),
  // A state this client does not know yet degrades to "missing".
  state: UnitState.catch('missing'),
  progress: z.number().nullable().optional().default(null),
  speedBps: z.number().nullable().optional().default(null),
  etaSeconds: z.number().nullable().optional().default(null),
  releaseTitle: z.string().nullable().optional().default(null),
  client: z.string().nullable().optional().default(null),
  downloadId: z.number().nullable().optional().default(null),
  updatedAt: z.string().nullable().optional().default(null),
});
export type AcquisitionUnit = z.infer<typeof AcquisitionUnit>;

export const SeriesAcquisition = z.object({
  seriesId: z.number().int(),
  // An unknown targeting mode falls back to "exact" (no series strip).
  unitTargeting: z.enum(['exact', 'series']).catch('exact'),
  // Fields from the follow-up spec: absent on a server that has not shipped it.
  seriesDownloads: z.number().optional(),
  monitoring: z.string().optional(),
  futureFloor: z.number().nullable().optional(),
  jobs: z.object({
    searching: z.boolean(),
    importing: z.boolean(),
    hydrating: z.boolean(),
  }),
  units: z.array(AcquisitionUnit),
  counts: z.object({
    owned: z.number(),
    total: z.number(),
    inFlight: z.number(),
  }),
});
export type SeriesAcquisition = z.infer<typeof SeriesAcquisition>;
