'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { SuwayomiDiscoverSource } from './api';

const ALL_LANGS = '__all__';

function SourceRow({
  source,
  selected,
  onPick,
}: {
  source: SuwayomiDiscoverSource;
  selected: boolean;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onPick}
        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted aria-pressed:bg-muted"
      >
        <span className="min-w-0 flex-1 truncate">{source.displayName}</span>
        <span className="font-mono text-xs text-muted-foreground">{source.lang}</span>
        {source.isNsfw && (
          <span className="rounded bg-destructive px-1.5 py-0.5 text-[10px] font-semibold text-destructive-foreground">
            NSFW
          </span>
        )}
      </button>
    </li>
  );
}

/** Accessible name of the open source panel. */
export const SOURCE_PANEL_LABEL = 'Suwayomi sources';

/** True while the source panel is open (a host dialog keeps Escape for it). */
export function sourcePanelOpen(doc: Document = document): boolean {
  return doc.querySelector(`[role="dialog"][aria-label="${SOURCE_PANEL_LABEL}"]`) !== null;
}

/** True while a Radix popper (the language select list) is open above the panel. */
export function radixPopperOpen(doc: Document = document): boolean {
  return doc.querySelector('[data-radix-popper-content-wrapper]') !== null;
}

const GROUP_LABEL =
  'px-2 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground';

/** Popover-style picker for one Suwayomi source: text filter, language filter, preferred first. */
export function SuwayomiSourcePicker({
  value,
  onChange,
  sources,
  error,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  sources: SuwayomiDiscoverSource[];
  error?: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [lang, setLang] = useState(ALL_LANGS);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Element;
      // The language select renders in a portal outside the root.
      if (target.closest('[data-radix-popper-content-wrapper]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || radixPopperOpen()) return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) filterRef.current?.focus();
  }, [open]);

  const langs = useMemo(() => [...new Set(sources.map((s) => s.lang))].sort(), [sources]);
  const needle = text.trim().toLowerCase();
  const matches = sources.filter(
    (s) =>
      (lang === ALL_LANGS || s.lang === lang) &&
      (needle === '' || s.displayName.toLowerCase().includes(needle)),
  );
  const preferred = matches
    .filter((s) => s.preferredRank !== null)
    .sort((a, b) => (a.preferredRank ?? 0) - (b.preferredRank ?? 0));
  const others = matches.filter((s) => s.preferredRank === null);
  const current = sources.find((s) => s.id === value);

  const pick = (id: string | null): void => {
    onChange(id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative">
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        className="w-56 justify-between"
        aria-label={`Suwayomi source: ${current?.displayName ?? 'All sources'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="truncate">{current?.displayName ?? 'All sources'}</span>
        <ChevronDown className="size-4 opacity-50" />
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label={SOURCE_PANEL_LABEL}
          className="absolute z-50 mt-1 w-80 rounded-md border border-border bg-card p-2 shadow-md"
        >
          {error && (
            <p className="mb-2 text-sm text-destructive" role="alert">
              {error}{' '}
              <Link href="/settings/suwayomi" className="underline">
                Suwayomi settings
              </Link>
            </p>
          )}
          <div className="mb-2 flex gap-2">
            <Input
              ref={filterRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Filter sources"
              aria-label="Filter sources"
            />
            <Select value={lang} onValueChange={setLang}>
              <SelectTrigger className="w-32 font-mono" aria-label="Language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_LANGS}>All languages</SelectItem>
                {langs.map((l) => (
                  <SelectItem key={l} value={l} className="font-mono">
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ul aria-label="Sources" className="max-h-72 overflow-y-auto">
            <li>
              <button
                type="button"
                aria-pressed={value === null}
                onClick={() => pick(null)}
                className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted aria-pressed:bg-muted"
              >
                All sources
              </button>
            </li>
            {preferred.length > 0 && (
              <li>
                <div className={GROUP_LABEL}>Preferred</div>
                <ul aria-label="Preferred">
                  {preferred.map((s) => (
                    <SourceRow
                      key={s.id}
                      source={s}
                      selected={s.id === value}
                      onPick={() => pick(s.id)}
                    />
                  ))}
                </ul>
              </li>
            )}
            {others.length > 0 && (
              <li>
                {preferred.length > 0 && <div className={GROUP_LABEL}>Other sources</div>}
                <ul aria-label="Other sources">
                  {others.map((s) => (
                    <SourceRow
                      key={s.id}
                      source={s}
                      selected={s.id === value}
                      onPick={() => pick(s.id)}
                    />
                  ))}
                </ul>
              </li>
            )}
            {matches.length === 0 && (
              <li className="px-2 py-3 text-sm text-muted-foreground">No sources match.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
