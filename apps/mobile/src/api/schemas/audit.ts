import { z } from 'zod';

export const AuditVerb = z.enum(['create', 'update', 'delete', 'login']);
export type AuditVerb = z.infer<typeof AuditVerb>;

export const AuditActor = z.object({
  userId: z.number().int().positive(),
  username: z.string(),
  role: z.enum(['admin', 'user']),
});

export const AuditEvent = z.object({
  id: z.number().int().positive(),
  occurredAt: z.string(),
  actor: AuditActor.nullable(),
  verb: AuditVerb,
  action: z.string(),
  target: z.string(),
  diff: z.string(),
});
export type AuditEvent = z.infer<typeof AuditEvent>;

export const AuditEventsResponse = z.object({
  rows: z.array(AuditEvent),
  total: z.number().int().nonnegative(),
  // Opaque: `k:<timestampMs>:<id>` on current servers, an offset on older ones.
  // Sent back as is; never parsed. A number (never sent today) is kept as text.
  nextCursor: z
    .union([z.string(), z.number()])
    .transform((c) => String(c))
    .optional(),
});
export type AuditEventsResponse = z.infer<typeof AuditEventsResponse>;
