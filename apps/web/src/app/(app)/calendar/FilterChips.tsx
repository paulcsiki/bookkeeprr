'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { ContentType } from '@/server/content-type';
import { TYPE_LABEL, TYPE_ORDER, type TypeFilter } from './lib';

type Props = {
  counts: Partial<Record<ContentType, number>>;
  total: number;
  selected: TypeFilter;
  /** Button mode: called when a chip is picked. */
  onSelect?: (filter: TypeFilter) => void;
  /** Link mode: when set, chips render as links to this href. */
  hrefFor?: (filter: TypeFilter) => string;
};

export function FilterChips({
  counts,
  total,
  selected,
  onSelect,
  hrefFor,
}: Props): React.JSX.Element {
  const chips: { key: TypeFilter; label: string }[] = [
    { key: 'all', label: `All · ${total}` },
    ...TYPE_ORDER.filter((t) => (counts[t] ?? 0) > 0 || selected === t).map((t) => ({
      key: t as TypeFilter,
      label: `${TYPE_LABEL[t]} · ${counts[t] ?? 0}`,
    })),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map((c) => {
        const active = selected === c.key;
        const className = cn(
          'inline-flex h-7 items-center rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.10em] transition-colors',
          active
            ? 'border-primary bg-elevated-2 text-primary'
            : 'border-border text-muted-foreground hover:border-input hover:text-foreground',
        );
        if (hrefFor) {
          return (
            <Link
              key={c.key}
              href={hrefFor(c.key)}
              className={className}
              aria-current={active ? 'true' : undefined}
            >
              {c.label}
            </Link>
          );
        }
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => onSelect?.(c.key)}
            className={className}
            aria-pressed={active}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}
