'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ContentTypePill } from '@bookkeeprr/ui';
import type { ContentType } from '@bookkeeprr/types';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { apiFetch } from '@/lib/api-fetch';
import { rerouteErrorMessage, rerouteUnits, type RerouteKind } from './reroute-units';

type Props = {
  /** The series the file is in now: pinned first as "This series". */
  seriesId: number;
  contentType: ContentType;
  /** Every file of the unit being moved (several for multi-track parts). */
  files: { id: number; path: string }[];
  onClose: () => void;
  onSuccess: () => void;
};

type SeriesHit = { id: number; title: string; contentType: ContentType };

class RerouteFailure extends Error {}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function RerouteSheet({
  seriesId,
  contentType,
  files,
  onClose,
  onSuccess,
}: Props): React.JSX.Element {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [picked, setPicked] = useState<SeriesHit | null>(null);
  const [kind, setKind] = useState<RerouteKind>('volume');
  const [number, setNumber] = useState<string>('1');
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(files.map((f) => f.id)));

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const current: SeriesHit = { id: seriesId, title: 'This series', contentType };
  const target = picked ?? current;

  const search = useQuery({
    queryKey: ['library-search', 'reroute', debounced],
    enabled: debounced.length > 0,
    queryFn: async (): Promise<SeriesHit[]> => {
      const r = await apiFetch(`/api/library/search?q=${encodeURIComponent(debounced)}&limit=20`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.json()) as { series: SeriesHit[] };
      return body.series;
    },
  });

  const units = rerouteUnits(target.contentType);
  const unit = units.find((u) => u.kind === kind) ?? units[0]!;

  const mutation = useMutation({
    mutationFn: async (): Promise<string[]> => {
      const body: Record<string, unknown> = { seriesId: target.id };
      if (unit.kind === 'volume') {
        const n = Number(number);
        if (!Number.isInteger(n) || n < 1)
          throw new RerouteFailure('Enter a whole number, 1 or more.');
        body.volumeNumber = n;
      } else {
        if (number.trim() === '') throw new RerouteFailure('Enter a number.');
        body.chapterNumber = number.trim();
      }
      const paths: string[] = [];
      const chosenFiles = files.filter((x) => chosen.has(x.id));
      let firstError: string | null = null;
      let alreadyThere = 0;
      // One call per file, in order. A failure does not stop the rest: the
      // unit should not be left half moved because one track was refused.
      for (const f of chosenFiles) {
        try {
          const r = await apiFetch(`/api/library-files/${f.id}/reroute`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!r.ok) {
            const err = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
            if (err.code === 'same-destination' && chosenFiles.length > 1) {
              alreadyThere++;
              continue;
            }
            throw new RerouteFailure(
              rerouteErrorMessage(err.code, err.error ?? `HTTP ${r.status}`),
            );
          }
          paths.push(((await r.json()) as { newPath: string }).newPath);
        } catch (e) {
          firstError ??= e instanceof Error ? e.message : 'Move failed.';
        }
      }
      if (firstError !== null) {
        const done = paths.length + alreadyThere;
        if (chosenFiles.length > 1 && done > 0) {
          // Part of the unit moved: show the new state, then say what is left.
          onSuccess();
          throw new RerouteFailure(`Moved ${done} of ${chosenFiles.length}. ${firstError}`);
        }
        throw new RerouteFailure(firstError);
      }
      return paths;
    },
    onSuccess: (paths) => {
      toast.success(paths.length > 1 ? `Moved ${paths.length} files` : 'Moved', {
        description: <span className="break-all font-mono text-xs">{paths[0]}</span>,
      });
      onSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const hits = (search.data ?? []).filter((s) => s.id !== seriesId);

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="space-y-4 overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Re-route file</SheetTitle>
        </SheetHeader>

        <div className="space-y-1">
          <Label>{files.length > 1 ? 'Files' : 'Current path'}</Label>
          {files.length > 1 ? (
            <ul className="space-y-1">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`reroute-file-${f.id}`}
                    checked={chosen.has(f.id)}
                    onCheckedChange={(on) =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (on === true) next.add(f.id);
                        else next.delete(f.id);
                        return next;
                      })
                    }
                  />
                  <label
                    htmlFor={`reroute-file-${f.id}`}
                    className="break-all font-mono text-xs text-muted-foreground"
                  >
                    {fileName(f.path)}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="break-all font-mono text-xs text-muted-foreground">{files[0]?.path}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="search">Destination series</Label>
          <Input
            id="search"
            placeholder="Search your library..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-48 overflow-y-auto rounded border" role="listbox">
            {[current, ...hits].map((s) => (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={target.id === s.id}
                className={`flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-muted ${target.id === s.id ? 'bg-muted' : ''}`}
                onClick={() => {
                  setPicked(s.id === seriesId ? null : s);
                  const next = rerouteUnits(s.contentType);
                  if (!next.some((u) => u.kind === kind)) setKind(next[0]!.kind);
                }}
              >
                <span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
                <ContentTypePill type={s.contentType} size="xs" />
              </button>
            ))}
            {debounced.length > 0 && search.isSuccess && hits.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">No series match.</p>
            )}
            {search.isError && (
              <p className="p-2 text-xs text-destructive">
                Search failed.{' '}
                <button type="button" className="underline" onClick={() => void search.refetch()}>
                  Retry
                </button>
              </p>
            )}
          </div>
        </div>

        {units.length > 1 && (
          <div className="space-y-2">
            <Label>Target type</Label>
            <RadioGroup
              value={unit.kind}
              onValueChange={(v) => setKind(v as RerouteKind)}
              className="flex gap-4"
            >
              {units.map((u) => (
                <label key={u.kind} className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value={u.kind} id={`kind-${u.kind}`} />
                  {u.label}
                </label>
              ))}
            </RadioGroup>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="number">{unit.field}</Label>
          <Input
            id="number"
            type={unit.kind === 'volume' ? 'number' : 'text'}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || chosen.size === 0}
          >
            {mutation.isPending ? 'Moving...' : 'Confirm'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
