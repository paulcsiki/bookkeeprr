import { failureKind, type FailureKind } from '@bookkeeprr/logic';
import type { Download } from '@/api/schemas';

/** Fixed display order of the failure groups (mirrors the web Activity page). */
export const FAILURE_ORDER: readonly FailureKind[] = [
  'stalled',
  'health_rejected',
  'missing',
  'client_failed',
  'other',
];

/** Server-classified kind, else classify the raw error (older servers omit errorKind). */
export function kindOf(d: Download): FailureKind {
  const k = d.errorKind;
  if (k && (FAILURE_ORDER as readonly string[]).includes(k)) return k as FailureKind;
  return failureKind(d.error);
}
