'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Pause, Play, RefreshCw, Search, WrapText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { VirtualList } from '@/components/ui/virtual-list';
import { PageHead } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';

type FileInfo = { name: string; sizeBytes: number; mtime: number };
type Tail = { lines: string[]; totalBytes: number; hasMore: boolean; nextBefore: number };

type Props = { initialFiles: FileInfo[]; retentionDays?: number };

function fmtSize(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KiB`;
  return `${(b / 1024 / 1024).toFixed(1)} MiB`;
}

/** Compact mtime: "Jun 4, 1:56 PM" - drops the year + seconds so it fits one line. */
function fmtDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const FILE_ROW_PX = 52;

// Keys that carry no per-line signal once we've pulled out the columns below.
const LOG_NOISE_KEYS = new Set([
  'level',
  'time',
  'app',
  'component',
  'msg',
  'message',
  'pid',
  'hostname',
  'name',
  'v',
]);

type ParsedLog = {
  time: string;
  level: number;
  component: string | null;
  msg: string;
  extra: string;
};

/** Level filter buckets (pino numeric levels folded into four). */
type Bucket = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';
const BUCKETS: Bucket[] = ['ERROR', 'WARN', 'INFO', 'DEBUG'];
const BUCKET_ON: Record<Bucket, string> = {
  ERROR: 'border-err bg-err text-background',
  WARN: 'border-warn bg-warn text-warn-foreground',
  INFO: 'border-info bg-info text-background',
  DEBUG: 'border-elevated-2 bg-elevated-2 text-foreground',
};

function bucketOf(level: number): Bucket {
  if (level >= 50) return 'ERROR';
  if (level >= 40) return 'WARN';
  if (level >= 30) return 'INFO';
  return 'DEBUG';
}

/** pino numeric level -> short label + token color class. */
function levelMeta(level: number): { label: string; cls: string } {
  if (level >= 60) return { label: 'FATL', cls: 'text-err' };
  if (level >= 50) return { label: 'ERR', cls: 'text-err' };
  if (level >= 40) return { label: 'WARN', cls: 'text-warn' };
  if (level >= 30) return { label: 'INFO', cls: 'text-info' };
  if (level >= 20) return { label: 'DBG', cls: 'text-muted-foreground' };
  return { label: 'TRCE', cls: 'text-muted-foreground' };
}

/** Parse a pino JSON log line into display columns; null for non-JSON lines. */
function parseLog(line: string): ParsedLog | null {
  try {
    const o = JSON.parse(line) as Record<string, unknown>;
    if (o === null || typeof o !== 'object') return null;
    const t = o.time;
    let time = '';
    if (t != null) {
      const d = new Date(t as string | number);
      if (!Number.isNaN(d.getTime())) time = d.toLocaleTimeString();
    }
    const extra = Object.entries(o)
      .filter(([k, v]) => !LOG_NOISE_KEYS.has(k) && v != null)
      .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join(' ');
    return {
      time,
      level: typeof o.level === 'number' ? o.level : 30,
      component: typeof o.component === 'string' ? o.component : null,
      msg: typeof o.msg === 'string' ? o.msg : typeof o.message === 'string' ? o.message : '',
      extra,
    };
  } catch {
    return null;
  }
}

type Line = { raw: string; parsed: ParsedLog | null; bucket: Bucket };

const LOG_ROW_PX = 24;

/** One log line, parsed into columns. Single-line unless `wrap`. */
function LogRow({ line, wrap }: { line: Line; wrap: boolean }): React.JSX.Element {
  const { parsed, raw } = line;
  const text = wrap ? 'whitespace-pre-wrap break-all' : 'truncate';
  if (parsed === null) {
    return (
      <div
        className={cn('flex px-4 text-muted-foreground hover:bg-hover', !wrap && 'items-center')}
        style={wrap ? { minHeight: LOG_ROW_PX } : { height: LOG_ROW_PX }}
        title={raw}
      >
        <span className={cn('min-w-0', text)}>{raw}</span>
      </div>
    );
  }
  const lvl = levelMeta(parsed.level);
  return (
    <div
      className={cn('flex gap-3 px-4 hover:bg-hover', wrap ? 'items-start py-px' : 'items-center')}
      style={wrap ? { minHeight: LOG_ROW_PX } : { height: LOG_ROW_PX }}
      title={raw}
    >
      <span className="shrink-0 tabular-nums text-muted-foreground">{parsed.time}</span>
      <span className={cn('w-10 shrink-0 font-semibold', lvl.cls)}>{lvl.label}</span>
      {parsed.component ? (
        <span className="max-w-[160px] shrink-0 truncate text-primary">{parsed.component}</span>
      ) : null}
      <span className={cn('min-w-0 flex-1 text-foreground', text)}>
        {parsed.msg}
        {parsed.extra ? <span className="ml-2 text-muted-foreground">{parsed.extra}</span> : null}
      </span>
    </div>
  );
}

/** How often a selected log is re-polled while live tailing. */
const TAIL_POLL_MS = 3000;

/**
 * Log viewer: file list, level/text filters, wrap and live tail. Fills the
 * viewport below the top bar; only the log lines scroll.
 */
export function LogFilesViewer({ initialFiles, retentionDays }: Props): React.JSX.Element {
  const [files, setFiles] = useState<FileInfo[]>(initialFiles);
  const [selected, setSelected] = useState<string | null>(null);
  const [tail, setTail] = useState<Tail | null>(null);
  const [loading, setLoading] = useState(false);
  // Live "tail -f": auto-on when a file is opened, paused when the user browses
  // history (Load earlier) or toggles it off.
  const [tailing, setTailing] = useState(false);
  const [levels, setLevels] = useState<Set<Bucket>>(() => new Set(BUCKETS));
  const [q, setQ] = useState('');
  const [wrap, setWrap] = useState(false);
  // Guards the one-time auto-open so a later user selection is never overridden.
  const autoSelectedRef = useRef(false);

  async function refresh(): Promise<void> {
    const r = await apiFetch('/api/audit/logs/files');
    const body = (await r.json()) as { files: FileInfo[] };
    setFiles(body.files);
  }

  async function load(name: string, before?: number): Promise<void> {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', '500');
      if (before !== undefined) params.set('before', String(before));
      const r = await apiFetch(`/api/audit/logs/files/${encodeURIComponent(name)}?${params}`);
      const body = (await r.json()) as Tail;
      setSelected(name);
      setTail((prev) =>
        prev !== null && before !== undefined
          ? { ...body, lines: [...body.lines, ...prev.lines] }
          : body,
      );
      // Opening a file (not paging earlier) starts live tailing; paging pauses it
      // so the loaded history isn't wiped by the next poll.
      setTailing(before === undefined);
    } finally {
      setLoading(false);
    }
  }

  // On first load, auto-open the most recent log (files are sorted newest-first,
  // so index 0 is newest). Runs once and only while nothing is selected yet, so
  // it never clobbers a selection the user makes later.
  useEffect(() => {
    if (autoSelectedRef.current || selected !== null) return;
    const newest = files[0];
    if (newest === undefined) return;
    autoSelectedRef.current = true;
    // Best-effort auto-open: a failed fetch must not surface as an unhandled
    // rejection (the user can still pick a file manually).
    void load(newest.name).catch(() => {});
  }, [files, selected]);

  // Live tail: while tailing, re-fetch the latest window every few seconds and
  // swap it in only when the file actually grew (totalBytes changed), so an
  // unchanged poll causes no re-render.
  useEffect(() => {
    if (selected === null || !tailing) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      // Don't burn bandwidth/server reads while the tab is backgrounded.
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const r = await apiFetch(`/api/audit/logs/files/${encodeURIComponent(selected)}?limit=500`);
        if (!r.ok || cancelled) return;
        const body = (await r.json()) as Tail;
        if (cancelled) return;
        setTail((prev) => (prev && prev.totalBytes === body.totalBytes ? prev : body));
      } catch {
        // Transient read error: keep tailing; the next tick may succeed.
      }
    };
    const id = setInterval(() => void poll(), TAIL_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selected, tailing]);

  const lines = useMemo<Line[]>(
    () =>
      (tail?.lines ?? []).map((raw) => {
        const parsed = parseLog(raw);
        // Plain-text lines (no pino level) are treated as INFO for filtering.
        return { raw, parsed, bucket: parsed ? bucketOf(parsed.level) : 'INFO' };
      }),
    [tail],
  );
  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
    for (const l of lines) c[l.bucket]++;
    return c;
  }, [lines]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return lines.filter(
      (l) => levels.has(l.bucket) && (needle === '' || l.raw.toLowerCase().includes(needle)),
    );
  }, [lines, levels, q]);

  function toggleLevel(b: Bucket): void {
    setLevels((prev) => {
      const next = new Set(prev);
      if (next.has(b)) next.delete(b);
      else next.add(b);
      return next;
    });
  }

  // Saves the lines currently loaded in the viewer (the tail window plus any
  // earlier pages), unfiltered, as a text file.
  function downloadLoaded(): void {
    if (selected === null || tail === null) return;
    const blob = new Blob([tail.lines.join('\n') + '\n'], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selected;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const toolBtn =
    'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold transition-colors disabled:opacity-50';

  return (
    <div className="flex h-[calc(100dvh-192px)] min-h-[480px] flex-col lg:h-[calc(100dvh-128px)]">
      <PageHead
        title="Logs"
        desc={
          retentionDays !== undefined
            ? `What the server is doing. A new file starts each day; old ones are removed after ${retentionDays} days (see Housekeeping).`
            : 'What the server is doing. A new file starts each day; old ones are pruned by housekeeping.'
        }
        actions={
          <Button
            variant="outline"
            onClick={downloadLoaded}
            disabled={selected === null || (tail?.lines.length ?? 0) === 0}
            title="Download the lines loaded in the viewer"
          >
            <Download aria-hidden /> Download
          </Button>
        }
      />
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* File list (lg and up; a picker in the toolbar below that). */}
        <section
          aria-label="Log files"
          className="hidden min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card lg:flex"
        >
          <div className="flex items-center justify-between border-b border-border py-2 pl-4 pr-2">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
              Files
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => void refresh()}>
              <RefreshCw aria-hidden /> Refresh
            </Button>
          </div>
          {files.length === 0 ? (
            <div className="px-4 py-6 text-[13px] text-muted-foreground">No log files yet.</div>
          ) : (
            <VirtualList
              items={files}
              estimateSize={() => FILE_ROW_PX}
              keyExtractor={(f) => f.name}
              className="min-h-0 flex-1"
              renderItem={(f) => {
                const active = selected === f.name;
                return (
                  <button
                    type="button"
                    aria-current={active || undefined}
                    style={{ height: FILE_ROW_PX }}
                    className={cn(
                      'flex w-full flex-col justify-center gap-0.5 border-b border-border px-4 text-left font-mono transition-colors',
                      active ? 'bg-elevated' : 'hover:bg-hover',
                    )}
                    onClick={() => void load(f.name)}
                    title={`${f.name} · ${new Date(f.mtime).toLocaleString()}`}
                  >
                    <div
                      className={cn(
                        'truncate text-[12.5px]',
                        active ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {f.name}
                    </div>
                    <div className="truncate text-[11.5px] text-muted-foreground">
                      {fmtSize(f.sizeBytes)} · {fmtDate(f.mtime)}
                    </div>
                  </button>
                );
              }}
            />
          )}
        </section>

        {/* Viewer */}
        <section
          aria-label="Log lines"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card"
        >
          <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            {files.length > 0 && (
              <div className="flex w-full items-center gap-2 sm:w-auto lg:hidden">
                <select
                  aria-label="Log file"
                  value={selected ?? ''}
                  onChange={(e) => e.target.value && void load(e.target.value)}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-sunken px-2 font-mono text-[12.5px] text-foreground outline-none focus:border-primary sm:w-[240px]"
                >
                  {selected === null && <option value="">Pick a file</option>}
                  {files.map((f) => (
                    <option key={f.name} value={f.name}>
                      {`${f.name} (${fmtSize(f.sizeBytes)})`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Refresh file list"
                  onClick={() => void refresh()}
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  <RefreshCw className="size-4" aria-hidden />
                </button>
              </div>
            )}
            <div role="group" aria-label="Levels" className="flex flex-wrap items-center gap-1.5">
              {BUCKETS.map((b) => {
                const on = levels.has(b);
                return (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleLevel(b)}
                    className={cn(
                      'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11.5px] font-semibold',
                      on ? BUCKET_ON[b] : 'border-border text-muted-foreground hover:bg-hover',
                    )}
                  >
                    {b} <span className="opacity-80">{counts[b]}</span>
                  </button>
                );
              })}
            </div>
            <label className="flex h-8 min-w-[160px] flex-1 items-center gap-2 rounded-lg border border-input bg-sunken px-2.5 focus-within:border-primary sm:max-w-[260px] lg:ml-auto">
              <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter lines"
                aria-label="Filter log lines"
                className="w-full min-w-0 bg-transparent font-mono text-[12.5px] outline-none placeholder:font-sans placeholder:text-muted-foreground/60"
              />
            </label>
            <button
              type="button"
              aria-pressed={wrap}
              aria-label="Wrap long lines"
              title="Wrap long lines"
              onClick={() => setWrap((v) => !v)}
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-lg',
                wrap
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-hover hover:text-foreground',
              )}
            >
              <WrapText className="size-4" aria-hidden />
            </button>
            {selected !== null && tail?.hasMore && (
              <button
                type="button"
                disabled={loading}
                // Paging into history pauses live tailing so it isn't wiped.
                onClick={() => void load(selected, tail?.nextBefore)}
                className={cn(toolBtn, 'border border-border text-muted-foreground hover:bg-hover')}
              >
                {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                {loading ? 'Loading...' : 'Load earlier'}
              </button>
            )}
            {selected !== null && (
              <button
                type="button"
                aria-pressed={tailing}
                disabled={loading}
                onClick={() => (tailing ? setTailing(false) : void load(selected))}
                title={tailing ? 'Live tailing, click to pause' : 'Resume live tailing'}
                className={cn(
                  toolBtn,
                  tailing
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border text-muted-foreground hover:bg-hover',
                )}
              >
                {tailing ? (
                  <Pause className="size-3.5" aria-hidden />
                ) : (
                  <Play className="size-3.5" aria-hidden />
                )}
                {tailing ? 'Live' : 'Paused'}
              </button>
            )}
          </header>

          <div className="flex min-h-0 flex-1 flex-col bg-sunken font-mono text-[12.5px] leading-[22px]">
            {files.length === 0 ? (
              <div className="px-4 py-8 text-center text-muted-foreground">
                Nothing has been logged to disk.
              </div>
            ) : selected === null ? (
              <div className="px-4 py-8 text-center text-muted-foreground">
                {loading ? 'Loading...' : 'Select a file from the list.'}
              </div>
            ) : lines.length === 0 ? (
              <div className="px-4 py-8 text-center text-muted-foreground">No lines loaded.</div>
            ) : shown.length === 0 ? (
              <div className="px-4 py-8 text-center text-muted-foreground">No lines match.</div>
            ) : (
              <VirtualList
                key={wrap ? 'wrap' : 'nowrap'}
                items={shown}
                estimateSize={() => LOG_ROW_PX}
                keyExtractor={(_line, idx) => idx}
                className="min-h-0 flex-1 py-2"
                dynamicHeight={wrap}
                stickToBottom={tailing}
                renderItem={(line) => <LogRow line={line} wrap={wrap} />}
              />
            )}
            {tailing && selected !== null && (
              <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-1.5 text-[12px] text-muted-foreground">
                <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
                Watching for new lines
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
