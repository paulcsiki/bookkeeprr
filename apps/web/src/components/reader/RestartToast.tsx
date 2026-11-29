'use client';

import { RotateCw, X } from 'lucide-react';

export interface RestartToastProps {
  /** When provided, a close affordance is shown. */
  onDismiss?: () => void;
}

/**
 * "You finished this last time. Starting from the beginning." Shown for one
 * beat (the caller auto-dismisses after 2.6 s) when a finished readable is
 * reopened and reset to the start. Sits above the bottom rail.
 */
export function RestartToast({ onDismiss }: RestartToastProps): React.JSX.Element {
  return (
    <div
      role="status"
      data-testid="reader-restart-toast"
      className="rd-popin absolute bottom-6 left-1/2 z-50 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2.5 rounded-full border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] py-2 pl-3 pr-2 shadow-2xl"
    >
      <RotateCw className="size-4 shrink-0 text-[var(--reader-accent)]" aria-hidden />
      <span className="text-[13.5px] text-[var(--reader-ink)]">
        You finished this last time. Starting from the beginning.
      </span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="grid size-7 shrink-0 place-items-center rounded-full text-[var(--reader-ink-soft)] hover:bg-[var(--reader-chrome-2)]"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}
