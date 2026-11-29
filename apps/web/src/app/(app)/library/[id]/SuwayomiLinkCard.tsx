'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Check, Link2, Link2Off, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { EYEBROW, RailCard, SolidBadge } from '@/components/series/atoms';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import {
  SUWAYOMI_KEYS,
  getSeriesLink,
  rejectLink,
  setManualLink,
  unlinkSeries,
  type SuwayomiLink,
} from '@/components/suwayomi/api';
import { useSuwayomiSeriesRefresh } from '@/components/suwayomi/useSuwayomiSeriesRefresh';
import { useConfirmLink } from '@/components/suwayomi/useConfirmLink';
import { LinkSearchDialog } from '@/components/suwayomi/LinkSearchDialog';
import {
  GranularityChoiceDialog,
  type GranularityChoice,
} from '@/components/suwayomi/GranularityChoiceDialog';
import { SuwayomiThumb } from '@/components/suwayomi/SuwayomiThumb';

type Props = {
  series: {
    id: number;
    title: string;
    granularity: 'volume' | 'chapter';
    ownedThroughChapter: number | null;
  };
  /** Count of volume files on disk, shown in the switch-to-chapters prompt. */
  ownedVolumeFiles: number;
};

/** Parse the owned-through input: '' -> null (clear), a number >= 0 -> number, else undefined (invalid). */
function parseOwnedThrough(raw: string): number | null | undefined {
  const t = raw.trim();
  if (t === '') return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  return Number(t);
}

