'use client';

import { CircleCheck } from 'lucide-react';
import { AuthAlert } from '@/components/auth/AuthFields';
import { StepEyebrow, StepLede, StepTitle } from '../primitives';

export type LaunchRow = {
  label: string;
  value: string;
  /** False renders an empty ring and dims the value ("Not set up"). */
  ok: boolean;
  /** Step index the Edit link jumps to. */
  step: number;
};

type Props = { rows: LaunchRow[]; onEdit: (step: number) => void; error: string | null };

export function LaunchStep({ rows, onEdit, error }: Props): React.JSX.Element {
  return (
    <div className="max-w-[640px]">
      <StepEyebrow n={5} />
      <StepTitle>Ready to launch</StepTitle>
      <StepLede>Check everything looks right. All of it can be changed later in Settings.</StepLede>
      {error !== null && (
        <div className="mt-6">
          <AuthAlert>{error}</AuthAlert>
        </div>
      )}
      <ul className="mt-6 overflow-hidden rounded-2xl border border-border">
        {rows.map((r) => (
          <li
            key={r.label}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-[var(--color-elevated)] px-4 py-3.5 first:border-t-0"
          >
            {r.ok ? (
              <CircleCheck className="size-4 shrink-0 text-[var(--color-ok)]" aria-label="Done" />
            ) : (
              <span
                className="size-4 shrink-0 rounded-full border-2 border-input"
                aria-label="Not set up"
              />
            )}
            <span className="w-[120px] shrink-0 text-[14px] font-medium">{r.label}</span>
            <span className="order-last w-full min-w-0 truncate pl-7 font-mono text-[12.5px] text-muted-foreground sm:order-none sm:w-auto sm:flex-1 sm:pl-0">
              {r.value}
            </span>
            <button
              type="button"
              onClick={() => onEdit(r.step)}
              className="ml-auto text-[13px] font-medium text-primary hover:underline sm:ml-0"
              aria-label={`Edit ${r.label}`}
            >
              Edit
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
