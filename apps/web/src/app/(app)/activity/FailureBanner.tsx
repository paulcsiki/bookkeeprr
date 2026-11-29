'use client';

import { useState } from 'react';
import { TriangleAlert, X } from 'lucide-react';
import type { ActivityRow } from './ActivityRowCard';
import { kindOf } from './failure-kinds';

const DISMISS_KEY = 'bookkeeprr.activity.failBannerDismissed';

function readDismissed(): number | null {
  try {
    const v = window.localStorage.getItem(DISMISS_KEY);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}

export function FailureBanner({ rows }: { rows: ActivityRow[] }): React.JSX.Element | null {
  const failed = rows.filter((r) => r.status === 'failed');
  const [dismissedAt, setDismissedAt] = useState<number | null>(() =>
    typeof window === 'undefined' ? null : readDismissed(),
  );
  const total = failed.length;
  if (total === 0 || dismissedAt === total) return null;

  const n = (k: string): number => failed.filter((r) => kindOf(r) === k).length;
  const parts = [
    [n('stalled'), 'stalled'],
    [n('health_rejected'), 'health check rejected'],
    [n('missing'), 'missing'],
  ]
    .filter(([c]) => (c as number) > 0)
    .map(([c, l]) => `${c} ${l}`);
  const noun = total === 1 ? 'download' : 'downloads';
  const head =
    parts.length > 0 ? `${total} failed ${noun}: ${parts.join(', ')}.` : `${total} failed ${noun}.`;
  const text = `${head} Stalls usually resolve with a re-search.`;

  const dismiss = (): void => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(total));
    } catch {
      /* storage unavailable; dismiss for this view only */
    }
    setDismissedAt(total);
  };

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-md border border-l-2 border-l-[var(--color-warn)] bg-card px-4 py-3"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" />
      <p className="flex-1 text-sm">{text}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