export function SuwayomiLinkCard({ series, ownedVolumeFiles }: Props): React.JSX.Element {
  const query = useQuery({
    queryKey: SUWAYOMI_KEYS.seriesLink(series.id),
    queryFn: () => getSeriesLink(series.id),
  });
  const link: SuwayomiLink | null =
    query.data?.link && query.data.link.status !== 'rejected' ? query.data.link : null;
  const needsChoice = query.data?.needsGranularityChoice ?? false;

  const [searchOpen, setSearchOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [through, setThrough] = useState('');

  const refreshSeries = useSuwayomiSeriesRefresh();

  const { confirm, dialog: confirmDialog, pending } = useConfirmLink();

  async function run(action: () => Promise<unknown>, failure: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await action();
      refreshSeries(series.id, {
        pollJobId: (res as { pollJobId?: number | null } | undefined)?.pollJobId,
      });
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failure);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function doUnlink(): Promise<void> {
    setUnlinkOpen(false);
    await run(() => unlinkSeries(series.id), 'Could not unlink the series');
  }

  async function doSwitch(choice: GranularityChoice): Promise<void> {
    setSwitchOpen(false);
    if (!link || !choice.switchToChapters) return;
    await run(
      () =>
        setManualLink(series.id, {
          sourceId: link.sourceId,
          sourceName: link.sourceName,
          mangaId: link.mangaId,
          mangaTitle: link.mangaTitle,
          mangaUrl: link.mangaUrl,
          thumbnailUrl: link.thumbnailUrl,
          chapterCount: link.chapterCount,
          switchToChapters: true,
          ...(choice.ownedThroughChapter !== undefined
            ? { ownedThroughChapter: choice.ownedThroughChapter }
            : {}),
        }),
      'Could not switch the series to chapters',
    );
  }

  async function saveOwnedThrough(): Promise<void> {
    const value = parseOwnedThrough(through);
    if (value === undefined) {
      toast.error('Enter a chapter number, or leave blank to clear');
      return;
    }
    const ok = await run(async () => {
      const r = await apiFetch(`/api/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ownedThroughChapter: value }),
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Could not save'));
    }, 'Could not save');
    if (ok) setEditing(false);
  }

  const disabled = busy || pending;
  // Always offered for chapter series, so a blank or cleared cutoff can be set again.
  const showOwnedThrough = series.granularity === 'chapter';

  const btn =
    'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium disabled:opacity-50';
  const outline = `${btn} border border-border bg-elevated text-foreground hover:bg-hover`;
  const primary = `${btn} bg-primary font-semibold text-primary-foreground hover:brightness-110`;
  const ghost = `${btn} text-muted-foreground hover:bg-hover hover:text-foreground`;

  const thumb = (url: string | null, title: string, w: number): React.JSX.Element => (
    // Sized wrapper: the shared Cover fills its parent (`.cv` is 100% x 100%).
    <div className="relative aspect-[2/3] shrink-0 overflow-hidden rounded" style={{ width: w }}>
      <SuwayomiThumb url={url} title={title} className="absolute inset-0" />
    </div>
  );
  const sourceLine = (l: SuwayomiLink): string =>
    [l.sourceName, l.chapterCount != null ? `${l.chapterCount} ch` : null]
      .filter(Boolean)
      .join(' · ');

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div className="flex items-center gap-2.5 text-[13.5px] text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the link...
      </div>
    );
  } else if (query.isError) {
    body = (
      <div>
        <div className="flex items-center gap-2 text-[13.5px] text-[var(--color-err)]">
          <AlertTriangle className="size-4" aria-hidden /> Could not load the Suwayomi link
        </div>
        <button type="button" className={`${outline} mt-3`} onClick={() => void query.refetch()}>
          <RefreshCw className="size-3.5" aria-hidden /> Retry
        </button>
      </div>
    );
  } else if (!link) {
    body = (
      <div>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">
          Not linked. Link this series to a Suwayomi source and new chapters download on their own.
        </p>
        <button
          type="button"
          className={`${primary} mt-3`}
          disabled={disabled}
          onClick={() => setSearchOpen(true)}
        >
          <Link2 className="size-3.5" aria-hidden /> Link a source
        </button>
      </div>
    );
  } else if (link.status === 'proposed') {
    body = (
      <div>
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-primary bg-elevated p-2.5">
          {thumb(link.thumbnailUrl, link.mangaTitle, 34)}
          <div className="min-w-0">
            <SolidBadge tone="primary">Suggested</SolidBadge>
            <div className="mt-1 truncate text-[13.5px] font-medium text-foreground">
              {link.mangaTitle}
            </div>
            <div className="truncate font-mono text-[11.5px] text-muted-foreground">
              {sourceLine(link)}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={primary}
            disabled={disabled}
            onClick={() => void confirm(series.id, link.mangaId)}
          >
            <Check className="size-3.5" aria-hidden /> Confirm
          </button>
          <button
            type="button"
            className={outline}
            disabled={disabled}
            onClick={() => setSearchOpen(true)}
          >
            Change
          </button>
          <button
            type="button"
            className={ghost}
            disabled={disabled}
            onClick={() => void run(() => rejectLink(series.id), 'Could not reject the suggestion')}
          >
            Reject
          </button>
        </div>
      </div>
    );
  } else if (link.status === 'broken') {
    body = (
      <div>
        <div className="flex items-start gap-2 text-[13.5px] text-[var(--color-err)]">
          <Link2Off className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Link broken: {link.brokenReason ?? 'the manga is no longer available'}</span>
        </div>
        <button
          type="button"
          className={`${primary} mt-3`}
          disabled={disabled}
          onClick={() => setSearchOpen(true)}
        >
          <Link2 className="size-3.5" aria-hidden /> Re-link
        </button>
      </div>
    );
  } else {
    body = (
      <div>
        <div className="flex items-center gap-3">
          {thumb(link.thumbnailUrl, link.mangaTitle, 36)}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <SolidBadge tone="ok" icon={Link2}>
                Linked
              </SolidBadge>
            </div>
            <div
              className="mt-1 truncate text-[14px] font-medium text-foreground"
              title={link.mangaTitle}
            >
              {link.mangaTitle}
            </div>
            <div className="truncate font-mono text-[11.5px] text-muted-foreground">
              {sourceLine(link)}
            </div>
          </div>
        </div>
        {needsChoice && (
          <div className="mt-3 rounded-xl border border-border bg-elevated p-3">
            <div className="flex items-start gap-2 text-[13px] text-foreground">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]"
                aria-hidden
              />
              <span>
                This source has no volume numbers, so Suwayomi can&apos;t fill this series while it
                is tracked by volume.
              </span>
            </div>
            <button
              type="button"
              className={`${primary} mt-2.5`}
              disabled={disabled}
              onClick={() => setSwitchOpen(true)}
            >
              Switch to chapters
            </button>
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className={outline}
            disabled={disabled}
            onClick={() => setSearchOpen(true)}
          >
            Change
          </button>
          <button
            type="button"
            className={ghost}
            disabled={disabled}
            onClick={() => setUnlinkOpen(true)}
          >
            <Unlink className="size-3.5" aria-hidden /> Unlink
          </button>
        </div>
      </div>
    );
  }

  return (
    <RailCard
      title="Suwayomi"
      icon={Link2}
      testId="suwayomi-link-card"
      action={<span className={EYEBROW}>Admin</span>}
    >
      {body}

      {showOwnedThrough && !query.isLoading && !query.isError && (
        <div className="mt-4 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
          {editing ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Owned through chapter"
                className="h-8 w-28 rounded-lg border border-input bg-sunken px-2.5 font-mono text-[13px] text-foreground outline-none focus:border-primary"
                inputMode="decimal"
                placeholder="Blank clears"
                value={through}
                onChange={(e) => setThrough(e.target.value)}
              />
              <button
                type="button"
                className={primary}
                disabled={busy}
                onClick={() => void saveOwnedThrough()}
              >
                Save
              </button>
              <button type="button" className={ghost} onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono">
                {series.ownedThroughChapter != null
                  ? `Chapters 1-${series.ownedThroughChapter} covered by volume files`
                  : 'No chapters marked as covered by volume files'}
              </span>
              <button
                type="button"
                className={`${ghost} h-7 px-2`}
                onClick={() => {
                  setThrough(String(series.ownedThroughChapter ?? ''));
                  setEditing(true);
                }}
              >
                {series.ownedThroughChapter != null ? 'Edit' : 'Set'}
              </button>
            </div>
          )}
        </div>
      )}

      <LinkSearchDialog
        open={searchOpen}
        seriesId={series.id}
        seriesTitle={series.title}
        defaultSourceId={link?.sourceId}
        onPicked={() => setSearchOpen(false)}
        onClose={() => setSearchOpen(false)}
      />
      <GranularityChoiceDialog
        open={switchOpen}
        ownedVolumeFiles={ownedVolumeFiles}
        onChoose={(c) => void doSwitch(c)}
        onCancel={() => setSwitchOpen(false)}
      />
      {confirmDialog}
      <AlertDialog open={unlinkOpen} onOpenChange={setUnlinkOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Unlink from Suwayomi?</AlertDialogTitle>
            <AlertDialogDescription>
              Suwayomi will stop filling this series. Files already downloaded are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doUnlink()}>Unlink series</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RailCard>
  );
}
