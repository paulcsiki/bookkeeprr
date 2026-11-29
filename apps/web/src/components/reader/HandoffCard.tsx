'use client';

import { Smartphone, X } from 'lucide-react';

export type HandoffCardProps = {
  deviceName: string;
  /** The other device's position, 0..1. */
  position: number;
  /** Optional chapter / page context for the other device's place. */
  chapter?: string;
  lastSyncedAgo?: string;
  onResume: () => void;
  /** Stay here: hide the card for this session. */
  onDismiss?: () => void;
};

/**
 * "You're further ahead on your iPhone" card: shown when another device's
 * saved place is meaningfully ahead of this one, with a Jump there action.
 * Uses `--reader-*` tokens only so it reads on every page theme.
 */
export function HandoffCard({
  deviceName,
  position,
  chapter,
  lastSyncedAgo = 'just now',
  onResume,
  onDismiss,
}: HandoffCardProps): React.JSX.Element {
  const pct = Math.round(position * 100);
  return (
    <div
      data-testid="reader-handoff"
      className="rd-popin flex w-full items-center gap-3 rounded-2xl border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] p-3 pl-3.5 shadow-2xl"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--reader-accent)] text-primary-foreground">
        <Smartphone className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-semibold text-[var(--reader-ink)]">
          Continue from your {deviceName}
        </div>
        <div className="truncate font-mono text-[12px] text-[var(--reader-ink-soft)]">
          {chapter ? `${chapter} · ` : ''}
          {pct}% · synced {lastSyncedAgo}
        </div>
      </div>
      <button
        type="button"
        onClick={onResume}
        className="h-9 shrink-0 rounded-lg bg-[var(--reader-accent)] px-3.5 text-[13px] font-semibold text-primary-foreground"
      >
        Resume
      </button>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Stay here"
          title="Stay here"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-[var(--reader-ink-soft)] hover:bg-[var(--reader-chrome-2)]"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
