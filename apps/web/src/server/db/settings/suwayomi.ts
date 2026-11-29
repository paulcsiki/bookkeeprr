import type { z } from 'zod';
import { SuwayomiSettingsSchema } from '@/server/openapi/schemas/settings';
import type { SuwayomiConnection } from '@/server/integrations/suwayomi/client';
import { defineSetting } from '../settings';

// Single-sourced in the OpenAPI schema module (also the PUT /api/settings/suwayomi body).
export { SuwayomiSettingsSchema };

export type SuwayomiSettings = z.infer<typeof SuwayomiSettingsSchema>;

const DEFAULT: SuwayomiSettings = {
  enabled: false,
  baseUrl: '',
  authMode: 'none',
  username: '',
  password: '',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

export const suwayomiSetting = defineSetting(
  'suwayomi.connection',
  SuwayomiSettingsSchema,
  DEFAULT,
);

export function isSuwayomiConfigured(s: SuwayomiSettings): boolean {
  return s.enabled && s.baseUrl !== '';
}

export function toConnection(s: SuwayomiSettings): SuwayomiConnection {
  return {
    baseUrl: s.baseUrl,
    authMode: s.authMode,
    username: s.username,
    password: s.password,
  };
}
