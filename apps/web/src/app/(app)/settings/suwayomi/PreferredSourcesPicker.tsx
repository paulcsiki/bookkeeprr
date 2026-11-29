'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusPill } from '@/components/settings/ui';
import type {
  SuwayomiPreferredSource as PreferredSource,
  SuwayomiSource as Source,
} from '@/components/suwayomi/api';

type Props = {
  value: PreferredSource[];
  sources: Source[];
  onChange: (next: PreferredSource[]) => void;
};

function moveInOrder<T>(order: T[], index: number, dir: -1 | 1): T[] {
  const next = order.slice();
  const j = index + dir;
  if (index < 0 || j < 0 || j >= next.length) return next;
  [next[index], next[j]] = [next[j]!, next[index]!];
  return next;
}

/**
 * Ordered multi-select of installed Suwayomi sources. Selected sources come
 * first (in priority order, reorderable); the rest follow and can be added.
 * The built-in Local source (id "0") is never shown.
 */
export function PreferredSourcesPicker({ value, sources, onChange }: Props): React.JSX.Element {
  const visible = sources.filter((s) => s.id !== '0');
  const byId = new Map(visible.map((s) => [s.id, s]));
  const selected = value.filter((v) => v.id !== '0');
  const selectedIds = new Set(selected.map((v) => v.id));
  const unselected = visible.filter((s) => !selectedIds.has(s.id));

  const toggle = (s: PreferredSource, on: boolean): void => {
    onChange(on ? [...selected, s] : selected.filter((v) => v.id !== s.id));
  };

  const renderRow = (
    id: string,
    name: string,
    src: Source | undefined,
    index: number,
  ): React.JSX.Element => {
    const isSelected = index >= 0;
    return (
      <li
        key={id}
        className={`flex h-12 items-center gap-3 border-t border-border px-3 first:border-t-0 ${
          isSelected ? '' : 'opacity-60'
        }`}
      >
        <Checkbox
          checked={isSelected}
          onCheckedChange={(c) => toggle({ id, name }, c === true)}
          aria-label={`Use ${name}`}
        />
        <span className="w-5 font-mono text-[12px] text-muted-foreground">
          {isSelected ? index + 1 : ''}
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px]">{name}</span>
        {src && <span className="font-mono text-[12px] text-muted-foreground">{src.lang}</span>}
        {src?.isNsfw && <StatusPill tone="err">NSFW</StatusPill>}
        <div className="flex gap-0.5">
          <button
            type="button"
            aria-label={`Move ${name} up`}
            disabled={!isSelected || index === 0}
            onClick={() => onChange(moveInOrder(selected, index, -1))}
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-30"
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Move ${name} down`}
            disabled={!isSelected || index === selected.length - 1}
            onClick={() => onChange(moveInOrder(selected, index, 1))}
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-30"
          >
            <ArrowDown className="size-4" aria-hidden />
          </button>
        </div>
      </li>
    );
  };

  return (
    // `relative`: Radix checkboxes inside a <form> render a hidden absolutely
    // positioned input. Without a positioned ancestor those inputs are laid
    // out against the page, so a long list stretches the document and the
    // whole window scrolls.
    <ul className="relative overflow-hidden rounded-xl border border-border">
      {selected.map((v, i) =>
        renderRow(v.id, byId.get(v.id)?.displayName ?? v.name, byId.get(v.id), i),
      )}
      {unselected.map((s) => renderRow(s.id, s.displayName, s, -1))}
      {selected.length === 0 && unselected.length === 0 && (
        <li className="px-3 py-3 text-[13px] text-muted-foreground">
          No sources installed in Suwayomi.
        </li>
      )}
    </ul>
  );
}
