'use client';

import { count } from '@bookkeeprr/logic';
import { useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Layers3 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ContentType } from '@/server/content-type';
import { cn } from '@/lib/utils';

export type DetailCounts = {
  totalChapters?: number | null;
  totalVolumes?: number | null;
  totalIssues?: number | null;
};

export type DetailStat = { icon: LucideIcon; value: number; label: string };

/** Count stats shown in the strip for a content type; null values are skipped. */
export function detailStatsFor(contentType: ContentType, detail: DetailCounts): DetailStat[] {
  const out: DetailStat[] = [];
  const push = (
    icon: LucideIcon,
    value: number | null | undefined,
    singular: string,
    plural?: string,
  ): void => {
    if (value == null) return;
    out.push({ icon, value, label: count(value, singular, plural) });
  };
  if (contentType === 'manga' || contentType === 'light_novel') {
    push(BookOpen, detail.totalChapters, 'chapter');
    push(Layers3, detail.totalVolumes, 'volume');
  } else if (contentType === 'comic') {
    // Suwayomi comics carry a chapter count rather than issues.
    if (detail.totalIssues != null) push(BookOpen, detail.totalIssues, 'issue');
    else push(BookOpen, detail.totalChapters, 'chapter');
  }
  return out;
}

export function DetailStats({
  contentType,
  detail,
  loading = false,
}: {
  contentType: ContentType;
  detail: DetailCounts;
  loading?: boolean;
}): React.JSX.Element | null {
  const stats = detailStatsFor(contentType, detail);
  if (stats.length === 0) {
    if (!loading || contentType === 'ebook' || contentType === 'audiobook') return null;
    return (
      <div className="px-5 pb-4">
        <div className="border-y border-border py-3">
          <div className="h-4 w-40 animate-pulse rounded bg-muted" />
        </div>
      </div>
    );
  }
  return (
    <div className="px-5 pb-4">
      <div className="flex flex-wrap gap-5 border-y border-border py-3">
        {stats.map((s) => (
          <div key={s.label} className="flex items-center gap-1.5 text-[13px] text-foreground">
            <s.icon className="h-4 w-4 text-muted-foreground" aria-hidden />
            <span className="font-mono">{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Credits: staff with roles when present, otherwise the author (and narrators). */
export function CreditsLine({
  contentType,
  staff,
  author,
  narrators,
}: {
  contentType: ContentType;
  staff?: { name: string; role: string }[];
  author?: string | null;
  narrators?: string[];
}): React.JSX.Element | null {
  const parts: string[] = [];
  if (staff && staff.length > 0) {
    parts.push(staff.map((s) => `${s.name} (${s.role})`).join(' - '));
  } else if (author) {
    const prose =
      contentType === 'light_novel' || contentType === 'ebook' || contentType === 'audiobook';
    parts.push(prose ? `by ${author}` : author);
  }
  if (narrators && narrators.length > 0) parts.push(`narrated by ${narrators.join(', ')}`);
  if (parts.length === 0) return null;
  return <div className="text-[13px] text-muted-foreground">{parts.join(' - ')}</div>;
}

/** "2020 - RELEASING" in mono. `status` may be a raw key or an already-readable label. */
export function StatusLine({
  year,
  status,
}: {
  year?: number | null;
  status?: string | null;
}): React.JSX.Element | null {
  const parts: string[] = [];
  if (year != null) parts.push(String(year));
  if (status) parts.push(status.replace(/_/g, ' ').toUpperCase());
  if (parts.length === 0) return null;
  return (
    <div className="font-mono text-[11.5px] tracking-[0.04em] text-muted-foreground">
      {parts.join(' - ')}
    </div>
  );
}

const MAX_CHIPS = 6;

export function GenreChips({ genres }: { genres: string[] }): React.JSX.Element | null {
  if (genres.length === 0) return null;
  const shown = genres.slice(0, MAX_CHIPS);
  const extra = genres.length - shown.length;
  const chip =
    'rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground';
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((g) => (
        <span key={g} className={chip}>
          {g}
        </span>
      ))}
      {extra > 0 ? <span className={cn(chip, 'font-mono')}>{`+${extra}`}</span> : null}
    </div>
  );
}

/** Synopsis clamped to a few lines, with a toggle only when the text overflows. */
export function ClampedSynopsis({ text }: { text: string }): React.JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    // Measure only while clamped; once expanded keep the toggle available.
    if (el && !expanded) setOverflows(el.scrollHeight > el.clientHeight);
  }, [text, expanded]);

  return (
    <div>
      <p
        ref={ref}
        className={cn(
          'text-[13.5px] leading-relaxed text-foreground/90',
          !expanded && 'line-clamp-5',
        )}
      >
        {text}
      </p>
      {overflows ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-[13px] font-medium text-primary hover:underline"
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      ) : null}
    </div>
  );
}
