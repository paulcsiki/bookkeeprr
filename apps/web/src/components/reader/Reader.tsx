'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCw } from 'lucide-react';
import type { ReaderManifest } from '@bookkeeprr/types';
import { useQueryClient } from '@tanstack/react-query';
import { useManifest } from './hooks/useManifest';
import { usePeers } from './hooks/usePeers';
import { usePace } from './hooks/usePace';
import { ComicsReader } from './ComicsReader';
import { TextReader } from './TextReader';
import { AudioReader } from './AudioReader';
import { FinishedView, type FinishedStat } from './FinishedView';
import { HandoffCard } from './HandoffCard';
import { manifestAtPosition, manifestWithLoc } from './lib/loc';
import { fmtClock } from './lib/format';
import { loadReaderSettings } from './lib/reader-settings-storage';
import type { ReaderThemeKey } from './lib/reader-theme';
import { getDeviceId } from '@/lib/device-id';

export interface ReaderProps {
  /** Address the readable by its audio volume. */
  volumeId?: number;
  /** Address the readable by a single paged library file. */
  fileId?: number;
  /**
   * Optional deep-link target (`?loc=`). When it resolves for the readable's
   * format the reader opens there instead of at the saved progress.
   */
  loc?: string;
}

/** A peer must be at least this far ahead (0..1) to offer a handoff. */
const HANDOFF_THRESHOLD = 0.05;

function syncedAgo(updatedAt: string): string {
  const diffMin = Math.floor((Date.now() - new Date(updatedAt).getTime()) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return `${Math.floor(diffH / 24)}d ago`;
}

/** The four facts on the Finished screen, per content type. */
export function finishedStats(
  manifest: ReaderManifest,
  sessionMinutes: number,
  paceLabel: string,
): FinishedStat[] {
  const length: FinishedStat =
    manifest.reader === 'audio'
      ? { label: 'Length', value: fmtClock((manifest.totalSec ?? 0) / 60) }
      : manifest.pageCount
        ? { label: 'Pages', value: String(manifest.pageCount) }
        : { label: 'Chapters', value: String(manifest.toc?.length || manifest.spine?.length || 1) };
  return [
    { label: 'Finished', value: 'Today' },
    {
      label: manifest.reader === 'audio' ? 'Listened' : 'This session',
      value: fmtClock(sessionMinutes),
    },
    length,
    { label: 'Pace', value: paceLabel || '-' },
  ];
}

/**
 * The page theme the Finished screen wears: the reader's own pick for this
 * player kind when stored, else the per-type seed (comics OLED, text paper,
 * audio dark).
 */
function finishedTheme(manifest: ReaderManifest): ReaderThemeKey {
  const stored = loadReaderSettings(manifest.reader);
  if (stored.themeKey && !stored.auto) return stored.themeKey;
  return manifest.reader === 'comics' ? 'oled' : manifest.reader === 'text' ? 'paper' : 'dark';
}

/** Where a readable opens: paged files by file id, audio by volume id. */
export function readerHref(next: NonNullable<ReaderManifest['upNext']>): string {
  return next.reader === 'audio' || next.fileId === null
    ? `/read/v/${next.volumeId}`
    : `/read/f/${next.fileId}`;
}

/**
 * The reader entry. Fetches the manifest, shows the loading / error screens,
 * then dispatches to the matching player (`comics` / `text` / `audio`). Owns
 * the cross-player states: the Finished screen (reached when a player reports
 * the end of the book), the handoff card for a device that is further ahead,
 * and Start over.
 */
export function Reader({ volumeId, fileId, loc }: ReaderProps): React.JSX.Element {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: rawManifest, isError, error, refetch } = useManifest({ volumeId, fileId });
  const [override, setOverride] = useState<ReaderManifest | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [finished, setFinished] = useState(false);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const openedAt = useRef(Date.now());

  // Honor `?loc=` once; later jumps (handoff, start over) use `override`.
  const base = rawManifest ? manifestWithLoc(rawManifest, loc) : undefined;
  const manifest = override ?? base;

  const goToSeries = () =>
    router.push(manifest?.seriesId ? `/library/${manifest.seriesId}` : '/library');

  // Back returns to wherever the reader was opened from, or the series.
  const onBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else goToSeries();
  };

  const [deviceId, setDeviceId] = useState('');
  useEffect(() => {
    setDeviceId(getDeviceId());
  }, []);

  const { peers } = usePeers(manifest?.readableKey ?? '', deviceId);
  const { paceLabel } = usePace();

  if (isError) {
    return (
      <ReaderError
        detail={error?.message}
        onBack={goToSeries}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }
  if (!manifest) return <ReaderLoading />;

  /** Reopen the current player at `position` (remounts it). */
  const reopenAt = (position: number) => {
    setOverride(manifestAtPosition(manifest, position));
    setEpoch((e) => e + 1);
  };

  if (finished) {
    const next = manifest.upNext;
    return (
      <div className="h-screen w-screen" data-reader-theme={finishedTheme(manifest)}>
        <FinishedView
          manifest={manifest}
          stats={finishedStats(manifest, (Date.now() - openedAt.current) / 60_000, paceLabel)}
          upNext={
            next
              ? {
                  title: `${manifest.title}, ${next.title}`,
                  coverUrl: next.coverUrl ?? manifest.coverUrl,
                }
              : undefined
          }
          onStartNext={next ? () => router.push(readerHref(next)) : undefined}
          onStartOver={() => {
            setFinished(false);
            void queryClient.invalidateQueries({ queryKey: ['reader-manifest'] });
            reopenAt(0);
          }}
          onBackToSeries={goToSeries}
        />
      </div>
    );
  }

  const localPosition = manifest.progress.position;
  const leadingPeer = !handoffDismissed
    ? peers.find((p) => p.position > localPosition + HANDOFF_THRESHOLD)
    : undefined;
  const handoff = leadingPeer ? (
    <HandoffCard
      deviceName={leadingPeer.deviceName ?? 'other device'}
      position={leadingPeer.position}
      lastSyncedAgo={syncedAgo(leadingPeer.updatedAt)}
      onResume={() => {
        setHandoffDismissed(true);
        reopenAt(leadingPeer.position);
      }}
      onDismiss={() => setHandoffDismissed(true)}
    />
  ) : undefined;

  const common = {
    manifest,
    onBack,
    onFinished: () => setFinished(true),
    handoff,
  };

  const player = (() => {
    switch (manifest.reader) {
      case 'comics':
        return <ComicsReader key={epoch} {...common} />;
      case 'text':
        return <TextReader key={epoch} {...common} />;
      case 'audio':
        return <AudioReader key={epoch} {...common} />;
      default:
        return <ReaderError onBack={goToSeries} />;
    }
  })();

  return <div className="relative h-screen w-screen overflow-hidden">{player}</div>;
}

