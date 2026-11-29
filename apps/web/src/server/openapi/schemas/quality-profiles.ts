import { z } from 'zod';
export { MessageResponse } from './common';

// ─────────────────────────────────────────────────────────────────────────────
// Quality profiles family: the profile row (responses) plus the create/patch
// bodies, authored from the handlers' actual NextResponse.json payloads.
// ─────────────────────────────────────────────────────────────────────────────

/** A `quality_profiles` table row as serialized to JSON. Transcribed from the
 *  `qualityProfiles` table in src/server/db/schema.ts. */
export const QualityProfileRow = z.object({
  id: z.number().int(),
  name: z.string(),
  preferCompleteBatches: z.boolean(),
  // JSON-encoded string arrays (e.g. '["en"]') — stored verbatim.
  preferredGroupsJson: z.string(),
  preferredLanguagesJson: z.string(),
  minSizeMb: z.number().int().nullable(),
  maxSizeMb: z.number().int().nullable(),
  isDefault: z.boolean(),
});

/** GET /api/quality-profiles 200 — the array directly (not wrapped). */
export const QualityProfilesListResponse = z.array(QualityProfileRow);

const Size = z.number().int().min(0).max(1_000_000).nullable();

const ProfileFields = {
  name: z.string().trim().min(1).max(100),
  /** Release groups in preference order (first = most preferred). */
  preferredGroups: z.array(z.string().trim().min(1).max(100)).max(50),
  /** Preferred release languages, e.g. `["en"]`. */
  preferredLanguages: z.array(z.enum(['en', 'jp'])).max(2),
  minSizeMb: Size,
  maxSizeMb: Size,
  preferCompleteBatches: z.boolean(),
};

function sizesOrdered(b: { minSizeMb?: number | null; maxSizeMb?: number | null }): boolean {
  return b.minSizeMb == null || b.maxSizeMb == null || b.minSizeMb <= b.maxSizeMb;
}

/** POST /api/quality-profiles body. Only `name` is required. */
export const QualityProfileCreateBody = z
  .object({
    name: ProfileFields.name,
    preferredGroups: ProfileFields.preferredGroups.optional(),
    preferredLanguages: ProfileFields.preferredLanguages.optional(),
    minSizeMb: ProfileFields.minSizeMb.optional(),
    maxSizeMb: ProfileFields.maxSizeMb.optional(),
    preferCompleteBatches: ProfileFields.preferCompleteBatches.optional(),
  })
  .strict()
  .refine(sizesOrdered, { message: 'minSizeMb must not exceed maxSizeMb' });

/** PATCH /api/quality-profiles/{id} body: a partial merge. */
export const QualityProfilePatchBody = z
  .object({
    name: ProfileFields.name.optional(),
    preferredGroups: ProfileFields.preferredGroups.optional(),
    preferredLanguages: ProfileFields.preferredLanguages.optional(),
    minSizeMb: ProfileFields.minSizeMb.optional(),
    maxSizeMb: ProfileFields.maxSizeMb.optional(),
    preferCompleteBatches: ProfileFields.preferCompleteBatches.optional(),
  })
  .strict()
  .refine(sizesOrdered, { message: 'minSizeMb must not exceed maxSizeMb' });

/** DELETE /api/quality-profiles/{id} 409: the default profile, or one in use. */
export const QualityProfileDeleteConflict = z.object({
  message: z.string(),
  /** Series using the profile (0 when refused for being the default). */
  seriesCount: z.number().int(),
});

/** DELETE /api/quality-profiles/{id} 200. */
export const QualityProfileDeleteResponse = z.object({ ok: z.literal(true) });
