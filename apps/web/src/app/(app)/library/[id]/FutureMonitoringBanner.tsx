'use client';

import { useState } from 'react';
import { BellOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';

/** Fixed slot height so the grid below never moves when the banner comes or goes. */
export const BANNER_SLOT = 'mb-5 h-14';

/**
 * Explains `future` monitoring on a series whose earlier units are not watched
 * and, for users who may change it (admins), offers to switch to `all` (which
 * queues the release search).
 */
export function FutureMonitoringBanner({
  seriesId,
  count,
  one,
  many,
  canChange,
  onChanged,
}: {
  seriesId: number;
  count: number;
  /** Lower-case singular and plural unit nouns, e.g. "volume" / "volumes". */
  one: string;
  many: string;
  /** Show Monitor all. Changing monitoring is admin-only (members get 403). */
  canChange: boolean;
  onChanged?: (() => void) | undefined;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);

  async function monitorAll(): Promise<void> {
    if (busy) return;
    setBusy(true);
    let succeeded = false;
    try {
      const r = await apiFetch(`/api/series/${seriesId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ monitoring: 'all' }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
        toast.error('Could not change monitoring', {
          description: body.error ?? body.message ?? `HTTP ${r.status}`,
        });
        return;
      }
      // Stay busy after success: the banner unmounts once the refetched data lands.
      succeeded = true;
      onChanged?.();
    } catch (err) {
      toast.error('Could not change monitoring', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (!succeeded) setBusy(false);
    }
  }

  const message = `Only new ${many} are watched. ${count} earlier ${count === 1 ? one : many} ${count === 1 ? 'is' : 'are'} not monitored.`;

  return (
    <div
      data-testid="future-banner"
      className="flex h-full items-center gap-3 rounded-xl border border-border bg-card px-4"
    >
      <BellOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p
        className="min-w-0 flex-1 line-clamp-2 text-[13.5px] leading-snug text-foreground"
        title={message}
      >
        {message}
      </p>
      {canChange && (
        <button
          type="button"
          onClick={() => void monitorAll()}
          disabled={busy}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13.5px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-70"
        >
          {busy && (
            <Loader2
              data-testid="monitor-all-spinner"
              className="size-4 animate-spin"
              aria-hidden
            />
          )}
          Monitor all
        </button>
      )}
    </div>
  );
}
