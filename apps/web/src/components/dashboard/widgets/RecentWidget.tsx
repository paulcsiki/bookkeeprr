import Link from 'next/link';
import { Compass, Library, Plus } from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { relativeTime } from '@/components/dashboard';
import { cn } from '@/lib/utils';
import { WidgetEmpty } from './WidgetEmpty';
import { BTN, DashCover, SeeAll, WidgetCard, WidgetHead } from './parts';
import type { RecentItem } from '../../../app/(app)/dashboard/data';

/**
 * Recently added: a rail of the newest series (cover with a solid type pill,
 * title, author, added time). Empty library is the first-run prompt -
 * Discover, or scan a folder of files you already have.
 */
export function RecentWidget({ items }: { items: RecentItem[] }): React.JSX.Element {
  if (items.length === 0) {
    return (
      <WidgetCard>
        <WidgetHead icon={Plus} title="Recently added" />
        <WidgetEmpty
          variant="primary"
          icon={<Library />}
          title="Your library is empty"
          body="Add series from Discover, or scan a folder of files you already have. Manga, comics, novels, ebooks and audiobooks all live here."
          action={
            <Link href="/discover" className={cn(BTN.base, BTN.sm, BTN.primary)}>
              <Compass className="size-[15px]" aria-hidden /> Discover series
            </Link>
          }
          secondary={{ label: 'Scan a folder', href: '/library/import' }}
          minHeight={240}
        />
      </WidgetCard>
    );
  }
  return (
    <WidgetCard>
      <WidgetHead icon={Plus} title="Recently added" action={<SeeAll href="/library" />} />
      <div className="-mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
        {items.map((it) => (
          <Link
            key={it.seriesId}
            href={`/library/${it.seriesId}`}
            className="group w-[140px] shrink-0 rounded-lg"
            title={it.title}
          >
            <DashCover
              src={it.coverUrl}
              title={it.title}
              contentType={it.contentType}
              className="aspect-[2/3] w-full transition group-hover:-translate-y-0.5"
            >
              <span className="absolute top-1.5 left-1.5">
                <ContentTypePill type={it.contentType} variant="solid" size="xs" />
              </span>
            </DashCover>
            <div className="mt-2 truncate text-[14px] font-medium text-foreground">{it.title}</div>
            {it.author && (
              <div className="mt-0.5 truncate font-mono text-[12px] text-muted-foreground">
                {it.author}
              </div>
            )}
            <div className="font-mono text-[11px] text-muted-foreground">
              {relativeTime(new Date(it.addedAt))}
            </div>
          </Link>
        ))}
      </div>
    </WidgetCard>
  );
}
