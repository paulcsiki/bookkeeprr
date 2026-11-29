import { Badge, type BadgeTone } from '@/components/kit';
import type { AuditVerb } from '@/api/schemas';

const TONE: Record<AuditVerb, BadgeTone> = {
  create: 'ok',
  update: 'info',
  delete: 'err',
  login: 'primary',
};

/** The event's verb as a solid badge: create ok, update info, delete err, sign-in primary. */
export function VerbBadge({ verb }: { verb: AuditVerb }) {
  return <Badge tone={TONE[verb]}>{verb.toUpperCase()}</Badge>;
}
