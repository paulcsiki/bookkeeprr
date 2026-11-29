'use client';

import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowUpRight, Copy, FileText, Library } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { Cover } from '@/components/Cover';
import { EYEBROW, RailCard } from '@/components/series/atoms';
import type { CollectionSummary, Fact } from './view-model';

export function DetailsCard({
  facts,
  folder,
  links,
}: {
  facts: Fact[];
  folder: string;
  links: { label: string; href: string }[];
}): React.JSX.Element {
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(folder);
      toast.success('Folder path copied');
    } catch {
      toast.error('Could not copy the folder path');
    }
  }
  return (
    <RailCard title="Details" icon={FileText} testId="details-card">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
        {facts.map((f) => (
          <div key={f.k} className="min-w-0">
            <dt className={EYEBROW}>{f.k}</dt>
            <dd
              className={`mt-1 truncate text-[14px] text-foreground ${f.mono ? 'font-mono tabular-nums' : ''}`}
              title={f.v}
            >
              {f.v}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-5">
        <div className={EYEBROW}>Folder</div>
        <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-border bg-sunken p-2.5 pl-3">
          <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] leading-[18px] text-foreground">
            {folder}
          </code>
          <button
            type="button"
            onClick={() => void copy()}
            aria-label="Copy folder path"
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            <Copy className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>
      {links.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {links.map((l) => (
            <a
              key={l.label}
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-elevated px-2.5 text-[13px] font-medium text-foreground hover:bg-hover"
            >
              {l.label}
              <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden />
            </a>
          ))}
        </div>
      )}
    </RailCard>
  );
}

/** "Part of a collection" rail card: mini cover stack, position and a position bar. */
export function CollectionCard({
  collection,
  contentType,
}: {
  collection: CollectionSummary;
  contentType: ContentType;
}): React.JSX.Element {
  const href = `/library/series/${collection.id}`;
  const stack = [0, 1, 2].map((i) => collection.covers[i] ?? null);
  const showBar = collection.total > 0 && collection.total <= 24;
  return (
    <RailCard
      title="Part of a collection"
      icon={Library}
      testId="part-of-series-card"
      action={
        <Link
          href={href}
          data-testid="part-of-series-view"
          className="rounded-md px-1.5 py-1 text-[13px] font-medium text-primary hover:bg-hover"
        >
          View →
        </Link>
      }
    >
      <Link
        href={href}
        className="flex w-full items-center gap-4 rounded-xl p-1 text-left hover:bg-hover"
      >
        <div className="relative h-[84px] w-[70px] shrink-0" aria-hidden>
          {[2, 1, 0].map((i) => (
            <div
              key={i}
              className="absolute top-0 aspect-[2/3] w-[52px] overflow-hidden rounded-md shadow-lg shadow-black/40"
              style={{ left: i * 9, transform: `translateY(${i * 3}px)`, zIndex: 3 - i }}
            >
              <Cover
                className="absolute inset-0"
                src={stack[i]}
                contentType={contentType}
                alt=""
                hideType
              />
            </div>
          ))}
        </div>
        <div className="min-w-0">
          <div className="truncate font-display text-[16px] font-semibold text-foreground">
            {collection.name}
          </div>
          <div className="mt-1 font-mono text-[12.5px] text-muted-foreground">
            {collection.position != null
              ? `Book ${collection.position} of ${collection.total}`
              : `${collection.total} ${collection.total === 1 ? 'book' : 'books'}`}
          </div>
          {showBar && (
            <div className="mt-2 flex gap-1">
              {Array.from({ length: collection.total }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 w-6 rounded-full ${i + 1 === collection.position ? 'bg-primary' : 'bg-elevated-2'}`}
                />
              ))}
            </div>
          )}
        </div>
      </Link>
    </RailCard>
  );
}