/** Full-screen loading surface shown while the manifest resolves. */
function ReaderLoading(): React.JSX.Element {
  return (
    <div
      data-testid="reader-loading"
      data-reader-theme="dark"
      className="grid h-screen w-screen place-items-center bg-[var(--reader-backdrop)]"
    >
      <div className="flex flex-col items-center gap-3 text-[var(--reader-ink-soft)]">
        <Loader2 className="size-6 animate-spin text-[var(--reader-accent)]" aria-hidden />
        <span className="font-mono text-[11.5px] uppercase tracking-[0.14em]">Opening</span>
      </div>
    </div>
  );
}

/** Full-screen error surface with Back to series and Try again. */
function ReaderError({
  detail,
  onBack,
  onRetry,
}: {
  detail?: string;
  onBack: () => void;
  onRetry?: () => void;
}): React.JSX.Element {
  return (
    <div
      data-testid="reader-error"
      data-reader-theme="dark"
      className="grid h-screen w-screen place-items-center bg-[var(--reader-backdrop)] p-6"
    >
      <div className="max-w-[420px] text-center">
        <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-err text-[var(--reader-page)]">
          <AlertTriangle className="size-6" aria-hidden />
        </span>
        <h1 className="font-display text-[22px] font-semibold text-[var(--reader-ink)]">
          Couldn&rsquo;t open this title
        </h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--reader-ink-soft)]">
          The file may be missing, damaged, or in a format the reader doesn&rsquo;t support.
        </p>
        {detail ? (
          <code className="mt-3 block break-all rounded-lg border border-[var(--reader-line)] bg-[var(--reader-chrome)] p-2.5 font-mono text-[12px] text-[var(--reader-ink-soft)]">
            {detail}
          </code>
        ) : null}
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-10 rounded-xl bg-[var(--reader-accent)] px-4 text-[14px] font-semibold text-primary-foreground"
          >
            Back to series
          </button>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="flex h-10 items-center gap-2 rounded-xl border border-[var(--reader-line-2)] px-4 text-[14px] font-medium text-[var(--reader-ink)]"
            >
              <RotateCw className="size-4" aria-hidden /> Try again
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
