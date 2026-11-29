import { failureKind } from '@bookkeeprr/logic';
import type { ActivityErrorKind, ActivityRow } from './ActivityRowCard';

export const FAILURE_ORDER: readonly ActivityErrorKind[] = [
  'stalled',
  'health_rejected',
  'missing',
  'client_failed',
  'other',
];

export function kindOf(row: ActivityRow): ActivityErrorKind {
  return row.errorKind ?? failureKind(row.error);
}
