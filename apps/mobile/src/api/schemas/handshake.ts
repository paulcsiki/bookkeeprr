import { z } from 'zod';
import { AUTH_MODES } from '@bookkeeprr/types';

// Single source of truth, shared with the server (packages/types).
export const AuthMode = z.enum(AUTH_MODES);
export type AuthMode = z.infer<typeof AuthMode>;

export const HandshakeResponse = z.object({
  server_version: z.string(),
  supported_auth_modes: z.array(AuthMode).min(1),
  brand: z.string(),
  push_enabled: z.boolean().default(false),
  // True until the server's first-run wizard has been completed. Older
  // servers omit it (treated as set up).
  setup_required: z.boolean().default(false),
  // True once any account exists. Older servers omit it (unknown).
  admin_exists: z.boolean().optional(),
  // A stable 32-hex id, the same at every address (newer servers).
  server_id: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .optional()
    .catch(undefined),
});
export type HandshakeResponse = z.infer<typeof HandshakeResponse>;
