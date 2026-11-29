'use client';

import { Link2 } from 'lucide-react';
import type { SuwayomiSettings } from '@/components/suwayomi/api';
import { StatusPill, StepEyebrow, StepLede, StepTitle, Toggle } from '../primitives';
import { QbtStep, type QbtInitial } from './QbtStep';
import { SuwayomiCard } from './SuwayomiCard';

type Props = {
  qbtInitial: QbtInitial;
  onQbtSavedChange: (saved: boolean) => void;
  onQbtSaved: (settings: QbtInitial) => void;
  suwayomiOn: boolean;
  onSuwayomiOn: (on: boolean) => void;
  suwayomiInitial: SuwayomiSettings;
  suwayomiSaved: boolean;
  onSuwayomiSavedChange: (saved: boolean) => void;
  onSuwayomiSaved: (settings: SuwayomiSettings) => void;
};

export function DownloadsStep({
  qbtInitial,
  onQbtSavedChange,
  onQbtSaved,
  suwayomiOn,
  onSuwayomiOn,
  suwayomiInitial,
  suwayomiSaved,
  onSuwayomiSavedChange,
  onSuwayomiSaved,
}: Props): React.JSX.Element {
  return (
    <div className="max-w-[680px]">
      <StepEyebrow n={4} />
      <StepTitle>Connect a download client</StepTitle>
      <StepLede>You need at least one. Add the other any time in Settings.</StepLede>
      <div className="mt-6 flex flex-col gap-4">
        <QbtStep initial={qbtInitial} onSavedChange={onQbtSavedChange} onSaved={onQbtSaved} />
        <section
          className={
            'rounded-2xl border bg-[var(--color-elevated)] p-5 ' +
            (suwayomiSaved ? 'border-[var(--color-ok)]' : 'border-border')
          }
          aria-labelledby="suwayomi-card-title"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-primary">
              <Link2 className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[15.5px] font-semibold" id="suwayomi-card-title">
                Suwayomi <span className="font-normal text-muted-foreground">- optional</span>
              </h2>
              <p className="text-[13px] text-muted-foreground">
                Downloads manga and comic chapters from online sources as they come out. Install and
                update sources in Suwayomi itself.
              </p>
            </div>
            {suwayomiSaved && (
              <span className="hidden sm:block">
                <StatusPill tone="ok">Saved</StatusPill>
              </span>
            )}
            <Toggle label="Use Suwayomi" on={suwayomiOn} onChange={onSuwayomiOn} />
          </div>
          {suwayomiOn && (
            <SuwayomiCard
              initial={suwayomiInitial}
              initialSaved={suwayomiSaved}
              onSavedChange={onSuwayomiSavedChange}
              onSaved={onSuwayomiSaved}
            />
          )}
        </section>
      </div>
    </div>
  );
}
