import { z } from 'zod';

// GET /api/mobile/version (anonymous). `app_latest` is the newest app build
// live in both stores (null when unknown) with the two store links; older
// servers omit all three, and the app then shows no update prompt.
export const VersionResponse = z.object({
  current: z.string(),
  min_supported: z.string(),
  app_latest: z.string().nullable().optional().catch(null),
  app_store_url: z.string().url().optional().catch(undefined),
  play_store_url: z.string().url().optional().catch(undefined),
});
export type VersionResponse = z.infer<typeof VersionResponse>;
