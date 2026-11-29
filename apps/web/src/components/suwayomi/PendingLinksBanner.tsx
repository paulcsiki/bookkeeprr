'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Link2, X } from 'lucide-react';
import { SUWAYOMI_KEYS, listLinks } from './api';

/** The Suwayomi links review page (Settings). */
export const SUWAYOMI_LINKS_REVIEW_HREF = '/settings/suwayomi/links';

async function pendingCount(): Promise<number> {
  const [proposed, broken] = await Promise.all([listLinks('proposed'), listLinks('broken')]);
  return proposed.length + broken.length;
}

/**
 * Admin attention bar for Suwayomi links awaiting review. The caller gates on
 * admin + configured; renders nothing on load, error or zero. "Review links"
 * opens the Settings review page; dismiss hides it until the next page load.
 */
export function PendingLinksBanner(): React.JSX.Element | null {
  const q = useQuery({ queryKey: SUWAYOMI_KEYS.pendingCount, queryFn: pendingCount });
  const [dismissed, setDismissed] = useState(false);
  const n = q.data;
  if (dismissed || q.isError || n === undefined || n <= 0) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 pl-4"
    >
      <span
        className="grid size-8 shrink-0 place-items-center rounded-lg"
        style={{ background: 'var(--color-warn)', color: 'var(--color-warn-foreground)' }}
      >
        <Link2 className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-medium text-foreground">
          <span className="font-mono">{n}</span>
          {` Suwayomi ${n === 1 ? 'link needs' : 'links need'} review`}
        </div>
        <div className="text-[13px] text-muted-foreground">
          The auto-linker was not sure about {n === 1 ? 'this match' : 'these matches'}. Confirm or
          fix {n === 1 ? 'it' : 'them'} so chapters keep syncing.
        </div>
      </div>
      <Link
        href={SUWAYOMI_LINKS_REVIEW_HREF}
        className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-elevated px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-hover"
      >
        Review links
      </Link>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss"
        className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
