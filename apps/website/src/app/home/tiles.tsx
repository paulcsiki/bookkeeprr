import type { LucideIcon } from 'lucide-react';
import { CircleDashed, Clock, Download, Loader2, Search } from 'lucide-react';
import type { Vol } from './demoTime';
export function tileWord(v: Vol): string {
  switch (v.s) {
    case 'searching':
      return 'Searching';
    case 'queued':
      return 'Queued';
    case 'downloading':
      return 'Downloading';
    case 'importing':
      return 'Importing';
    case 'upcoming':
      return 'Not out yet';
    case 'owned':
      return 'On disk';
    default:
      return 'Not on disk';
  }
}

/** Compact state badge: an icon plus at most a short value, so it always fits inside the tile. */
export function TileBadge({
  v,
  size
}: {
  v: Vol;
  size: 'web' | 'phone';
}) {
  const meta: Partial<Record<Vol['s'], {
    bg: string;
    fg: string;
    icon: LucideIcon;
    text?: string;
    spin?: boolean;
  }>> = {
    missing: {
      bg: 'var(--elevated-2)',
      fg: 'var(--foreground)',
      icon: CircleDashed
    },
    searching: {
      bg: 'var(--warn)',
      fg: 'var(--warn-foreground)',
      icon: Search
    },
    queued: {
      bg: 'var(--elevated-2)',
      fg: 'var(--foreground)',
      icon: Clock
    },
    downloading: {
      bg: 'var(--info)',
      fg: 'var(--on-type)',
      icon: Download,
      text: `${v.pct}%`
    },
    importing: {
      bg: 'var(--primary)',
      fg: 'var(--primary-foreground)',
      icon: Loader2,
      spin: true
    },
    upcoming: {
      bg: 'var(--warn)',
      fg: 'var(--warn-foreground)',
      icon: Clock,
      text: 'Jun 27'
    }
  };
  const m = meta[v.s];
  if (!m) return null;
  return <span data-badge data-tile-badge className={`inline-flex max-w-full shrink items-center gap-1 overflow-hidden whitespace-nowrap rounded-full font-mono font-semibold leading-none tnum ${size === 'web' ? 'h-[22px] text-[11px]' : 'h-[20px] text-[10.5px]'} ${m.text ? 'pl-1.5 pr-2' : 'w-[22px] justify-center'}`} style={{
    background: m.bg,
    color: m.fg
  }} title={tileWord(v)}>
      <m.icon className={`size-3 shrink-0 ${m.spin ? 'animate-spin' : ''}`} strokeWidth={2.5} aria-hidden />
      {m.text && <span className="truncate">{m.text}</span>}
    </span>;
}