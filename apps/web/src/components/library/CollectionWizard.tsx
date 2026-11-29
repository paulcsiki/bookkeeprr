'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Check, Library, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Cover, proxiedSrc } from '@/components/Cover';
import { DialogShell } from '@/components/series/DialogShell';
import { EYEBROW, SolidBadge } from '@/components/series/atoms';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { cleanDescription } from '@/lib/format';
import type { BookSeriesCandidate, MatchCandidatesResponse } from '@bookkeeprr/types';
import type { ContentType } from '@bookkeeprr/types/pure';

export type WizardTitle = { id: number; title: string };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `convert`: build a collection from standalone titles. `match`: re-match an existing one. */
  mode: 'convert' | 'match';
  contentType: 'ebook' | 'audiobook';
  /** The titles to convert, or the current members for a match. */
  titles: WizardTitle[];
  /** Match mode: the collection being matched, with its current metadata for the preview. */
  current?: {
    id: number;
    name: string;
    description: string | null;
    coverUrl: string | null | undefined;
  };
  /** Convert mode: runs after a successful convert (selection mode exits here). */
  onDone?: () => void;
};

const SOURCE_LABEL: Record<BookSeriesCandidate['source'], string> = {
  openlibrary: 'Open Library',
  googlebooks: 'Google Books',
  itunes: 'iTunes',
  audible: 'Audible',
};

const INPUT =
  'h-10 w-full rounded-lg border border-input bg-sunken px-3 text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary';

class IdentityConflictError extends Error {
  constructor(public readonly existingBookSeriesId: number) {
    super('Another collection already uses this match');
  }
}

/**
 * Two-step wizard shared by "Convert to collection" (library selection) and
 * "Match to provider" (collection page). Step 1 picks a provider candidate (or
 * a manual name, convert only); step 2 previews the result and applies it.
 */
