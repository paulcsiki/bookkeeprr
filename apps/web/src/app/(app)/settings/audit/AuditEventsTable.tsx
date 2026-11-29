'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-fetch';
import { VirtualList } from '@/components/ui/virtual-list';
import { RelativeTime } from '@/components/RelativeTime';
import { Seg } from '@/components/settings/ui';
import { cn } from '@/lib/utils';
import type { AuditEventRow } from '@/server/db/audit';
import { AUDIT_PAGE_SIZE, buildAuditMetadata } from './metadata';

type Props = {
  initialRows: AuditEventRow[];
  initialTotal: number;
};

// Friendlier labels for the common metadata keys; others fall back to the key.
const META_LABELS: Record<string, string> = {
  ip: 'IP',
  changedFields: 'Changed',
  path: 'Path',
  reason: 'Reason',
  details: 'Details',
};

/** Event-type filter: each type is a set of action prefixes. */
type Kind = 'all' | 'auth' | 'users' | 'library' | 'downloads' | 'settings';
const KIND_PREFIXES: Record<Exclude<Kind, 'all'>, string[]> = {
  auth: ['auth.', 'totp.', 'session.', 'oauth.', 'mobile.', 'apikey.'],
  users: ['user.', 'profile.', 'avatar.'],
  library: [
    'series.',
    'book_series.',
    'library.',
    'library_file.',
    'library_group.',
    'scan.',
    'readarr.',
  ],
  downloads: ['download.', 'release.', 'auto_grab.', 'release_match_replay.'],
  settings: [
    'settings.',
    'indexer.',
    'notifications.',
    'quality_profile.',
    'prowlarr.',
    'cloud.',
    'first_run.',
    'job.',
  ],
};
const KIND_OPTIONS: { v: Kind; l: string }[] = [
  { v: 'all', l: 'All' },
  { v: 'auth', l: 'Sign-in' },
  { v: 'users', l: 'Users' },
  { v: 'library', l: 'Library' },
  { v: 'downloads', l: 'Downloads' },
  { v: 'settings', l: 'Settings' },
];

/** Suggestions for the Action field: every family (`name.*`) the filter knows. */
const ACTION_FAMILIES = [...new Set(Object.values(KIND_PREFIXES).flat())]
  .sort()
  .map((p) => `${p}*`);

const SEARCH_DEBOUNCE_MS = 250;

type Query = { kind: Kind; q: string; action: string };

/**
 * The prefixes an event must match: the event type's prefixes narrowed by an
 * action family. A family inside one of the type's prefixes keeps just the
 * family; a family broader than some of them keeps those. Empty = nothing can
 * match; null = no prefix filter at all.
 */
function intersectPrefixes(kindPrefixes: readonly string[] | null, family: string | null) {
  if (family === null) return kindPrefixes === null ? null : [...kindPrefixes];
  if (kindPrefixes === null) return [family];
  const out = new Set<string>();
  for (const p of kindPrefixes) {
    if (family.startsWith(p)) out.add(family);
    else if (p.startsWith(family)) out.add(p);
  }
  return [...out];
}

/** Keyset cursor for the page after `row`: `<timestampMs>:<id>`. */
function cursorOf(row: AuditEventRow): string {
  return `${new Date(row.timestamp).getTime()}:${row.id}`;
}

/** The events URL, or null when the filters cannot match anything. */
function eventsUrl(query: Query, before: string | null): string | null {
  const params = new URLSearchParams();
  params.set('limit', String(AUDIT_PAGE_SIZE));
  if (before !== null) params.set('before', before);
  const action = query.action.trim();
  // "apikey.*" or "apikey." is a whole family.
  const isFamily = action.endsWith('*') || action.endsWith('.');
  const prefixes = intersectPrefixes(
    query.kind === 'all' ? null : KIND_PREFIXES[query.kind],
    isFamily ? action.replace(/\*+$/, '') : null,
  );
  if (prefixes !== null && prefixes.length === 0) return null;
  if (!isFamily && action !== '') params.set('action', action);
  if (prefixes !== null) params.set('actionPrefix', prefixes.join(','));
  if (query.q.trim() !== '') params.set('q', query.q.trim());
  return `/api/audit/events?${params}`;
}

/** Formats a single metadata value for display (compact JSON for objects). */
function formatValue(v: unknown): string {
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
}

