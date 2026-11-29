'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActivityRowCard, type ActivityErrorKind, type ActivityRow } from './ActivityRowCard';
import { FAILURE_ORDER, kindOf } from './failure-kinds';

const COPY: Record<ActivityErrorKind, { label: string; text: string; rule: string }> = {
  stalled: {
    label: 'Stalled',
    text: 'Transfer stayed at zero for the stall window. A re-search usually finds a healthier release.',
    rule: 'border-l-[var(--color-warn)]',
  },
  health_rejected: {
    label: 'Health check rejected',
    text: 'Downloaded, but failed validation after download (empty or corrupt file).',
    rule: 'border-l-[var(--color-err)]',
  },
  missing: {
    label: 'Missing from client',
    text: 'The download disappeared from the download client.',
    rule: 'border-l-[var(--color-warn)]',
  },
  client_failed: {
    label: 'Client error',
    text: 'The download client reported a failure.',
    rule: 'border-l-[var(--color-err)]',
  },
  other: {
    label: 'Other',
    text: 'Failed for another reason. Open the row for details.',
    rule: 'border-l-[var(--color-warn)]',
  },
};

function Group({
  kind,
  rows,
  onRetryKind,
  retryPending,
  renderActions,
}: {
  kind: ActivityErrorKind;
  rows: ActivityRow[];
  /** Omitted for members: no Retry all buttons. */
  onRetryKind?: (kind: ActivityErrorKind) => void;
  retryPending?: boolean;
  renderActions?: (row: ActivityRow) => React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const c = COPY[kind];
  return (
    <section aria-label={c.label} className={`border-l-2 bg-card ${c.rule} rounded-md`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Collapse ${c.label}` : `Expand ${c.label}`}
          onClick={() => setOpen((o) => !o)}
          className="text-muted-foreground"
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <span
          data-testid="failure-group-label"
          className="font-mono text-xs uppercase tracking-wide"
        >
          {c.label}
        </span>
        <span data-testid="failure-group-count" className="font-mono text-xs tabular-nums">
          {rows.length}
        </span>
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{c.text}</p>
        {onRetryKind && (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Retry all ${c.label}`}
            disabled={retryPending}
            onClick={() => onRetryKind(kind)}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Retry all
          </Button>
        )}
      </header>
      {open && (
        <ul className="divide-y divide-border px-4">
          {rows.map((r) => (
            <ActivityRowCard key={r.id} row={r} actions={renderActions?.(r)} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function FailureGroups({
  rows,
  onRetryKind,
  retryPending,
  renderActions,
}: {
  rows: ActivityRow[];
  /** Omitted for members: no Retry all buttons. */
  onRetryKind?: (kind: ActivityErrorKind) => void;
  /** Disables every group's Retry all while a bulk retry is in flight. */
  retryPending?: boolean;
  renderActions?: (row: ActivityRow) => React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      {FAILURE_ORDER.map((kind) => {
        const inKind = rows.filter((r) => kindOf(r) === kind);
        if (inKind.length === 0) return null;
        return (
          <Group
            key={kind}
            kind={kind}
            rows={inKind}
            onRetryKind={onRetryKind}
            retryPending={retryPending}
            renderActions={renderActions}
          />
        );
      })}
    </div>
  );
}
