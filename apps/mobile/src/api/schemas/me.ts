import { z } from 'zod';

export const MeResponse = z.object({
  id: z.number(),
  username: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  role: z.enum(['admin', 'user']),
  // Optional so a mobile app talking to an older server (or a test mock that
  // predates this field) still parses; the current server always sends it.
  avatarUrl: z.string().nullable().optional(),
  // Only sent to an install that has no known-device token yet (it signed in
  // before the server had them); refreshProfile keeps it.
  knownDeviceToken: z.string().optional(),
});
export type MeResponse = z.infer<typeof MeResponse>;
