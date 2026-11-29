'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { promptRenameFiles, seriesRenameHref } from '@/components/library/rename-prompt';
import { useRouter } from 'next/navigation';
import { Check, Loader2, Trash2, X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { SeriesRow, QualityProfileRow, BookSeriesRow } from '@/server/db/schema';
import { apiFetch } from '@/lib/api-fetch';
import { useSuwayomiSeriesRefresh } from '@/components/suwayomi/useSuwayomiSeriesRefresh';
import { GroupPicker } from '@/components/library/groups/GroupPicker';
import { useLibraryGroups } from '@/components/library/groups/useLibraryGroups';
import { displayPath } from '@/components/library/groups/lib';
import { Segmented } from '@/components/series/atoms';
import { DeleteSeriesDialog } from '@/components/series/DeleteSeriesDialog';
import { SeriesMembershipControl } from './SeriesMembershipControl';
import { longDay } from '../view-model';

type Monitoring = SeriesRow['monitoring'];
type Values = {
  rootPath: string;
  monitoring: Monitoring;
  granularity: SeriesRow['granularity'];
  qualityProfileId: number;
  /** JSON array of extra search terms (string-compared). */
  terms: string;
};

const MONITOR_META: Record<Monitoring, { label: string; desc: string }> = {
  all: { label: 'All', desc: 'Grab anything missing and every new release.' },
  missing: { label: 'Missing only', desc: 'Fill gaps in what you have. Ignore new releases.' },
  future: { label: 'Future only', desc: 'Only grab releases that come out from now on.' },
  none: { label: 'None', desc: 'Never grab automatically. You can still search by hand.' },
};

const INPUT =
  'h-10 w-full rounded-lg border border-input bg-sunken px-3 text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary';

type Props = {
  series: SeriesRow;
  qualityProfiles: QualityProfileRow[];
  bookSeries?: (BookSeriesRow & { memberCount: number }) | null;
  /** Actual on-disk series dir derived from the tracked files. Falls back to
   *  series.rootPath (which may be a stale conventional path) when absent. */
  currentDir?: string;
  /** Members can view but not change series settings (PATCH / DELETE are admin-only). */
  readOnly?: boolean;
};

function parseTerms(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function Section({
  title,
  desc,
  danger,
  children,
}: {
  title: string;
  desc?: string;
  danger?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section
      className={`grid gap-6 rounded-2xl border bg-card p-6 lg:grid-cols-[240px_minmax(0,1fr)] ${danger ? 'border-[var(--color-err)]' : 'border-border'}`}
    >
      <div>
        <h3
          className="font-display text-[16px] font-semibold"
          style={danger ? { color: 'var(--color-err)' } : undefined}
        >
          {title}
        </h3>
        {desc && <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{desc}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div>
      <label htmlFor={htmlFor} className="text-[13.5px] font-medium text-foreground">
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
      {hint && <div className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function SettingsTab({
  series,
  qualityProfiles,
  bookSeries = null,
  currentDir,
  readOnly = false,
}: Props): React.JSX.Element {
  const router = useRouter();
  const qc = useQueryClient();
  const refreshSeries = useSuwayomiSeriesRefresh();
  const title = series.titleEnglish ?? series.titleRomaji ?? `series-${series.id}`;
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Single books (ebook, audiobook) have nothing "missing" or "future" to track.
  const singleBook = series.contentType === 'ebook' || series.contentType === 'audiobook';
  const monitorOptions: Monitoring[] = singleBook
    ? ['all', 'none']
    : (Object.keys(MONITOR_META) as Monitoring[]);
  const [termDraft, setTermDraft] = useState('');

  // What the server holds for each field. A field is "edited" when its value
  // differs from the baseline, and only edited fields are sent: series state can
  // change outside this form (the Suwayomi card's switch to chapters, a restored
  // page with old props), and sending untouched fields would overwrite it.
  const serverValues: Values = {
    rootPath: currentDir ?? series.rootPath,
    monitoring: series.monitoring,
    granularity: series.granularity,
    qualityProfileId: series.qualityProfileId,
    terms: JSON.stringify(parseTerms(series.extraSearchTermsJson)),
  };
  const [baseline, setBaseline] = useState<Values>(serverValues);
  const [values, setValues] = useState<Values>(serverValues);
  const set = <K extends keyof Values>(k: K, v: Values[K]): void =>
    setValues((s) => ({ ...s, [k]: v }));

  // When the server's value for a field changes (new props after router.refresh()),
  // rebase that field, and follow it in the form unless the user has edited it.
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  useEffect(() => {
    const keys = Object.keys(serverValues) as (keyof Values)[];
    const changed = keys.filter((k) => serverValues[k] !== baselineRef.current[k]);
    if (changed.length === 0) return;
    const prev = baselineRef.current;
    setBaseline((b) => ({ ...b, ...Object.fromEntries(changed.map((k) => [k, serverValues[k]])) }));
    setValues((v) => {
      const next = { ...v };
      for (const k of changed) {
        if (v[k] === prev[k]) (next as Record<string, unknown>)[k] = serverValues[k];
      }
      return next;
    });
  }, [
    serverValues.rootPath,
    serverValues.monitoring,
    serverValues.granularity,
    serverValues.qualityProfileId,
    serverValues.terms,
  ]);

  const terms = parseTerms(values.terms);
  const dirty = (Object.keys(values) as (keyof Values)[]).some((k) => values[k] !== baseline[k]);
  const rootErr = values.rootPath.trim() === '' ? 'A folder is required.' : null;

  function addTerm(): void {
    const t = termDraft.trim().replace(/,$/, '').trim();
    if (t && !terms.includes(t)) set('terms', JSON.stringify([...terms, t]));
    setTermDraft('');
  }

  const saveMutation = useMutation({
    mutationFn: async ({ v, base }: { v: Values; base: Values }) => {
      const body: Record<string, unknown> = {};
      const sent: Partial<Values> = {};
      if (v.rootPath !== base.rootPath) {
        body.rootPath = v.rootPath;
        sent.rootPath = v.rootPath;
      }
      if (v.monitoring !== base.monitoring) {
        body.monitoring = v.monitoring;
        sent.monitoring = v.monitoring;
      }
      if (v.granularity !== base.granularity) {
        body.granularity = v.granularity;
        sent.granularity = v.granularity;
      }
      if (v.qualityProfileId !== base.qualityProfileId) {
        body.qualityProfileId = v.qualityProfileId;
        sent.qualityProfileId = v.qualityProfileId;
      }
      if (v.terms !== base.terms) {
        body.extraSearchTermsJson = v.terms;
        sent.terms = v.terms;
      }
      if (Object.keys(body).length > 0) {
        const res = await apiFetch(`/api/series/${series.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`Save failed (${res.status})`);
      }
      return sent;
    },
    onSuccess: (sent) => {
      toast.success('Settings saved');
      // The submitted values are the new baseline; edits typed while the save
      // was in flight differ from it and stay unsaved.
      setBaseline((b) => ({ ...b, ...sent }));
      void qc.invalidateQueries({ queryKey: ['series'] });
      // Granularity decides the Suwayomi link's needs-choice state and which
      // releases are grabbable; the page's tabs follow it too.
      refreshSeries(series.id);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Library group: saved immediately on change (a move, not a form field).
  const { groups, loading: groupsLoading } = useLibraryGroups();
  const groupMutation = useMutation({
    mutationFn: async (groupId: number | null) => {
      const res = await apiFetch(`/api/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ groupId }),
      });
      if (!res.ok) throw new Error(`Group change failed (${res.status})`);
      return res.json();
    },
    onSuccess: (body: { misplacedFiles?: number }) => {
      toast.success('Group updated');
      void qc.invalidateQueries({ queryKey: ['series'] });
      router.refresh();
      promptRenameFiles(body?.misplacedFiles, seriesRenameHref(series.id), (h) => router.push(h));
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const groupPathLabel = groupsLoading
    ? null
    : displayPath(groups, series.groupId) || 'Library root';

  return (
    <div className="flex flex-col gap-5 pb-6">
      {readOnly && (
        <p className="rounded-xl border border-border bg-elevated px-4 py-3 text-[13.5px] text-muted-foreground">
          Only admins and the person who added this series can change its settings.
        </p>
      )}
      {/* A disabled fieldset disables every control inside it for members. */}
      <fieldset disabled={readOnly} className="contents">
        <Section title="Monitoring" desc="What bookkeeprr grabs on its own for this series.">
          <div role="radiogroup" aria-label="Monitoring" className="grid gap-2 sm:grid-cols-2">
            {monitorOptions.map((m) => {
              const on = values.monitoring === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={MONITOR_META[m].label}
                  onClick={() => set('monitoring', m)}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${on ? 'border-primary bg-elevated' : 'border-border hover:bg-hover'}`}
                >
                  <span
                    className={`mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-input'}`}
                  >
                    {on && <Check className="size-3" strokeWidth={3.5} aria-hidden />}
                  </span>
                  <span>
                    <span className="block text-[14.5px] font-medium text-foreground">
                      {MONITOR_META[m].label}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
                      {MONITOR_META[m].desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {(series.monitoring === 'none' || series.monitoring === 'all') &&
          values.monitoring === series.monitoring &&
          series.monitoringAutoDisabledAt != null ? (
            <p
              data-testid="monitoring-auto-disabled"
              className="mt-3 text-[13px] leading-snug text-muted-foreground"
            >
              Switched from Future only to {series.monitoring === 'all' ? 'All' : 'None'}{' '}
              automatically
              {longDay(series.monitoringAutoDisabledAt)
                ? ` on ${longDay(series.monitoringAutoDisabledAt)}`
                : ''}
              : this series{' '}
              {series.status === 'finished' || series.status === 'cancelled'
                ? `is ${series.status}`
                : 'is a single book'}
              ,{' '}
              {series.monitoring === 'all'
                ? 'so everything not yet owned is now being searched for. Pick None or Future only to change that.'
                : 'so no new releases will come. Pick All or Missing only to grab what you are missing.'}
            </p>
          ) : null}
        </Section>

        <Section title="Files" desc="Where the files live and how releases are matched.">
          <Field
            label="Folder"
            htmlFor="rootPath"
            hint={
              rootErr ? (
                <span className="text-[var(--color-err)]">{rootErr}</span>
              ) : (
                'Changing this does not move files. Use Organize files for that.'
              )
            }
          >
            <input
              id="rootPath"
              value={values.rootPath}
              onChange={(e) => set('rootPath', e.target.value)}
              aria-invalid={!!rootErr}
              className={`${INPUT} font-mono text-[13.5px] ${rootErr ? 'border-[var(--color-err)]' : ''}`}
            />
          </Field>
          <Field
            label="Track by"
            hint={
              values.granularity === 'chapter'
                ? 'Each chapter is its own file. Best for Suwayomi and weekly releases.'
                : 'One file per volume. Best for finished series and collected editions.'
            }
          >
            <Segmented
              label="Track by"
              value={values.granularity}
              onChange={(v) => set('granularity', v)}
              options={[
                // Comic issues are stored as chapters; volumes are collected trades.
                {
                  value: 'volume',
                  label: series.contentType === 'comic' ? 'Volumes (trades)' : 'Volumes',
                },
                { value: 'chapter', label: series.contentType === 'comic' ? 'Issues' : 'Chapters' },
              ]}
            />
          </Field>
          <Field label="Quality profile">
            <Select
              value={String(values.qualityProfileId)}
              onValueChange={(v) => set('qualityProfileId', Number(v))}
            >
              <SelectTrigger aria-label="Quality profile">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {qualityProfiles.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </Section>

        <Section title="Organization" desc="Where this title shows up in your library.">
          <Field
            label="Group"
            hint={
              <span className="font-mono text-[12px]">
                {groupPathLabel != null ? `${groupPathLabel} · ` : ''}saved right away; the folder
                moves the next time files are organized
              </span>
            }
          >
            <GroupPicker
              groups={groups}
              value={series.groupId}
              onChange={(v) => groupMutation.mutate(v)}
              disabled={groupsLoading || groupMutation.isPending}
              testId="detail-group-picker"
            />
          </Field>
          {(series.contentType === 'ebook' || series.contentType === 'audiobook') && (
            <SeriesMembershipControl series={series} initialBookSeries={bookSeries} />
          )}
        </Section>

        <Section
          title="Search"
          desc="Extra names to try when searching indexers, like alternate spellings."
        >
          <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-sunken p-1.5 focus-within:border-primary">
            {terms.map((t) => (
              <span
                key={t}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card pl-2 pr-1 text-[13px] text-foreground"
              >
                {t}
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => set('terms', JSON.stringify(terms.filter((x) => x !== t)))}
                  className="grid size-5 place-items-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            ))}
            <input
              aria-label="Extra search terms"
              value={termDraft}
              onChange={(e) => setTermDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  addTerm();
                }
              }}
              onBlur={addTerm}
              placeholder={terms.length ? 'Add another' : 'Type a name and press Enter'}
              className="h-7 min-w-[160px] flex-1 bg-transparent px-1.5 text-[14px] text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </div>
        </Section>
      </fieldset>

      {!readOnly && (
        <Section
          title="Danger zone"
          desc="Removes the series from bookkeeprr. You choose whether files go too."
          danger
        >
          <div>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-semibold"
              style={{ background: 'var(--color-err)', color: 'var(--color-status-foreground)' }}
            >
              <Trash2 className="size-4" aria-hidden /> Delete series
            </button>
          </div>
        </Section>
      )}

      {dirty && !readOnly && (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="sticky bottom-4 z-20 flex items-center gap-3 rounded-2xl border border-border bg-popover p-3 pl-5 shadow-2xl"
        >
          <span
            className="size-2 rounded-full"
            style={{ background: 'var(--color-warn)' }}
            aria-hidden
          />
          <span className="flex-1 text-[14px] text-foreground">You have unsaved changes</span>
          <button
            type="button"
            onClick={() => setValues(baseline)}
            className="inline-flex h-9 items-center rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={!!rootErr || saveMutation.isPending}
            onClick={() => saveMutation.mutate({ v: values, base: baseline })}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {saveMutation.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {saveMutation.isPending ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      )}

      <DeleteSeriesDialog
        seriesId={series.id}
        title={title}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </div>
  );
}