export function CollectionWizard({
  open,
  onOpenChange,
  mode,
  contentType,
  titles,
  current,
  onDone,
}: Props): React.JSX.Element {
  const router = useRouter();
  const qc = useQueryClient();
  const [step, setStep] = useState<1 | 2>(1);
  const [queryDraft, setQueryDraft] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState('');
  // Convert only: merge into a collection that already exists (optional).
  const [existing, setExisting] = useState(false);
  const [targetId, setTargetId] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setQueryDraft('');
      setQuery(null);
      setPickedKey(null);
      setManual(false);
      setManualName('');
      setExisting(false);
      setTargetId(null);
    }
  }, [open]);

  const collectionsQ = useQuery<{ id: number; name: string }[]>({
    queryKey: ['book-series', 'list', contentType],
    enabled: open && mode === 'convert' && existing,
    staleTime: 30_000,
    queryFn: async () => {
      const r = await apiFetch(`/api/book-series?contentType=${contentType}`);
      if (!r.ok) throw new Error(await errorMessage(r, 'Could not load collections'));
      return ((await r.json()) as { bookSeries: { id: number; name: string }[] }).bookSeries;
    },
  });
  const collections = collectionsQ.data ?? [];
  const targetName = collections.find((c) => c.id === targetId)?.name ?? '';

  const ids = titles.map((t) => t.id);
  const candidatesQ = useQuery<BookSeriesCandidate[]>({
    queryKey: ['book-series-candidates', mode, contentType, query ?? ids.join(',')],
    enabled: open && (query !== null || ids.length > 0),
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await apiFetch('/api/book-series/match-candidates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          query !== null ? { contentType, query } : { contentType, seriesIds: ids },
        ),
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Could not look up collections'));
      return ((await r.json()) as MatchCandidatesResponse).candidates;
    },
  });
  const candidates = candidatesQ.data ?? [];
  const keyOf = (c: BookSeriesCandidate): string => `${c.source}:${c.externalId}`;
  // The top candidate is preselected until the user chooses something else.
  const effectiveKey =
    manual || existing ? null : (pickedKey ?? (candidates[0] ? keyOf(candidates[0]) : null));
  const picked = candidates.find((c) => keyOf(c) === effectiveKey) ?? null;

  const apply = useMutation({
    mutationFn: async (): Promise<number> => {
      if (mode === 'match') {
        if (!picked || !current) throw new Error('Pick a match first');
        const r = await apiFetch(`/api/book-series/${current.id}/match`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ candidate: picked }),
        });
        if (r.status === 409) {
          const j = (await r
            .clone()
            .json()
            .catch(() => null)) as {
            existingBookSeriesId?: number;
          } | null;
          if (j?.existingBookSeriesId) throw new IdentityConflictError(j.existingBookSeriesId);
        }
        if (!r.ok) throw new Error(await errorMessage(r, 'Could not match the collection'));
        return current.id;
      }
      const body =
        existing && targetId !== null
          ? { seriesIds: ids, targetBookSeriesId: targetId }
          : picked
            ? { seriesIds: ids, candidate: picked }
            : { seriesIds: ids, manualName: manualName.trim() };
      const r = await apiFetch('/api/book-series/convert', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Could not create the collection'));
      return ((await r.json()) as { bookSeriesId: number }).bookSeriesId;
    },
    onSuccess: (bookSeriesId) => {
      toast.success(
        mode === 'match'
          ? 'Collection matched'
          : existing
            ? 'Added to the collection'
            : 'Collection created',
      );
      void qc.invalidateQueries({ queryKey: ['book-series'] });
      void qc.invalidateQueries({ queryKey: ['library'] });
      onOpenChange(false);
      onDone?.();
      if (mode === 'convert') router.push(`/library/series/${bookSeriesId}`);
      else router.refresh();
    },
    onError: (e: Error) => {
      if (e instanceof IdentityConflictError) {
        const existingId = e.existingBookSeriesId;
        toast.error('Another collection already uses this match', {
          action: {
            label: 'Open that collection',
            onClick: () => {
              onOpenChange(false);
              router.push(`/library/series/${existingId}`);
            },
          },
        });
        return;
      }
      toast.error(e.message);
    },
  });

  const canContinue =
    mode === 'convert' && existing
      ? targetId !== null
      : picked !== null || (mode === 'convert' && manual && manualName.trim() !== '');
  const noun = contentType === 'audiobook' ? 'audiobooks' : 'books';
  const title = mode === 'match' ? 'Match to provider' : 'Convert to collection';

  const footer =
    step === 1 ? (
      <>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="inline-flex h-8 items-center rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="collection-wizard-next"
          onClick={() => setStep(2)}
          disabled={!canContinue}
          className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-40"
        >
          Continue
        </button>
      </>
    ) : (
      <>
        <button
          type="button"
          onClick={() => setStep(1)}
          className="inline-flex h-8 items-center rounded-lg px-3 text-[13.5px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="collection-wizard-confirm"
          onClick={() => apply.mutate()}
          disabled={apply.isPending}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-40"
        >
          {apply.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          {mode === 'match' ? 'Apply match' : existing ? 'Add to collection' : 'Create collection'}
        </button>
      </>
    );

  const matchedIds = new Set(picked?.matchedSeriesIds ?? []);
  const previewName = existing ? targetName : (picked?.name ?? manualName.trim());

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Library}
      title={title}
      sub={
        step === 1
          ? mode === 'match'
            ? `Pick the saga these ${noun} belong to.`
            : `Pick the saga these ${titles.length} ${noun} belong to, or create one by name.`
          : 'Check the result before it is applied.'
      }
      width={620}
      footer={footer}
    >
      <div
        className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-5"
        data-testid="collection-wizard"
      >
        {step === 1 ? (
          <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const q = queryDraft.trim();
                setQuery(q === '' ? null : q);
                setPickedKey(null);
              }}
            >
              <input
                value={queryDraft}
                onChange={(e) => setQueryDraft(e.target.value)}
                placeholder="Search by name"
                aria-label="Search for a collection"
                className={INPUT}
              />
              <button
                type="submit"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-[13.5px] font-medium hover:bg-hover"
              >
                <Search className="size-4" aria-hidden /> Search
              </button>
            </form>

            {candidatesQ.isLoading && (
              <div className="flex items-center gap-2 py-4 text-[13.5px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Looking for matches...
              </div>
            )}
            {!candidatesQ.isLoading && candidates.length === 0 && (
              <p
                className="py-2 text-[13.5px] text-muted-foreground"
                data-testid="collection-wizard-empty"
              >
                {candidatesQ.isError
                  ? `${candidatesQ.error.message} You can still search, pick an existing collection or use a name.`
                  : 'No matching collections found. Try a search.'}
              </p>
            )}

            <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Candidates">
              {candidates.map((c, i) => {
                const active = keyOf(c) === effectiveKey;
                const facts = [
                  c.totalBooks != null ? `${c.totalBooks} books` : null,
                  c.matchedSeriesIds.length > 0 && mode === 'convert'
                    ? `matches ${c.matchedSeriesIds.length} of ${titles.length}`
                    : c.matchedSeriesIds.length > 0
                      ? `matches ${c.matchedSeriesIds.length} of ${titles.length} members`
                      : null,
                ].filter(Boolean);
                return (
                  <li key={keyOf(c)}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`collection-candidate-${i}`}
                      onClick={() => {
                        setManual(false);
                        setExisting(false);
                        setPickedKey(keyOf(c));
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left hover:bg-hover ${active ? 'border-primary bg-elevated' : 'border-border'}`}
                    >
                      <Cover
                        className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-md"
                        src={proxiedSrc(c.coverUrl)}
                        contentType={c.contentType as ContentType}
                        title={c.name}
                        alt=""
                        hideType
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px] font-medium">{c.name}</span>
                        <span className="mt-0.5 block font-mono text-[12px] text-muted-foreground">
                          {facts.join(' | ')}
                        </span>
                      </span>
                      <SolidBadge tone="neutral">{SOURCE_LABEL[c.source]}</SolidBadge>
                      {active && <Check className="size-4 text-primary" aria-hidden />}
                    </button>
                  </li>
                );
              })}
              {mode === 'convert' && (
                <li>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={manual}
                    data-testid="collection-create-without-matching"
                    onClick={() => {
                      setManual(true);
                      setExisting(false);
                    }}
                    className={`w-full rounded-xl border p-3 text-left hover:bg-hover ${manual ? 'border-primary bg-elevated' : 'border-border'}`}
                  >
                    <span className="block text-[14.5px] font-medium">Create without matching</span>
                    <span className="block text-[12.5px] text-muted-foreground">
                      A collection with a name you choose and no provider data.
                    </span>
                  </button>
                  {manual && (
                    <input
                      autoFocus
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="Collection name"
                      aria-label="Collection name"
                      className={`${INPUT} mt-2`}
                    />
                  )}
                </li>
              )}
              {mode === 'convert' && (
                <li>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={existing}
                    data-testid="collection-add-to-existing"
                    onClick={() => {
                      setExisting(true);
                      setManual(false);
                    }}
                    className={`w-full rounded-xl border p-3 text-left hover:bg-hover ${existing ? 'border-primary bg-elevated' : 'border-border'}`}
                  >
                    <span className="block text-[14.5px] font-medium">
                      Add to an existing collection
                    </span>
                    <span className="block text-[12.5px] text-muted-foreground">
                      Keeps that collection's name and details as they are.
                    </span>
                  </button>
                  {existing && (
                    <select
                      value={targetId ?? ''}
                      onChange={(e) =>
                        setTargetId(e.target.value === '' ? null : Number(e.target.value))
                      }
                      aria-label="Existing collection"
                      data-testid="collection-existing-select"
                      className={`${INPUT} mt-2`}
                    >
                      <option value="">
                        {collectionsQ.isLoading ? 'Loading...' : 'Choose a collection'}
                      </option>
                      {collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {existing && collectionsQ.isError && (
                    <p className="mt-2 text-[12.5px] text-destructive">
                      {collectionsQ.error.message}
                    </p>
                  )}
                </li>
              )}
            </ul>
          </>
        ) : (
          <>
            <div className="flex gap-4">
              <Cover
                className="aspect-[2/3] w-24 shrink-0 overflow-hidden rounded-lg"
                src={proxiedSrc(picked?.coverUrl ?? null)}
                contentType={contentType}
                title={previewName}
                alt=""
                hideType
              />
              <div className="min-w-0 flex-1">
                <div className={EYEBROW}>
                  {mode === 'match' ? 'New details' : existing ? 'Collection' : 'New collection'}
                </div>
                <div className="mt-1 font-display text-[20px] font-semibold leading-tight">
                  {previewName}
                </div>
                {picked?.description && (
                  <p className="mt-2 line-clamp-4 text-[13.5px] text-muted-foreground">
                    {cleanDescription(picked.description)}
                  </p>
                )}
                {picked && (
                  <div className="mt-2 font-mono text-[12px] text-muted-foreground">
                    {SOURCE_LABEL[picked.source]}
                    {picked.totalBooks != null ? ` | ${picked.totalBooks} books` : ''}
                  </div>
                )}
              </div>
            </div>

            {mode === 'match' && current && (
              <div
                className="rounded-xl border border-border bg-elevated p-3 text-[13px]"
                data-testid="collection-wizard-overwrite"
              >
                <div className={EYEBROW}>Replaces</div>
                <div className="mt-1 text-foreground">{current.name}</div>
                <div className="text-muted-foreground">
                  The name, cover and description are overwritten and the book list is replaced.
                  Positions you set by hand are kept.
                </div>
              </div>
            )}

            <div>
              <div className={EYEBROW}>
                {mode === 'match' ? 'Members' : 'Titles'} ({titles.length})
              </div>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {titles.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-[13.5px]">
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    {picked && !matchedIds.has(t.id) && (
                      <span className="font-mono text-[11.5px] text-muted-foreground">
                        no position match
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {picked && titles.some((t) => !matchedIds.has(t.id)) && (
                <p className="mt-2 text-[12.5px] text-muted-foreground">
                  Titles without a match are still added; they keep no position until you set one.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </DialogShell>
  );
}
