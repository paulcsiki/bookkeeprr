import { z } from 'zod';
import { defineSetting } from '../settings';

export const PublicUrlSchema = z.object({ url: z.string().url().nullable() });

export type PublicUrl = z.infer<typeof PublicUrlSchema>;

/** Operator-configured external origin; null means derive it from the request. */
export const publicUrlSetting = defineSetting('server.public_url', PublicUrlSchema, {
  url: null,
});
