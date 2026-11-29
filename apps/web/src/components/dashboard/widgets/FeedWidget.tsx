import Link from 'next/link';
import {
  BookOpen,
  Bot,
  Check,
  Download,
  FolderInput,
  Import,
  Plus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { Avatar, colorFromSeed } from '@bookkeeprr/ui';
import { relativeTime } from '@/components/dashboard';
import { WidgetEmpty } from './WidgetEmpty';
import { DashCover, SeeAll, WidgetCard, WidgetHead } from './parts';
import type { ActivityFeedItem } from '@/server/db/activity-events';

/** A resolved actor for a feed row (the user, or "system" for job events). */
export type FeedActor = { name: string; avatarUrl: string | null } | null;

type Verb = { v: string; bg: string; fg: string; icon: LucideIcon };

const ON_TYPE = '--color-status-foreground';
const ON_PRIMARY = '--color-primary-foreground';

/** Solid verb pills: status/primary fill with a matching ink. */
const VERB: Record<string, Verb> = {
  finished: { v: 'Finished', bg: '--color-ok', fg: ON_TYPE, icon: Check },
  started: { v: 'Started', bg: '--color-info', fg: ON_TYPE, icon: BookOpen },
  added: { v: 'Added', bg: '--color-primary', fg: ON_PRIMARY, icon: Plus },
  imported: { v: 'Imported', bg: '--color-primary', fg: ON_PRIMARY, icon: Import },
  grabbed: { v: 'Grabbed', bg: '--color-warn', fg: '--color-warn-foreground', icon: Download },
  moved: { v: 'Moved', bg: '--color-primary', fg: ON_PRIMARY, icon: FolderInput },
};

function verbFor(kind: string): Verb {
  return (
    VERB[kind] ?? {
      v: kind.charAt(0).toUpperCase() + kind.slice(1),
      bg: '--color-elevated-2',
      fg: '--color-foreground',
      icon: BookOpen,
    }
  );
}

type Props = {
  items: ActivityFeedItem[];
  /** Resolve each event's userId to a display name + avatar (null = system). */
  actorFor: (userId: number | null) => FeedActor;
  /** True when the household has more than one member. */
  multiMember: boolean;
};

/**
 * Household activity: one row per event - cover, title, a solid verb pill,
 * "by" + the actor's avatar (a bot tile for system/job events) and the
 * relative time. Empty feed shows the no-activity prompt (solo servers get an
 * "Invite members" CTA).
 */
export function FeedWidget({ items, actorFor, multiMember }: Props): React.JSX.Element {
  return (
    <WidgetCard>
      <WidgetHead
        icon={Users}
        title="Household activity"
        action={items.length > 0 ? <SeeAll href="/activity" /> : undefined}
      />
      {items.length === 0 ? (
        <WidgetEmpty
          icon={<Users />}
          title="No recent activity"
          body={
            multiMember
              ? 'When household members read, finish or add titles, it shows up here.'
              : 'When you read, finish or add titles, it shows up here.'
          }
          secondary={multiMember ? undefined : { label: 'Invite members', href: '/settings/users' }}
          minHeight={220}
        />
      ) : (
        <ul className="flex flex-col">
          {items.map((it, i) => {
            const actor = actorFor(it.userId);
            const name = actor?.name ?? 'bookkeeprr';
            const verb = verbFor(it.kind);
            const title = it.seriesTitle ?? 'a title';
            const body = (
              <>
                {it.contentType ? (
                  <DashCover
                    src={it.coverUrl}
                    title={title}
                    contentType={it.contentType as ContentType}
                    className="aspect-[2/3] w-[40px]"
                    rounded="rounded-md"
                  />
                ) : (
                  <span className="aspect-[2/3] w-[40px] rounded-md border border-border bg-elevated-2" />
                )}
                <div className="min-w-0">
                  <div className="truncate text-[14.5px] font-medium text-foreground">{title}</div>
                  <div className="mt-1.5 flex h-5 min-w-0 items-center gap-2">
                    <span
                      data-testid="feed-verb"
                      className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11.5px] font-semibold"
                      style={{ background: `var(${verb.bg})`, color: `var(${verb.fg})` }}
                    >
                      <verb.icon className="size-3" strokeWidth={2.5} aria-hidden />
                      {verb.v}
                    </span>
                    <span className="text-[12.5px] text-muted-foreground">by</span>
                    {actor && it.userId != null ? (
                      // Not a link: other members' profiles are private.
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar
                          email={name}
                          name={name}
                          size={18}
                          avatarUrl={actor.avatarUrl}
                          variant={colorFromSeed(name)}
                        />
                        <span className="truncate text-[13px] text-foreground/80">{name}</span>
                      </span>
                    ) : (
                      <>
                        <span className="grid size-[18px] shrink-0 place-items-center rounded-full border border-border bg-elevated-2">
                          <Bot className="size-2.5 text-muted-foreground" aria-hidden />
                        </span>
                        <span className="truncate text-[13px] text-foreground/80">{name}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="self-start pt-[18px] text-right font-mono text-[12px] whitespace-nowrap text-muted-foreground">
                  {relativeTime(it.createdAt)}
                </span>
              </>
            );
            const cls = `-mx-2 grid min-h-[76px] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-xl px-2 py-2 transition-colors ${
              i ? 'border-t border-border' : ''
            }`;
            // The series link covers the row.
            return (
              <li key={it.id} className="group relative">
                <div className={`${cls} ${it.seriesId != null ? 'group-hover:bg-hover' : ''}`}>
                  {body}
                </div>
                {it.seriesId != null && (
                  <Link
                    href={`/library/${it.seriesId}`}
                    aria-label={title}
                    className="absolute inset-0 -mx-2 rounded-xl"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </WidgetCard>
  );
}
