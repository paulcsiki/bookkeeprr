import { z } from 'zod';
import { defineSetting } from '../settings';

/** Default and bounds of the torrent stall timeout, in minutes. */
export const STALL_TIMEOUT_DEFAULT_MINUTES = 30;
export const STALL_TIMEOUT_MIN_MINUTES = 5;
export const STALL_TIMEOUT_MAX_MINUTES = 1440;

export const AutoGrabSchema = z.object({
  dryRun: z.boolean(),
  /** A torrent with no progress for this long is failed and removed (data kept). */
  stallTimeoutMinutes: z
    .number()
    .int()
    .min(STALL_TIMEOUT_MIN_MINUTES)
    .max(STALL_TIMEOUT_MAX_MINUTES)
    .default(STALL_TIMEOUT_DEFAULT_MINUTES),
});

export type AutoGrabConfig = z.infer<typeof AutoGrabSchema>;

export const DEFAULT_AUTO_GRAB: AutoGrabConfig = {
  dryRun: false,
  stallTimeoutMinutes: STALL_TIMEOUT_DEFAULT_MINUTES,
};

export const autoGrabSetting = defineSetting('auto-grab.config', AutoGrabSchema, DEFAULT_AUTO_GRAB);
