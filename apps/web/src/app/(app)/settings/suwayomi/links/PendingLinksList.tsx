'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Link2,
  Link2Off,
  Loader2,
  RotateCw,
  Search,
  Sparkles,
  Unlink,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ContentType } from '@bookkeeprr/types';
import { ContentTypePill } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import { Cover } from '@/components/Cover';
import { RelativeTime } from '@/components/RelativeTime';
import { PageHead, Seg, StatusPill } from '@/components/settings/ui';
import { LinkSearchDialog } from '@/components/suwayomi/LinkSearchDialog';
import { SuwayomiThumb } from '@/components/suwayomi/SuwayomiThumb';
import { useConfirmLink } from '@/components/suwayomi/useConfirmLink';
import { useSuwayomiSeriesRefresh } from '@/components/suwayomi/useSuwayomiSeriesRefresh';
import {
  SUWAYOMI_KEYS,
  confirmLink,
  listLinks,
  listUnlinked,
  proposeLink,
  rejectLink,
  unlinkSeries,
  waitForJob,
  type SuwayomiLinkListItem,
  type SuwayomiUnlinkedSeries,
} from '@/components/suwayomi/api';

/** Proposals at or above this score count as confident (bulk confirm, green pill). */
export const CONFIDENT_SCORE = 0.9;

type Tab = 'review' | 'linked' | 'none';

/** Settings home of the Suwayomi connection (the links page links back to it). */
const SUWAYOMI_SETTINGS = '/settings/download-clients#suwayomi';

const DESC =
  'Each series is matched to a manga on one of your Suwayomi sources before chapters download. Check suggestions and fix broken links here.';

function BackLink(): React.JSX.Element {
  return (
    <Link
      href="/settings/download-clients"
      className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" aria-hidden /> Download clients
    </Link>
  );
}

/** The Suwayomi links review page body (route `/settings/suwayomi/links`). */
export function PendingLinksList({ configured }: { configured: boolean }): React.JSX.Element {
  if (!configured) {
    return (
      <>
        <BackLink />
        <PageHead title="Suwayomi links" desc={DESC} />
        <div className="grid min-h-[240px] place-items-center rounded-2xl border border-dashed border-border p-8 text-center">
          <div>
            <div className="font-display text-[18px] font-semibold">Set up Suwayomi first</div>
            <p className="mt-1.5 text-[13.5px] text-muted-foreground">
              Connect a Suwayomi server before reviewing links.
            </p>
            <Link
              href={SUWAYOMI_SETTINGS}
              className="mt-3 inline-block text-[13.5px] font-medium text-primary hover:underline"
            >
              Open Suwayomi settings
            </Link>
          </div>
        </div>
      </>
    );
  }
  return <ConfiguredList />;
}

