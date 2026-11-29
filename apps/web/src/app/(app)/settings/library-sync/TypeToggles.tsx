'use client';

import { Check } from 'lucide-react';
import { CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';
import { cn } from '@/lib/utils';

const TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  light_novel: 'Light novels',
  ebook: 'eBooks',
  audiobook: 'Audiobooks',
};

/** Multi-select of content types as pressable chips (solid backgrounds). */
export function TypeToggles({
  value,
  onChange,
  label,
}: {
  value: ContentType[];
  onChange: (v: ContentType[]) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5 md:justify-end">
      {CONTENT_TYPES.map((t) => {
        const on = value.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== t) : [...value, t])}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors',
              on
                ? 'bg-elevated-2 text-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground',
            )}
            style={on ? { borderColor: `var(${CONTENT_TYPE_VAR[t]})` } : undefined}
          >
            {on ? (
              <Check
                className="size-3.5"
                strokeWidth={3}
                style={{ color: `var(${CONTENT_TYPE_VAR[t]})` }}
                aria-hidden
              />
            ) : (
              <span
                className="size-2.5 rounded-[3px]"
                style={{ background: `var(${CONTENT_TYPE_VAR[t]})` }}
                aria-hidden
              />
            )}
            {TYPE_TAB[t]}
          </button>
        );
      })}
    </div>
  );
}
