import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { MiniBook } from '@/components/dashboard';
import type { ContinueItem } from '@/app/(app)/dashboard/data';

/**
 * Continue-reading shelf shown above the library grid: a horizontal rail of
 * in-progress titles with their percent, position label and progress bar.
 * Renders nothing when there is nothing in progress.
 */
export function ContinueShelf({ items }: { items: ContinueItem[] }): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <section className="mb-6" aria-label="Continue reading">
      <div className="mb-3 flex items-center gap-2.5">
        <BookOpen className="size-[15px] text-muted-foreground" aria-hidden />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
          Continue reading
        </span>
        <Link href="/dashboard" className="ml-auto text-[12.5px] font-medium text-primary">
          See all
        </Link>
      </div>
      <div className="flex gap-4 overflow-x-auto pb-1.5">
        {items.map((b) => (
          <div key={b.readableKey} className="shrink-0" style={{ width: 138 }}>
            <MiniBook
              item={{
                title: b.title,
                contentType: b.contentType,
                coverUrl: b.coverUrl,
                sub: b.positionLabel,
              }}
              progress={b.pct}
              href={b.readerHref ?? `/library/${b.seriesId}`}
            />
            <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">{b.pct}%</div>
          </div>
        ))}
      </div>
    </section>
  );
}
