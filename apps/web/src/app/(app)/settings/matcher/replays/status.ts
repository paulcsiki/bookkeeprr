import type { PillTone } from '@/components/settings/ui';

/** Pill tone for a replay run status. */
export function replayStatusTone(status: string): PillTone {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'err';
  if (status === 'running') return 'warn';
  return 'muted';
}
