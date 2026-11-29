'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  SUWAYOMI_KEYS,
  SuwayomiApiError,
  getSuwayomiSettings,
  getSuwayomiSources,
  searchSuwayomi,
  setManualLink,
  type ManualLinkBody,
  type SuwayomiLink,
  type SuwayomiSearchResult,
} from './api';
import { useSuwayomiSeriesRefresh } from './useSuwayomiSeriesRefresh';
import { GranularityChoiceDialog, type GranularityChoice } from './GranularityChoiceDialog';
import { SuwayomiThumb } from './SuwayomiThumb';

type Ask = { body: ManualLinkBody; ownedVolumeFiles: number };

export function LinkSearchDialog({
  open,
  seriesId,
  seriesTitle,
  defaultSourceId,
  onPicked,
  onClose,
}: {
  open: boolean;
  seriesId: number;
  seriesTitle: string;
  defaultSourceId?: string;
  onPicked: (link: SuwayomiLink) => void;
  onClose: () => void;
}): React.JSX.Element {
  const refreshSeries = useSuwayomiSeriesRefresh();
  const settings = useQuery({
    queryKey: SUWAYOMI_KEYS.settings,
    queryFn: getSuwayomiSettings,
    enabled: open,
  });
  const sources = useQuery({
    queryKey: SUWAYOMI_KEYS.sources,
    queryFn: getSuwayomiSources,
    enabled: open,
  });

  // Preferred sources first (in their saved order), then the other installed ones.
  const preferred = settings.data?.preferredSources ?? [];
  const preferredIds = new Set(preferred.map((p) => p.id));
  const options: { id: string; name: string }[] = [
    ...preferred.map((p) => ({
      id: p.id,
      name: sources.data?.find((s) => s.id === p.id)?.displayName ?? p.name,
    })),
    ...(sources.data ?? [])
      .filter((s) => !preferredIds.has(s.id))
      .map((s) => ({ id: s.id, name: s.displayName })),
  ];

  const [sourceChoice, setSourceChoice] = useState<string | null>(null);
  const sourceId = sourceChoice ?? defaultSourceId ?? options[0]?.id ?? '';
  const [q, setQ] = useState(seriesTitle);
  // Results are tied to the source they were searched on, so a later source
  // switch can never pair another source's id with these rows.
  const [found, setFound] = useState<{
    sourceId: string;
    sourceName: string;
    items: SuwayomiSearchResult[];
  } | null>(null);
  const results = found?.items ?? null;
  // Bumped on every new search and source change; a response from an older
  // generation is discarded so it can't repopulate results under another source.
  const searchGen = useRef(0);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);

  async function search(): Promise<void> {
    if (!sourceId) return;
    const gen = ++searchGen.current;
    setSearching(true);
    try {
      const searched = sourceId;
      const name = options.find((o) => o.id === searched)?.name ?? '';
      const items = await searchSuwayomi(seriesId, searched, q);
      if (gen !== searchGen.current) return;
      setFound({ sourceId: searched, sourceName: name, items });
    } catch (err) {
      if (gen !== searchGen.current) return;
      toast.error(err instanceof Error ? err.message : 'Search failed');
    } finally {
      if (gen === searchGen.current) setSearching(false);
    }
  }

  async function submit(body: ManualLinkBody): Promise<void> {
    setSaving(true);
    try {
      const res = await setManualLink(seriesId, body);
      refreshSeries(seriesId, { pollJobId: res.pollJobId });
      onPicked(res.link);
    } catch (err) {
      if (
        err instanceof SuwayomiApiError &&
        err.status === 409 &&
        err.code === 'needs-granularity-choice'
      ) {
        setAsk({ body, ownedVolumeFiles: err.ownedVolumeFiles ?? 0 });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Could not link the series');
    } finally {
      setSaving(false);
    }
  }

  function pick(r: SuwayomiSearchResult): void {
    if (!found) return;
    void submit({
      sourceId: found.sourceId,
      sourceName: found.sourceName,
      mangaId: r.mangaId,
      mangaTitle: r.title,
      mangaUrl: r.url,
      thumbnailUrl: r.thumbnailUrl,
    });
  }

  function choose(choice: GranularityChoice): void {
    if (!ask) return;
    const { body } = ask;
    setAsk(null);
    void submit({ ...body, ...choice });
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Link to a Suwayomi manga</DialogTitle>
            <DialogDescription>
              Search a source for the manga that matches &quot;{seriesTitle}&quot;.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select
              value={sourceId}
              onValueChange={(v) => {
                searchGen.current++;
                setSearching(false);
                setSourceChoice(v);
                setFound(null);
              }}
            >
              <SelectTrigger aria-label="Source">
                <SelectValue placeholder="Choose a source" />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <Input aria-label="Search text" value={q} onChange={(e) => setQ(e.target.value)} />
              <Button type="submit" disabled={searching || !sourceId}>
                Search
              </Button>
            </form>
            {results !== null && results.length === 0 && (
              <p className="text-sm text-muted-foreground">No results on this source</p>
            )}
            {results !== null && results.length > 0 && (
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {results.map((r) => (
                  <li key={r.mangaId}>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => pick(r)}
                      className="flex w-full items-center gap-3 rounded-md border border-border p-2 text-left hover:bg-muted disabled:opacity-50"
                    >
                      <SuwayomiThumb
                        url={r.thumbnailUrl}
                        title={r.title}
                        className="h-16 w-11 shrink-0 rounded"
                      />
                      <span className="text-sm">{r.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <GranularityChoiceDialog
        open={ask !== null}
        ownedVolumeFiles={ask?.ownedVolumeFiles ?? 0}
        onChoose={choose}
        onCancel={() => setAsk(null)}
      />
    </>
  );
}