function actorLabel(r: AuditEventRow): string {
  return r.actorKind === 'user' ? (r.actorUsername ?? `user#${r.actorUserId}`) : `(${r.actorKind})`;
}

/** "auth.login_success" -> "Auth login success". */
function humanizeAction(action: string): string {
  const s = action.replace(/[._]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Compact, single-line metadata preview. Renders the merged metadata (request
 * IP + stored metadata) as label + value chips, truncated; the full dump lives
 * in the expansion panel.
 */
function MetadataPreview({
  meta,
}: {
  meta: Record<string, unknown> | null;
}): React.JSX.Element | null {
  if (meta === null) return null;
  const entries = Object.entries(meta).filter(([, v]) => v != null);
  if (entries.length === 0) return null;
  return (
    <span className="flex min-w-0 items-center gap-x-3 overflow-hidden whitespace-nowrap">
      {entries.map(([k, v]) => (
        <span key={k} className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
            {META_LABELS[k] ?? k}
          </span>
          {Array.isArray(v) ? (
            v.map((item, i) => (
              <span
                key={i}
                className="shrink-0 rounded bg-elevated-2 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
              >
                {String(item)}
              </span>
            ))
          ) : (
            <span className="truncate font-mono text-[11.5px] text-muted-foreground">
              {formatValue(v)}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

/** The expanded drawer: full metadata as a key / value property list. */
function MetadataPanel({ meta }: { meta: Record<string, unknown> | null }): React.JSX.Element {
  if (meta === null) {
    return <span className="font-mono text-[12px] text-muted-foreground">No metadata.</span>;
  }
  return (
    <dl className="grid max-h-[280px] grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 overflow-auto font-mono text-[12.5px]">
      {Object.entries(meta).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{META_LABELS[k] ?? k}</dt>
          <dd className="min-w-0 break-words text-foreground">
            {Array.isArray(v) ? (
              <span className="flex flex-wrap gap-1.5">
                {v.length === 0 ? (
                  <span className="text-muted-foreground">[]</span>
                ) : (
                  v.map((item, i) => (
                    <span
                      key={i}
                      className="rounded bg-elevated-2 px-1.5 py-0.5 text-[11px] text-foreground"
                    >
                      {formatValue(item)}
                    </span>
                  ))
                )}
              </span>
            ) : (
              formatValue(v)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Audit log viewer: free-text search, an event-type filter and an action
 * filter, all run on the server so older events are findable, rendered as an
 * expandable, virtualised list in a card with "Load older events" paging.
 */
export function AuditEventsTable({ initialRows, initialTotal }: Props): React.JSX.Element {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [actionDraft, setActionDraft] = useState('');
  const [action, setAction] = useState('');
  const [rows, setRows] = useState<AuditEventRow[]>(initialRows);
  const [total, setTotal] = useState(initialTotal);
  const [noneOlder, setNoneOlder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Responses can land out of order: only the latest request may write.
  const seq = useRef(0);
  const first = useRef(true);

  // Older pages use a keyset cursor (the last shown row), so events that land
  // meanwhile never shift the page and duplicate rows. The total is taken from
  // the first page only, so those new events don't keep "Load older" showing.
  async function fetchPage(query: Query, after: AuditEventRow | null): Promise<void> {
    const mine = ++seq.current;
    const url = eventsUrl(query, after === null ? null : cursorOf(after));
    if (url === null) {
      setRows([]);
      setTotal(0);
      setNoneOlder(false);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(url);
      if (!r.ok) throw new Error(`Could not load audit events (HTTP ${r.status})`);
      const body = (await r.json()) as { rows: AuditEventRow[]; total: number };
      if (mine !== seq.current) return;
      if (after === null) {
        setRows(body.rows);
        setTotal(body.total);
        setNoneOlder(false);
      } else {
        setRows((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...body.rows.filter((x) => !seen.has(x.id))];
        });
        // A short page means there is nothing older left.
        if (body.rows.length < AUDIT_PAGE_SIZE) setNoneOlder(true);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }

  // Re-query from the top whenever a filter changes (search is debounced).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = window.setTimeout(
      () => void fetchPage({ kind, q, action }, null),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(id);
  }, [kind, q, action]);

  const filtered = kind !== 'all' || q.trim() !== '' || action.trim() !== '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-10 min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-input bg-sunken px-3 focus-within:border-primary">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            id="audit-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search actions, people, targets or IPs"
            aria-label="Search audit log"
            className="w-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/60"
          />
        </label>
        <div className="max-w-full overflow-x-auto">
          <Seg label="Event type" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        </div>
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAction(actionDraft);
        }}
      >
        <input
          role="combobox"
          aria-label="Action"
          aria-expanded={false}
          list="audit-action-families"
          value={actionDraft}
          onChange={(e) => setActionDraft(e.target.value)}
          placeholder="Action, e.g. auth.login_failure or apikey.*"
          className="h-10 min-w-[240px] flex-1 rounded-xl border border-input bg-sunken px-3 font-mono text-[13px] outline-none placeholder:font-sans placeholder:text-muted-foreground/60 focus:border-primary"
        />
        <datalist id="audit-action-families">
          {ACTION_FAMILIES.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <Button type="submit" variant="outline" className="h-10 rounded-xl">
          Apply
        </Button>
        {action !== '' && (
          <Button
            type="button"
            variant="ghost"
            className="h-10 rounded-xl"
            onClick={() => {
              setActionDraft('');
              setAction('');
            }}
          >
            Clear
          </Button>
        )}
      </form>

      <div className="flex items-center gap-2 font-mono text-[11.5px] text-muted-foreground">
        {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
        Showing {rows.length} of {total} {filtered ? 'matching ' : ''}events
      </div>

      {error && (
        <div role="alert" className="text-[13px] text-err">
          {error}
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        {rows.length === 0 ? (
          <div className="p-10 text-center text-[14px] text-muted-foreground">
            {filtered ? 'No events match.' : 'No audit events found.'}
          </div>
        ) : (
          <VirtualList
            items={rows}
            estimateSize={() => 64}
            keyExtractor={(r) => r.id}
            className="h-[min(640px,calc(100dvh-320px))] min-h-[360px]"
            dynamicHeight
            renderItem={(r) => {
              const expanded = expandedId === r.id;
              const meta = buildAuditMetadata(r);
              const bad = /fail|denied|deny|reject/.test(r.action);
              const target = r.targetKind !== null ? `${r.targetKind}:${r.targetId}` : null;
              return (
                <div className="border-b border-border">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={expanded ? 'Collapse details' : 'Expand details'}
                    onClick={() => setExpandedId((cur) => (cur === r.id ? null : r.id))}
                    className={cn(
                      'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3 text-left transition-colors sm:grid-cols-[120px_minmax(0,1fr)_auto]',
                      expanded ? 'bg-hover' : 'hover:bg-hover',
                    )}
                  >
                    <span className="hidden font-mono text-[12.5px] text-muted-foreground sm:block">
                      <RelativeTime date={r.timestamp} />
                    </span>
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        {bad && <AlertTriangle className="size-4 shrink-0 text-err" aria-hidden />}
                        <span className="shrink-0 text-[14px] font-medium text-foreground">
                          {humanizeAction(r.action)}
                        </span>
                        {target && (
                          <span className="truncate font-mono text-[12.5px] text-muted-foreground">
                            {target}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 font-mono text-[11.5px] text-muted-foreground">
                        <span className="shrink-0 text-foreground">{actorLabel(r)}</span>
                        <span aria-hidden>·</span>
                        <span className="shrink-0">{r.action}</span>
                        <span className="ml-2 hidden min-w-0 md:flex">
                          <MetadataPreview meta={meta} />
                        </span>
                      </span>
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-4 text-muted-foreground transition-transform',
                        expanded && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </button>
                  {expanded ? (
                    <div className="border-t border-border bg-elevated px-5 py-3">
                      <div className="mb-2 font-mono text-[12px] text-muted-foreground sm:hidden">
                        <RelativeTime date={r.timestamp} />
                      </div>
                      <MetadataPanel meta={meta} />
                    </div>
                  ) : null}
                </div>
              );
            }}
          />
        )}
      </section>

      {rows.length < total && !noneOlder && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => void fetchPage({ kind, q, action }, rows[rows.length - 1] ?? null)}
          >
            Load older events
          </Button>
        </div>
      )}
    </div>
  );
}
