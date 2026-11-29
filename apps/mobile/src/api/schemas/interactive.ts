import { z } from 'zod';

// POST /api/series/:id/manual-grab: the user pastes their own magnet link and
// the server queues it through the normal download pipeline.
export const ManualGrabResponse = z.object({
  releaseId: z.number().int().positive(),
  downloadId: z.number().int().positive(),
});
export type ManualGrabResponse = z.infer<typeof ManualGrabResponse>;