function ConfiguredList(): React.JSX.Element {
  const proposed = useQuery({
    queryKey: SUWAYOMI_KEYS.links('proposed'),
    queryFn: () => listLinks('proposed'),
  });
  const broken = useQuery({
    queryKey: SUWAYOMI_KEYS.links('broken'),
    queryFn: () => listLinks('broken'),
  });
  const confirmed = useQuery({
    queryKey: SUWAYOMI_KEYS.links('confirmed'),
    queryFn: () => listLinks('confirmed'),
  });
  const unlinked = useQuery({ queryKey: SUWAYOMI_KEYS.unlinked, queryFn: listUnlinked });

  const [tab, setTab] = useState<Tab>('review');
  const [busySeries, setBusySeries] = useState<number | null>(null);
  const [bulk, setBulk] = useState(false);
  // Series whose "Try again" job is still running in the background.
  const [waiting, setWaiting] = useState<Set<number>>(new Set());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [search, setSearch] = useState<{
    seriesId: number;
    title: string;
    sourceId?: string;
  } | null>(null);

  // Every row action goes through the shared refresh (link lists, the series
  // card's queries, releases and the Next router cache).
  const refreshSeries = useSuwayomiSeriesRefresh();
  const { confirm, dialog, pending: confirming } = useConfirmLink();

  // Rows stay inert while any list refetch is in flight, so a stale row never has live buttons.
  const refetching =
    proposed.isFetching || broken.isFetching || confirmed.isFetching || unlinked.isFetching;
  const locked = confirming || bulk || busySeries !== null || refetching;

  async function act(
    seriesId: number,
    fn: () => Promise<unknown>,
    success?: string,
  ): Promise<void> {
    setBusySeries(seriesId);
    try {
      await fn();
      if (success) toast.success(success);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      // Refresh on success and failure alike: the server state is the truth.
      refreshSeries(seriesId);
      setBusySeries(null);
    }
  }

  async function tryAgain(seriesId: number): Promise<void> {
    setBusySeries(seriesId);
    let jobId: number;
    try {
      ({ jobId } = await proposeLink(seriesId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
      refreshSeries(seriesId);
      setBusySeries(null);
      return;
    }
    setWaiting((w) => new Set(w).add(seriesId));
    setBusySeries(null);
    const result = await waitForJob(jobId);
    if (result.outcome === 'failed') {
      toast.error(result.error ? `Match search failed: ${result.error}` : 'Match search failed');
    } else if (result.outcome === 'timeout') {
      toast.error('Still looking for a match. Check back shortly.');
    }
    // The job has written its result (or given up): the server state is the truth.
    refreshSeries(seriesId);
    if (!mounted.current) return;
    setWaiting((w) => {
      const next = new Set(w);
      next.delete(seriesId);
      return next;
    });
  }

  if (proposed.isPending || broken.isPending) {
    return (
      <>
        <BackLink />
        <PageHead title="Suwayomi links" desc={DESC} />
        <p className="text-[13px] text-muted-foreground">Loading links...</p>
      </>
    );
  }
  if (proposed.isError || broken.isError) {
    return (
      <>
        <BackLink />
        <PageHead title="Suwayomi links" desc={DESC} />
        <p className="text-[13px] text-err">Could not load links.</p>
      </>
    );
  }

  const review = [...proposed.data, ...broken.data];
  const linked = confirmed.data ?? [];
  const none = unlinked.data ?? [];
  const confident = proposed.data.filter(
    (l) => (l.score ?? 0) >= CONFIDENT_SCORE && !l.needsGranularityChoice,
  );

  async function confirmConfident(): Promise<void> {
    setBulk(true);
    let ok = 0;
    let failed = 0;
    for (const l of confident) {
      try {
        const res = await confirmLink(l.seriesId, { mangaId: l.mangaId });
        refreshSeries(l.seriesId, { pollJobId: res.pollJobId });
        ok += 1;
      } catch {
        refreshSeries(l.seriesId);
        failed += 1;
      }
    }
    if (ok > 0) toast.success(`Linked ${ok} series`);
    if (failed > 0) toast.error(`${failed} could not be confirmed; they stay in the list`);
    if (mounted.current) setBulk(false);
  }

  const count = (q: { data?: unknown[]; isError: boolean }): string =>
    q.isError ? '' : q.data ? ` ${q.data.length}` : '';

  return (
    <>
      <BackLink />
      <PageHead
        title="Suwayomi links"
        desc={DESC}
        actions={
          tab === 'review' && confident.length > 0 ? (
            <Button disabled={locked} onClick={() => void confirmConfident()}>
              {bulk ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />}
              Confirm {confident.length} confident
            </Button>
          ) : undefined
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Seg
          label="Show"
          value={tab}
          onChange={setTab}
          options={[
            { v: 'review', l: `Needs review ${review.length}` },
            { v: 'linked', l: `Linked${count(confirmed)}` },
            { v: 'none', l: `Not linked${count(unlinked)}` },
          ]}
        />
        {tab === 'review' && review.length > 0 && (
          <span className="text-[13px] text-muted-foreground">
            Nothing downloads from Suwayomi for these until you decide.
          </span>
        )}
      </div>

      {tab === 'review' &&
        (review.length === 0 ? (
          <Empty
            title="All links look good"
            body="New suggestions show up here after series are added."
            legacy="No links waiting for review."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {review.map((l) => (
              <LinkRow key={l.id} link={l}>
                {l.status === 'proposed' ? (
                  <>
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={locked}
                      onClick={() => void confirm(l.seriesId, l.mangaId)}
                    >
                      {busySeries === l.seriesId ? (
                        <Loader2 className="animate-spin" aria-hidden />
                      ) : (
                        <Check aria-hidden />
                      )}
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={locked}
                      onClick={() =>
                        setSearch({
                          seriesId: l.seriesId,
                          title: l.series.title,
                          sourceId: l.sourceId,
                        })
                      }
                    >
                      Change
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8"
                      disabled={locked}
                      onClick={() =>
                        void act(
                          l.seriesId,
                          () => rejectLink(l.seriesId),
                          `Suggestion rejected for ${l.series.title}`,
                        )
                      }
                    >
                      Reject
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={locked || waiting.has(l.seriesId)}
                      onClick={() =>
                        setSearch({
                          seriesId: l.seriesId,
                          title: l.series.title,
                          sourceId: l.sourceId,
                        })
                      }
                    >
                      <Link2 aria-hidden />
                      Re-link
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={locked || waiting.has(l.seriesId)}
                      onClick={() => void tryAgain(l.seriesId)}
                    >
                      <RotateCw aria-hidden />
                      Try again
                    </Button>
                    {waiting.has(l.seriesId) && (
                      <span className="text-[12px] text-muted-foreground" role="status">
                        Looking for a match
                      </span>
                    )}
                  </>
                )}
              </LinkRow>
            ))}
          </ul>
        ))}

      {tab === 'linked' &&
        (confirmed.isError ? (
          <p className="text-[13px] text-err">Could not load linked series.</p>
        ) : confirmed.isPending ? (
          <p className="text-[13px] text-muted-foreground">Loading links...</p>
        ) : linked.length === 0 ? (
          <Empty title="Nothing linked yet" body="Confirmed links show up here." />
        ) : (
          <ul className="flex flex-col gap-3">
            {linked.map((l) => (
              <LinkRow key={l.id} link={l}>
                {l.lastCheckedAt && (
                  <span className="font-mono text-[12px] text-muted-foreground">
                    synced <RelativeTime date={l.lastCheckedAt} />
                  </span>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8"
                  disabled={locked}
                  onClick={() =>
                    void act(
                      l.seriesId,
                      () => unlinkSeries(l.seriesId),
                      `Unlinked ${l.series.title}. Downloaded chapters are kept.`,
                    )
                  }
                >
                  <Unlink aria-hidden />
                  Unlink
                </Button>
              </LinkRow>
            ))}
          </ul>
        ))}

      {tab === 'none' &&
        (unlinked.isError ? (
          <p className="text-[13px] text-err">Could not load series without a link.</p>
        ) : unlinked.isPending ? (
          <p className="text-[13px] text-muted-foreground">Loading series...</p>
        ) : none.length === 0 ? (
          <Empty title="Every manga and comic is linked" />
        ) : (
          <ul className="flex flex-col gap-3">
            {none.map((s) => (
              <UnlinkedRow key={s.id} series={s}>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  disabled={locked}
                  onClick={() => setSearch({ seriesId: s.id, title: s.title })}
                >
                  <Search aria-hidden />
                  Find a match
                </Button>
              </UnlinkedRow>
            ))}
          </ul>
        ))}

      {dialog}
      {search && (
        <LinkSearchDialog
          open
          seriesId={search.seriesId}
          seriesTitle={search.title}
          defaultSourceId={search.sourceId}
          onPicked={() => setSearch(null)}
          onClose={() => setSearch(null)}
        />
      )}
    </>
  );
}

function Empty({
  title,
  body,
  legacy,
}: {
  title: string;
  body?: string;
  /** Screen-reader sentence kept for the plain empty state. */
  legacy?: string;
}): React.JSX.Element {
  return (
    <div className="grid min-h-[280px] place-items-center rounded-2xl border border-dashed border-border p-8 text-center">
      <div>
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-ok text-background">
          <Check className="size-6" strokeWidth={3} aria-hidden />
        </span>
        <div className="font-display text-[18px] font-semibold">{title}</div>
        {body && <p className="mt-1 text-[13.5px] text-muted-foreground">{body}</p>}
        {legacy && <p className="sr-only">{legacy}</p>}
      </div>
    </div>
  );
}

/** One side of a row: a sized cover, an eyebrow, a title and a mono fact line. */
function Side({
  cover,
  eyebrow,
  title,
  href,
  sub,
}: {
  cover: React.ReactNode;
  eyebrow: React.ReactNode;
  title: string;
  href?: string;
  sub: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-[220px] flex-1 basis-[240px] items-center gap-3">
      <div className="relative aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-md">{cover}</div>
      <div className="min-w-0">
        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {eyebrow}
        </div>
        {href ? (
          <Link
            href={href}
            title={title}
            className="block truncate text-[14.5px] font-semibold text-foreground hover:underline"
          >
            {title}
          </Link>
        ) : (
          <div className="truncate text-[14.5px] font-semibold text-foreground" title={title}>
            {title}
          </div>
        )}
        <div className="truncate font-mono text-[12px] text-muted-foreground">{sub}</div>
      </div>
    </div>
  );
}

function SeriesSide({
  s,
}: {
  s: { id: number; title: string; contentType: ContentType; coverUrl: string | null };
}): React.JSX.Element {
  return (
    <Side
      cover={<Cover src={s.coverUrl} contentType={s.contentType} title={s.title} />}
      eyebrow="Your series"
      title={s.title}
      href={`/library/${s.id}`}
      sub={<ContentTypePill type={s.contentType} />}
    />
  );
}

function LinkRow({
  link,
  children,
}: {
  link: SuwayomiLinkListItem;
  children: React.ReactNode;
}): React.JSX.Element {
  const s = link.series;
  const isBroken = link.status === 'broken';
  const pct = link.score === null ? null : Math.round(link.score * 100);
  const reason = link.matchReason ?? (isBroken ? link.brokenReason : null);
  const facts = isBroken
    ? 'Unavailable'
    : link.chapterCount !== null
      ? `${link.chapterCount} chapters`
      : 'Chapter count unknown';
  return (
    <li className="rounded-2xl border border-border bg-card" data-testid={`link-row-${s.id}`}>
      <div className="flex flex-wrap items-center gap-4 p-4">
        <SeriesSide s={s} />
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-full border ${
            isBroken ? 'border-err text-err' : 'border-border text-muted-foreground'
          }`}
        >
          {isBroken ? (
            <Link2Off className="size-4" aria-hidden />
          ) : (
            <ArrowRight className="size-4" aria-hidden />
          )}
        </span>
        <div className={`flex min-w-[220px] flex-1 basis-[240px] ${isBroken ? 'opacity-60' : ''}`}>
          <Side
            cover={
              <SuwayomiThumb
                url={link.thumbnailUrl}
                title={link.mangaTitle}
                contentType={s.contentType}
              />
            }
            eyebrow={link.sourceName}
            title={link.mangaTitle}
            sub={facts}
          />
        </div>
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">{children}</div>
      </div>
      {(link.status === 'proposed' || isBroken) && (
        <div className="flex flex-wrap items-center gap-2 rounded-b-2xl border-t border-border bg-elevated px-4 py-2.5 text-[12.5px]">
          {isBroken ? (
            <StatusPill tone="err" icon={Link2Off}>
              Broken
            </StatusPill>
          ) : pct !== null ? (
            <StatusPill tone={pct >= CONFIDENT_SCORE * 100 ? 'ok' : 'warn'} icon={Sparkles}>
              {pct}% match
            </StatusPill>
          ) : null}
          {reason && <span className="text-muted-foreground">{reason}</span>}
          {isBroken && (
            <span className="text-muted-foreground">New chapters stopped arriving.</span>
          )}
        </div>
      )}
    </li>
  );
}

function UnlinkedRow({
  series: s,
  children,
}: {
  series: SuwayomiUnlinkedSeries;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <li className="rounded-2xl border border-border bg-card" data-testid={`link-row-${s.id}`}>
      <div className="flex flex-wrap items-center gap-4 p-4">
        <SeriesSide s={s} />
        <div className="min-w-[200px] flex-1 text-[13.5px] text-muted-foreground">
          {s.rejected
            ? 'Suggestion rejected. Chapters only come from indexers until you pick a match.'
            : 'No Suwayomi source picked. Chapters only come from indexers.'}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
      </div>
    </li>
  );
}
