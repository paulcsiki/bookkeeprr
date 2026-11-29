'use client';

/* Live demo: the real web app flow (Library, Add to library, Add & configure, series page, Activity),
   rebuilt from the approved Library / Series detail / Activity designs at a true 1280 x 880 layout and
   scaled into the browser window. Every state is a pure function of one clock, so the demo can play,
   pause, jump to a step and reduce motion without anything reflowing. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Activity as ActivityIcon, ArrowDown, ArrowDownUp, ArrowUpRight, BookOpen, Calendar, Check, CheckCircle2, ChevronDown, ChevronRight, CircleCheck, Clock, Compass, Download, Eye, FileCode2, Filter, FolderTree, Gauge, Home, LayoutGrid, List, Loader2, MoreHorizontal, Pause, Play, Plus, RotateCcw, ScanSearch, Search, Settings, X } from 'lucide-react';
import { useAppVersion } from '../components/VersionProvider';
import { COVERS, STAGE_LIB, versionLabel } from './data';
import { BrowserChrome } from './frames';
import { KF_M, M_H, M_W, MobileScreen } from './DemoMobile';
import { TileBadge, tileWord } from './tiles';
import { MiniCard, Reveal, SectionHead, TypePill, useReducedMotion } from './ui';
import { useInView } from './useInView';
import { APP_H, APP_W, HYD_META, HYD_SEARCH, HYD_VOLS, SERIES_ID, SIZE_MIB, SPEED_MIB, STEPS, T_ACT, T_ADD, T_BACK, T_DIALOG, T_END, T_MENU, T_RESULTS, T_SERIES, T_SHEET, T_TYPE, T_TYPED, TITLE, TYPE_MS, VOLS, pageAt, stepAt, volAt, type Vol } from './demoTime';

/* ------------------------------------------------------------------ design atoms (Series detail / Activity) */

function Btn({
  children,
  variant = 'outline',
  icon: Icon,
  className = '',
  demo,
  onClick
}: {
  children?: ReactNode;
  variant?: 'primary' | 'outline' | 'ghost';
  icon?: LucideIcon;
  className?: string;
  demo?: string;
  onClick?: () => void;
}) {
  const v = variant === 'primary' ? 'bg-primary text-primary-foreground hover:brightness-110' : variant === 'outline' ? 'border border-border bg-[var(--elevated)] text-foreground hover:bg-[var(--hover)]' : 'text-muted-foreground hover:bg-[var(--hover)] hover:text-foreground';
  return <button type="button" data-demo={demo} onClick={onClick} tabIndex={-1} className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3.5 text-[14.5px] font-medium transition ${v} ${className}`}>
      {Icon && <Icon className="size-[15px]" aria-hidden />}
      {children}
    </button>;
}
function SolidBadge({
  bg,
  fg,
  icon: Icon,
  children,
  spin
}: {
  bg: string;
  fg: string;
  icon?: LucideIcon;
  children: ReactNode;
  spin?: boolean;
}) {
  return <span className="inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full pl-1.5 pr-2 font-mono text-[11px] font-semibold leading-none tnum" style={{
    background: bg,
    color: fg
  }}>
      {Icon && <Icon className={`size-3 ${spin ? 'animate-spin' : ''}`} strokeWidth={2.5} aria-hidden />}
      {children}
    </span>;
}
function HChip({
  children,
  icon: Icon
}: {
  children: ReactNode;
  icon?: LucideIcon;
}) {
  return <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-[13px] font-medium text-foreground">
      {Icon && <Icon className="size-3.5 text-muted-foreground" aria-hidden />}
      {children}
    </span>;
}
function AppLogo() {
  return <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary shadow-lg shadow-black/30" aria-hidden>
      <span className="flex flex-col gap-[3.4px]">
        <span className="block h-[3.4px] w-[15px] rounded-full bg-primary-foreground" />
        <span className="block h-[3.4px] w-[15px] rounded-full bg-primary-foreground" />
        <span className="block h-[3.4px] w-[9.5px] rounded-full bg-primary-foreground" />
      </span>
    </span>;
}
const NAV: {
  label: string;
  icon: LucideIcon;
}[] = [{
  label: 'Dashboard',
  icon: Home
}, {
  label: 'Library',
  icon: BookOpen
}, {
  label: 'Discover',
  icon: Compass
}, {
  label: 'Calendar',
  icon: Calendar
}, {
  label: 'Activity',
  icon: ActivityIcon
}, {
  label: 'Settings',
  icon: Settings
}];
const LIB_LINKS = [{
  key: 'manga',
  label: 'Manga',
  n: 61
}, {
  key: 'comic',
  label: 'Comics',
  n: 32
}, {
  key: 'novel',
  label: 'Light novels',
  n: 19
}, {
  key: 'ebook',
  label: 'eBooks',
  n: 24
}, {
  key: 'audio',
  label: 'Audiobooks',
  n: 12
}];

/** Sidebar from the shared app shell design. The download card reflects the live queue. */
function Sidebar({
  active,
  badge,
  dl,
  onActivity
}: {
  active: string;
  badge: number;
  dl: {
    n: number;
    speed: number;
    label: string;
    pct: number;
  };
  onActivity: () => void;
}) {
  const version = versionLabel(useAppVersion());
  return <div className="flex h-full flex-col">
      <div className="flex h-[76px] shrink-0 items-center gap-3 px-6">
        <AppLogo />
        <span className="font-display text-[25px] font-semibold tracking-[-0.03em] text-foreground">
          bookkeep<span className="text-primary">rr</span>
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-4">
        <nav className="mt-2 flex flex-col gap-1" aria-hidden>
          {NAV.map(n => {
          const on = n.label === active;
          return <button key={n.label} type="button" tabIndex={-1} data-demo={n.label === 'Activity' ? 'nav-activity' : undefined} onClick={n.label === 'Activity' ? onActivity : undefined} className={`flex h-11 items-center gap-3.5 rounded-xl px-3.5 text-left text-[15.5px] transition-colors duration-300 ${on ? 'bg-primary font-semibold text-primary-foreground shadow-lg shadow-black/25' : 'font-medium text-muted-foreground'}`}>
                <n.icon className="size-[19px]" aria-hidden />
                <span className="flex-1">{n.label}</span>
                {n.label === 'Activity' && <span className={`min-w-[26px] rounded-full px-2 py-0.5 text-center font-mono text-[11.5px] font-semibold tnum transition-opacity ${badge > 0 ? 'opacity-100' : 'opacity-0'} ${on ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground'}`}>{badge}</span>}
              </button>;
        })}
        </nav>
        <div className="mt-7">
          <div className="mb-2 flex items-center px-3.5">
            <span className="eyebrow">Library</span>
          </div>
          <div className="flex flex-col gap-0.5">
            {LIB_LINKS.map(l => <span key={l.key} className="flex h-9 items-center gap-3 rounded-lg px-3.5 text-[14.5px] text-muted-foreground">
                <span className="size-2.5 rounded-[3px]" style={{
              background: `var(--${l.key})`
            }} />
                <span className="flex-1">{l.label}</span>
                <span className="font-mono text-[12px] tnum">{l.n}</span>
              </span>)}
          </div>
        </div>
        <div className="mt-auto flex flex-col gap-2.5 pt-6">
          <div className="h-[104px] rounded-xl border border-border bg-card p-3.5">
            {dl.n > 0 ? <>
                <div className="flex items-center gap-2 text-[13.5px] font-medium text-foreground">
                  <span className="relative flex size-2">
                    <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{
                  background: 'var(--ok)'
                }} />
                    <span className="relative inline-flex size-2 rounded-full" style={{
                  background: 'var(--ok)'
                }} />
                  </span>
                  {dl.n} downloading
                  <span className="ml-auto font-mono text-[11.5px] text-muted-foreground tnum">{dl.speed.toFixed(1)} MiB/s</span>
                </div>
                <div className="mt-2.5 truncate text-[12.5px] text-muted-foreground">{dl.label}</div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--muted)]">
                    <div className="h-full rounded-full bg-primary" style={{
                  width: `${dl.pct}%`
                }} />
                  </div>
                  <span className="w-8 text-right font-mono text-[11px] text-muted-foreground tnum">{dl.pct}%</span>
                </div>
              </> : <div className="flex h-full items-center gap-2.5">
                <span className="size-2 rounded-full" style={{
              background: 'var(--ok)'
            }} />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-foreground">qBittorrent connected</div>
                  <div className="font-mono text-[11.5px] text-muted-foreground">Idle · queue empty</div>
                </div>
              </div>}
          </div>
          <div className="flex h-12 items-center gap-2.5 rounded-xl border border-border bg-card pl-3.5 pr-1.5">
            <CircleCheck className="size-4 shrink-0" style={{
            color: 'var(--ok)'
          }} aria-hidden />
            <span className="text-[13.5px] font-medium text-foreground">{version}</span>
            <span className="truncate font-mono text-[11.5px] text-muted-foreground">9222b51c</span>
            <span className="ml-auto grid size-9 place-items-center rounded-lg text-muted-foreground">
              <FileCode2 className="size-4" aria-hidden />
            </span>
          </div>
        </div>
      </div>
    </div>;
}
function TopBar({
  crumbs
}: {
  crumbs: string[];
}) {
  return <div className="flex h-[76px] shrink-0 items-center gap-2 border-b border-border bg-[var(--background)] px-6">
      <nav className="flex min-w-0 items-center gap-1.5 text-[14.5px]" aria-hidden>
        <span className="text-muted-foreground">Home</span>
        {crumbs.map((c, i) => <span key={c + i} className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden />
            <span className={i === crumbs.length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground'}>{c}</span>
          </span>)}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <Btn icon={ScanSearch} className="h-10">
          Scan
        </Btn>
        <span className="flex h-10 w-[340px] items-center gap-2 rounded-xl border border-border bg-[var(--elevated)] px-3.5 text-[14.5px] text-muted-foreground">
          <Search className="size-4" aria-hidden />
          Search everything
          <kbd className="ml-auto rounded border border-border bg-card px-1.5 font-mono text-[11px]">⌘K</kbd>
        </span>
        <span className="flex h-11 items-center gap-2.5 rounded-xl pl-1 pr-2.5">
          <span className="grid size-9 place-items-center rounded-full font-display text-[13.5px] font-semibold" style={{
          background: 'var(--novel)',
          color: 'var(--on-type)'
        }}>
            P
          </span>
          <span className="text-[14.5px] font-medium text-foreground">Paul</span>
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </span>
      </div>
    </div>;
}

/* ------------------------------------------------------------------ pages */

function LibraryPage({
  onAdd
}: {
  onAdd: () => void;
}) {
  const items = STAGE_LIB.filter(x => x.title !== TITLE).slice(0, 12);
  const tabs: [string, number, string | null][] = [['All', 148, null], ['Manga', 61, 'manga'], ['Comics', 32, 'comic'], ['Light novels', 19, 'novel'], ['eBooks', 24, 'ebook'], ['Audiobooks', 12, 'audio']];
  return <div className="flex flex-col gap-6 px-8 pt-8">
      <div className="flex items-end gap-6">
        <div>
          <div className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em] text-foreground">Library</div>
          <p className="mt-3 flex items-center gap-x-2 text-[15px] text-muted-foreground">
            <span>
              <span className="font-mono text-foreground">148</span> series
            </span>
            <span className="text-border">/</span>
            <span>
              <span className="font-mono text-foreground">121</span> monitored
            </span>
            <span className="text-border">/</span>
            <span>
              <span className="font-mono text-foreground">12</span> groups
            </span>
            <span className="text-border">/</span>
            <span>
              <span className="font-mono text-foreground">24.9 GB</span> on disk
            </span>
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Btn icon={FolderTree} className="h-10">
            Rename all
          </Btn>
          <Btn variant="primary" icon={Plus} className="h-10" demo="add-series" onClick={onAdd}>
            Add series
          </Btn>
        </div>
      </div>
      <div className="-mx-8 border-b border-border px-8 py-3">
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden py-1">
            {tabs.map(([l, n, k], i) => <span key={l} className={`flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-[14px] font-medium ${i === 0 ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}>
                {k && <span className="size-2.5 rounded-[3px]" style={{
              background: `var(--${k})`
            }} />}
                {l}
                <span className={`font-mono text-[12px] tnum ${i === 0 ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{n}</span>
              </span>)}
          </div>
          <span className="flex h-10 w-[200px] shrink-0 items-center gap-2 rounded-xl border border-border bg-[var(--elevated)] px-3 text-[14.5px] text-muted-foreground/70">
            <Search className="size-4" aria-hidden /> Filter this library
          </span>
          <Btn icon={Filter} className="h-10 w-10 !px-0" />
          <Btn icon={ArrowDownUp} className="h-10">
            Recent
          </Btn>
          <span className="flex h-10 rounded-xl border border-border bg-[var(--sunken)] p-[3px]">
            <span className="grid w-9 place-items-center rounded-[9px] bg-primary text-primary-foreground">
              <LayoutGrid className="size-4" />
            </span>
            <span className="grid w-9 place-items-center rounded-[9px] text-muted-foreground">
              <List className="size-4" />
            </span>
          </span>
        </div>
      </div>
      <div className="grid grid-cols-6 gap-x-6 gap-y-7">
        {items.map(x => <MiniCard key={x.title} title={x.title} cover={x.cover} state={x.state} line={x.line} fresh={x.fresh} type={x.type} />)}
      </div>
    </div>;
}
function VolumeTile({
  v
}: {
  v: Vol;
}) {
  const cover = v.s === 'owned' || v.s === 'downloading' || v.s === 'importing';
  return <div className="min-w-0">
      <div data-tile className="relative aspect-[2/3] w-full">
        {v.s === 'skeleton' ? <div className="skel h-full w-full !rounded-xl" /> : cover ? <img src={COVERS.vinland} alt="" className={`h-full w-full rounded-xl object-cover shadow-lg shadow-black/25 transition-opacity duration-500 ${v.s === 'downloading' ? 'opacity-60' : v.s === 'importing' ? 'opacity-80' : 'opacity-100'}`} draggable={false} /> : <div className={`grid h-full w-full place-items-center rounded-xl border-2 border-dashed bg-[var(--sunken)] transition-colors duration-300 ${v.s === 'searching' ? 'border-[var(--warn)]' : 'border-border'}`}>
            <div className="w-full px-1 text-center">
              <div className="font-display text-[28px] font-semibold leading-none text-muted-foreground/50 tnum">{v.n}</div>
              <div className="mt-2 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{tileWord(v)}</div>
            </div>
          </div>}
        <span className="absolute inset-x-1.5 bottom-1.5 flex justify-start overflow-hidden">
          <TileBadge v={v} size="web" />
        </span>
      </div>
      <div className="mt-2 flex h-5 items-baseline gap-2">
        <span className="truncate text-[13px] font-medium text-foreground">Volume {v.n}</span>
      </div>
      <div className="h-4 truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{v.s === 'downloading' || v.s === 'importing' || v.s === 'owned' ? tileWord(v) : ''}</div>
    </div>;
}
function SeriesPage({
  t,
  vols
}: {
  t: number;
  vols: Vol[];
}) {
  const st = t - T_SERIES;
  const hyd = st < HYD_META ? 'Fetching metadata…' : st < HYD_VOLS ? 'Fetching volumes…' : st < HYD_SEARCH ? 'Searching releases…' : null;
  const owned = vols.filter(v => v.s === 'owned').length;
  const ready = st >= HYD_VOLS;
  const tabs = ['Overview', 'Volumes', 'Chapters', 'Settings'];
  return <div className="flex flex-col gap-6 px-8 pt-6">
      <section className="relative h-[262px] rounded-3xl border border-border bg-card">
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden>
          <img src={COVERS.vinland} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-3xl" />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--card)]/30 via-[var(--card)]/80 to-[var(--card)]" />
        </div>
        <div className="relative flex h-full gap-7 p-6">
          <img src={COVERS.vinland} alt="" className="aspect-[2/3] h-full rounded-2xl object-cover shadow-2xl shadow-black/50" draggable={false} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-6 items-center gap-2">
              <TypePill type="manga" />
              <span className="font-mono text-[12px] uppercase tracking-[0.12em] text-muted-foreground">{ready ? `${VOLS} volumes` : 'Volumes'}</span>
              <span className={`inline-flex h-6 items-center gap-1.5 rounded-full bg-primary px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-primary-foreground transition-opacity ${hyd ? 'opacity-100' : 'opacity-0'}`}>
                <Loader2 className="size-3 animate-spin" aria-hidden /> {hyd ?? 'Up to date'}
              </span>
            </div>
            <div className="mt-3 font-display text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-foreground">{TITLE}</div>
            <div className="mt-2 text-[15px] text-muted-foreground">Vinrando Saga · ヴィンランド・サガ</div>
            <div className="mt-1 text-[15px] text-foreground/85">Makoto Yukimura</div>
            <div className="mt-4 flex items-center gap-2">
              <HChip icon={Eye}>Monitoring: all</HChip>
              <HChip icon={CheckCircle2}>
                <span className="font-mono tnum">
                  {owned} / {VOLS}
                </span>
                volumes on disk
              </HChip>
              <span className="font-mono text-[12.5px] text-muted-foreground">CBZ, English · /media/comics</span>
            </div>
            <div className="mt-auto flex items-center gap-2">
              <span className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-[var(--elevated)] px-4 text-[14px] font-medium text-foreground">
                <Search className="size-4" aria-hidden /> Search releases
              </span>
              <span className="grid size-11 place-items-center rounded-xl border border-border bg-[var(--elevated)] text-muted-foreground">
                <MoreHorizontal className="size-5" aria-hidden />
              </span>
            </div>
          </div>
        </div>
      </section>
      <div>
        <div className="mb-5 flex gap-1 border-b border-border">
          {tabs.map((l, i) => <span key={l} data-demo={i === 1 ? 'tab-volumes' : undefined} className={`relative -mb-px flex h-12 items-center px-4 text-[15px] font-medium ${i === 1 ? 'text-foreground' : 'text-muted-foreground'}`}>
              {l}
              {i === 1 && <span className="ml-2 rounded-full bg-primary px-1.5 py-px font-mono text-[11.5px] text-primary-foreground tnum">{VOLS}</span>}
              {i === 1 && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
            </span>)}
        </div>
        <div className="mb-5 flex h-9 items-center gap-3">
          <span className="inline-flex rounded-[10px] border border-border bg-[var(--sunken)] p-[3px]">
            {[`All ${VOLS}`, `On disk ${owned}`, `Not on disk ${VOLS - owned}`].map((l, i) => <span key={i} data-demo={i === 1 ? 'filter-ondisk' : undefined} className={`flex h-7 items-center rounded-[7px] px-3 text-[14px] font-medium tnum ${i === 0 ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}>
                {l}
              </span>)}
          </span>
          <span className={`inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-[var(--elevated)] px-3 text-[14px] font-medium text-foreground transition-opacity ${ready && owned < VOLS - 1 ? 'opacity-100' : 'opacity-0'}`}>
            <Search className="size-[15px]" aria-hidden /> Find all missing
          </span>
        </div>
        <div className="grid grid-cols-9 gap-x-4 gap-y-5">
          {vols.map(v => <VolumeTile key={v.n} v={v} />)}
        </div>
      </div>
    </div>;
}
const Q_META = {
  queued: {
    label: 'Queued',
    bg: 'var(--elevated-2)',
    fg: 'var(--foreground)',
    icon: Clock,
    bar: 'var(--muted-foreground)'
  },
  downloading: {
    label: 'Downloading',
    bg: 'var(--info)',
    fg: 'var(--on-type)',
    icon: Download,
    bar: 'var(--info)'
  },
  importing: {
    label: 'Importing',
    bg: 'var(--primary)',
    fg: 'var(--primary-foreground)',
    icon: Loader2,
    bar: 'var(--primary)'
  },
  owned: {
    label: 'Completed',
    bg: 'var(--ok)',
    fg: 'var(--on-type)',
    icon: Check,
    bar: 'var(--ok)'
  }
} as const;
function ActivityPage({
  vols,
  onBack
}: {
  vols: Vol[];
  onBack: () => void;
}) {
  const grabbed = vols.filter(v => v.s === 'queued' || v.s === 'downloading' || v.s === 'importing' || v.s === 'owned');
  const active = grabbed.filter(v => v.s === 'downloading' || v.s === 'importing');
  const queued = grabbed.filter(v => v.s === 'queued');
  const done = grabbed.filter(v => v.s === 'owned');
  const order = [...active, ...queued, ...done.slice().reverse()].slice(0, 4);
  const speed = active.filter(v => v.s === 'downloading').reduce((a, v) => a + SPEED_MIB(v.n), 0);
  const left = active.reduce((a, v) => a + SIZE_MIB(v.n) * (100 - v.pct) / 100, 0) + queued.reduce((a, v) => a + SIZE_MIB(v.n), 0);
  const eta = speed > 0 ? Math.max(1, Math.round(left / speed)) : 0;
  const tabs: [string, number][] = [['All', grabbed.length], ['Active', active.length + queued.length], ['Done', done.length], ['Failed', 0]];
  return <div className="flex flex-col gap-5 px-8 pt-8">
      <div>
        <div className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em] text-foreground">Activity</div>
        <p className="mt-3 text-[15px] text-muted-foreground tnum">
          <span className="font-mono text-foreground">{active.length}</span> active · <span className="font-mono text-foreground">{queued.length}</span> queued
        </p>
      </div>
      <section data-demo="speed-strip" className="grid h-[112px] grid-cols-4 gap-4 rounded-2xl border border-border bg-card p-5">
        {([['Speed', `${speed.toFixed(1)} MiB/s`, true], ['Progress', `${done.length} / ${grabbed.length}`, false], ['ETA', eta ? `~${eta}s` : 'Idle', false], ['Queue', `${queued.length}`, false]] as const).map(([k, v, arrow]) => <div key={k}>
            <div className="eyebrow flex items-center gap-1 !text-[10.5px]">
              {k}
              {arrow && <ArrowDown className="size-3" aria-hidden />}
            </div>
            <div className="mt-2 font-display text-[28px] font-semibold leading-none text-foreground tnum">{v}</div>
            {k === 'Speed' && <div className="mt-2 flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground">
                <span className="size-2 rounded-full" style={{
            background: 'var(--ok)'
          }} /> qBittorrent connected
              </div>}
          </div>)}
      </section>
      <div className="flex gap-1 border-b border-border">
        {tabs.map(([l, n], i) => <span key={l} className={`relative -mb-px flex h-11 items-center gap-2 px-4 text-[15px] font-medium ${i === 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
            {l}
            <span className={`min-w-[22px] rounded-full px-1.5 py-px text-center font-mono text-[11.5px] tnum ${i === 0 ? 'bg-primary text-primary-foreground' : 'bg-[var(--elevated-2)] text-muted-foreground'}`}>{n}</span>
            {i === 0 && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
          </span>)}
      </div>
      <ul className="flex flex-col gap-3">
        {[0, 1, 2, 3].map(slot => {
        const v = order[slot];
        if (!v) return <li key={slot} data-activity-row className="h-[112px] rounded-2xl border border-dashed border-border" aria-hidden />;
        const m = Q_META[v.s as keyof typeof Q_META];
        const size = SIZE_MIB(v.n);
        const sp = SPEED_MIB(v.n);
        const rem = Math.max(1, Math.round((100 - v.pct) * size / 100 / sp));
        return <li key={slot} data-activity-row className="grid h-[112px] grid-cols-[56px_minmax(0,1fr)_auto] gap-4 rounded-2xl border border-border bg-card p-4">
              <img src={COVERS.vinland} alt="" className="aspect-[2/3] w-full rounded-lg object-cover" draggable={false} />
              <div className="min-w-0">
                <div className="flex h-6 items-center gap-2">
                  <button type="button" tabIndex={-1} data-demo={slot === 0 ? 'row-title' : undefined} onClick={onBack} className="truncate text-[15.5px] font-semibold text-foreground hover:underline">
                    {TITLE}
                  </button>
                  <TypePill type="manga" size="xs" />
                  <SolidBadge bg={m.bg} fg={m.fg} icon={m.icon} spin={v.s === 'importing'}>
                    {m.label}
                  </SolidBadge>
                </div>
                <div className="mt-0.5 truncate font-mono text-[12px] text-muted-foreground">
                  {TITLE} Vol {v.n} (Digital) · Nyaa
                </div>
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--muted)]">
                    <div className={`h-full rounded-full ${v.s === 'importing' ? 'animate-pulse' : ''}`} style={{
                  width: `${v.pct}%`,
                  background: m.bar
                }} />
                  </div>
                  <span className="w-10 text-right font-mono text-[12.5px] font-semibold text-foreground tnum">{v.pct}%</span>
                </div>
                <div className="mt-1.5 flex h-4 items-center gap-4 font-mono text-[12px] text-muted-foreground tnum">
                  <span>
                    {Math.round(size * v.pct / 100)} / {size} MiB
                  </span>
                  {v.s === 'downloading' && <span className="inline-flex items-center gap-1">
                      <Gauge className="size-3.5" aria-hidden /> {sp.toFixed(1)} MiB/s
                    </span>}
                  {v.s === 'downloading' && <span className="inline-flex items-center gap-1">
                      <Clock className="size-3.5" aria-hidden /> ETA {rem}s
                    </span>}
                  {v.s === 'importing' && <span>Moving to /media/comics</span>}
                  {v.s === 'queued' && <span>Waiting for a slot</span>}
                  {v.s === 'owned' && <span>Imported</span>}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="grid size-8 place-items-center rounded-lg text-muted-foreground">
                  <ArrowUpRight className="size-4" aria-hidden />
                </span>
              </div>
            </li>;
      })}
      </ul>
    </div>;
}

/* ------------------------------------------------------------------ overlays */

function AddDialog({
  t,
  onCaret,
  onConfigure,
  onAdd
}: {
  t: number;
  onCaret: () => void;
  onConfigure: () => void;
  onAdd: () => void;
}) {
  const typed = t < T_TYPE ? '' : TITLE.slice(0, Math.min(TITLE.length, Math.floor((t - T_TYPE) / TYPE_MS) + 1));
  const loading = t >= T_TYPED && t < T_RESULTS;
  const show = t >= T_RESULTS;
  const menu = t >= T_MENU;
  const results = [{
    src: 'AniList',
    meta: 'Makoto Yukimura · 2005 · AniList'
  }, {
    src: 'MangaDex',
    meta: 'Makoto Yukimura · 2005 · MangaDex'
  }];
  return <div className="absolute inset-0 z-20 grid place-items-center bg-black/50 fade-in">
      <div className="flex h-[600px] w-[680px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-start gap-3 border-b border-border px-5 pb-4 pt-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--elevated-2)] text-primary">
            <Search className="size-4" strokeWidth={2.2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[18px] font-semibold leading-tight text-foreground">Add to library</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Search AniList, MangaDex, ComicVine, OpenLibrary or Audnex in one go.</p>
          </div>
          <X className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <div className="px-5 pt-4">
          <div data-demo="search-input" className={`flex h-11 items-center gap-3 rounded-xl border bg-[var(--background)] px-3.5 ${t >= T_TYPE - 100 ? 'border-primary' : 'border-border'}`}>
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className={`min-w-0 flex-1 text-[15px] ${typed ? 'text-foreground' : 'text-muted-foreground'}`}>
              {typed || 'Search by title…'}
              {t >= T_TYPE - 100 && t < T_RESULTS && <span className="ml-px inline-block h-4 w-px animate-pulse bg-foreground align-middle" />}
            </span>
            <span className={`shrink-0 font-mono text-[11px] text-muted-foreground transition-opacity ${show ? 'opacity-100' : 'opacity-0'}`}>2 results · 212ms</span>
          </div>
        </div>
        <div className="flex h-[52px] items-center gap-1.5 px-5">
          {[['All', show ? 2 : 0, null], ['Manga', show ? 2 : 0, 'manga'], ['Comics', 0, 'comic'], ['Light novels', 0, 'novel'], ['eBooks', 0, 'ebook'], ['Audiobooks', 0, 'audio']].map(([l, n, k], i) => <span key={l as string} className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium ${i === 0 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
              {k && <span className="size-2 rounded-[2px]" style={{
            background: `var(--${k})`
          }} />}
              {l as string}
              <span className="font-mono text-[11px] opacity-80 tnum">{n as number}</span>
            </span>)}
        </div>
        <div className="relative min-h-0 flex-1 px-5">
          {!show && !loading && <div className="grid h-full place-items-center text-center">
              <div>
                <div className="mx-auto mb-3 grid size-10 place-items-center rounded-full bg-[var(--muted)] text-muted-foreground">
                  <Search className="size-4" aria-hidden />
                </div>
                <p className="text-[14px] font-medium text-foreground">Find something to add</p>
                <p className="mt-1 text-[13px] text-muted-foreground">Type a title to search every provider.</p>
              </div>
            </div>}
          {loading && <div className="flex h-full flex-col items-center justify-center gap-3">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
              <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-muted-foreground">Searching</span>
            </div>}
          {show && <ul className="flex flex-col gap-2 py-1">
              {results.map((r, i) => <li key={r.src} className={`relative flex h-[94px] items-center gap-3 rounded-xl border bg-[var(--background)] p-2.5 fade-in ${i === 0 ? 'z-10 border-primary' : 'border-border'}`} style={{
            animationDelay: `${i * 70}ms`
          }}>
                  <img src={COVERS.vinland} alt="" className="h-[72px] w-[52px] shrink-0 rounded-md object-cover" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-display text-[15px] font-semibold text-foreground">{TITLE}</span>
                      <TypePill type="manga" size="xs" />
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{r.meta}</div>
                    <div className="mt-1 font-mono text-[10.5px] text-muted-foreground/70">source: {r.src}</div>
                  </div>
                  <div className="relative flex shrink-0">
                    <button type="button" tabIndex={-1} onClick={onAdd} className="h-8 rounded-l-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground">
                      Add
                    </button>
                    <button type="button" tabIndex={-1} data-demo={i === 0 ? 'split-caret' : undefined} onClick={onCaret} className="grid h-8 w-7 place-items-center rounded-r-lg border-l border-[color-mix(in_oklab,var(--primary-foreground)_30%,transparent)] bg-primary text-primary-foreground">
                      <ChevronDown className="size-3.5" aria-hidden />
                    </button>
                    {i === 0 && menu && <div className="sheet-in absolute right-0 top-9 z-10 w-[190px] rounded-xl border border-border bg-[var(--popover)] p-1.5 shadow-2xl">
                        <button type="button" tabIndex={-1} onClick={onAdd} className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] text-foreground">
                          <Plus className="size-4 text-muted-foreground" aria-hidden /> Add to library
                        </button>
                        <button type="button" tabIndex={-1} data-demo="menu-configure" onClick={onConfigure} className={`flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] text-foreground ${t >= T_SHEET - 650 ? 'bg-[var(--hover)]' : ''}`}>
                          <Settings className="size-4 text-muted-foreground" aria-hidden /> Add &amp; configure
                        </button>
                      </div>}
                  </div>
                </li>)}
            </ul>}
        </div>
        <div className="flex items-center gap-3 border-t border-border px-5 pt-3.5">
          <span className="shrink-0 text-[12.5px] font-medium text-foreground">Add into</span>
          <span className="flex h-9 w-[230px] items-center justify-between rounded-lg border border-border bg-[var(--background)] px-3 text-[13px] text-foreground">
            Library root <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          </span>
          <span className="min-w-0 truncate font-mono text-[10.5px] text-muted-foreground/70">defaults to Library root · applies to quick add and Add &amp; configure</span>
        </div>
        <div className="flex items-center justify-end px-5 py-3">
          <Btn variant="ghost" className="h-8 text-[14px]">
            Cancel
          </Btn>
        </div>
      </div>
    </div>;
}
function ConfigureSheet({
  t,
  onAdd
}: {
  t: number;
  onAdd: () => void;
}) {
  const field = (label: string, value: ReactNode, demo?: string, mono = false) => <div className="space-y-2">
      <div className="text-[14px] font-medium text-foreground">{label}</div>
      <div data-demo={demo} className={`flex h-10 items-center justify-between rounded-md border border-border bg-[var(--background)] px-3 text-[14px] text-foreground ${mono ? 'font-mono text-[13px]' : ''}`}>
        {value}
        {!mono && <ChevronDown className="size-4 text-muted-foreground" aria-hidden />}
      </div>
    </div>;
  const pressed = t >= T_ADD - 120 && t < T_ADD + 200;
  return <div className="absolute inset-0 z-20 flex justify-end bg-black/50 fade-in">
      <div className="sheet-in relative h-full w-[440px] border-l border-border bg-[var(--card)] p-6 shadow-2xl">
        <X className="absolute right-4 top-4 size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-[18px] font-semibold text-foreground">Add {TITLE}</h2>
        <div className="mt-4 space-y-4">
          {field('Root path', '/media/comics', undefined, true)}
          {field('Monitoring', 'All', 'sheet-monitoring')}
          {field('Granularity', 'Volume')}
          {field('Quality profile', 'CBZ, English')}
          <button type="button" tabIndex={-1} data-demo="sheet-add" onClick={onAdd} className={`h-10 rounded-md bg-primary px-4 text-[14px] font-medium text-primary-foreground transition ${pressed ? 'scale-95 brightness-110' : ''}`}>
            Add
          </button>
        </div>
      </div>
    </div>;
}

/* ------------------------------------------------------------------ cursor */

const M_S = 0.74;
export type Key = {
  at: number;
  target: string;
  click?: boolean;
};
const KF: Key[] = [{
  at: 0,
  target: 'center'
}, {
  at: T_DIALOG,
  target: 'add-series',
  click: true
}, {
  at: T_TYPE - 100,
  target: 'search-input',
  click: true
}, {
  at: T_MENU,
  target: 'split-caret',
  click: true
}, {
  at: T_SHEET,
  target: 'menu-configure',
  click: true
}, {
  at: 7700,
  target: 'sheet-monitoring'
}, {
  at: T_ADD,
  target: 'sheet-add',
  click: true
}, {
  at: T_SERIES,
  target: 'toast-view',
  click: true
}, {
  at: 13500,
  target: 'tab-volumes'
}, {
  at: T_ACT,
  target: 'nav-activity',
  click: true
}, {
  at: 22500,
  target: 'speed-strip'
}, {
  at: T_BACK,
  target: 'row-title',
  click: true
}, {
  at: 33000,
  target: 'filter-ondisk'
}];
const GLIDE = 700;
export function Cursor({
  t,
  root,
  scale,
  kf = KF,
  w = APP_W,
  h = APP_H,
  touch = false
}: {
  t: number;
  root: RefObject<HTMLDivElement | null>;
  scale: number;
  kf?: Key[];
  w?: number;
  h?: number;
  touch?: boolean;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const cache = useRef<Record<string, [number, number]>>({});
  useLayoutEffect(() => {
    const r = root.current;
    const c = el.current;
    if (!r || !c) return;
    const base = r.getBoundingClientRect();
    const pos = (name: string): [number, number] => {
      if (name === 'center') return [w * 0.62, h * 0.55];
      const node = r.querySelector(`[data-demo="${name}"]`);
      if (node) {
        const b = node.getBoundingClientRect();
        cache.current[name] = [(b.left + b.width / 2 - base.left) / scale, (b.top + b.height / 2 - base.top) / scale];
      }
      return cache.current[name] ?? [w * 0.62, h * 0.55];
    };
    let i = 0;
    while (i < kf.length - 1 && (kf[i + 1]?.at ?? Infinity) <= t) i++;
    const cur = kf[i];
    if (!cur) return;
    const next = kf[i + 1];
    let [x, y] = pos(cur.target);
    if (next) {
      const start = Math.max(cur.at + 250, next.at - GLIDE);
      const p = Math.min(1, Math.max(0, (t - start) / (next.at - start)));
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      const [nx, ny] = pos(next.target);
      x += (nx - x) * e;
      y += (ny - y) * e;
    }
    const clicking = kf.some(k => k.click && t >= k.at - 80 && t < k.at + 380);
    c.style.transform = `translate(${x}px, ${y}px) scale(${clicking ? 0.86 : 1})`;
    const ring = c.querySelector<HTMLElement>('[data-ring]');
    const last = [...kf].reverse().find(k => k.click && t >= k.at && t < k.at + 520);
    if (ring) {
      const q = last ? (t - last.at) / 520 : 1;
      ring.style.opacity = last ? String(0.7 * (1 - q)) : '0';
      ring.style.transform = `translate(-50%, -50%) scale(${0.4 + q * 1.6})`;
    }
  });
  return <div ref={el} className="pointer-events-none absolute left-0 top-0 z-50" style={{
    transition: 'transform 90ms linear'
  }} aria-hidden>
      <span data-ring className="absolute left-0 top-0 size-12 rounded-full border-2 border-primary" style={{
      opacity: 0
    }} />
      {touch ? <span className="absolute left-0 top-0 size-11 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--foreground)] bg-[color-mix(in_oklab,var(--foreground)_28%,transparent)] shadow-lg" /> : <svg width="26" height="26" viewBox="0 0 24 24" className="drop-shadow-[0_2px_4px_oklch(0_0_0/0.5)]" style={{
      transform: 'translate(-3px, -2px)'
    }}>
          <path d="M4 2.5 L4 19 L8.6 14.8 L11.6 21.5 L14.4 20.3 L11.4 13.7 L17.6 13.4 Z" fill="var(--foreground)" stroke="var(--background)" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>}
    </div>;
}

/* ------------------------------------------------------------------ section */


function useFitScale(natural: number, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.9);
  // Re-observe whenever the web stage is mounted again after the phone layout.
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setScale(e.contentRect.width / natural);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [natural, enabled]);
  return [ref, scale] as const;
}

/** False while the tab is in the background, so the demo clock stops there too. */
function usePageVisible() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const h = () => setVisible(document.visibilityState !== 'hidden');
    h();
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, []);
  return visible;
}
export function Demo() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);
  // One wrapper around both layouts, so the observer survives the 700px switch.
  const viewRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(viewRef, {
    margin: '0px'
  });
  const visible = usePageVisible();
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 699px)');
    const h = () => setNarrow(mq.matches);
    h();
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  const [fitRef, scale] = useFitScale(APP_W, !narrow);
  const appRef = useRef<HTMLDivElement | null>(null);
  const mRef = useRef<HTMLDivElement | null>(null);
  // The clock lives here, above both layouts, so switching web and phone never resets it.
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const tRef = useRef(0);
  const jump = (ms: number) => {
    tRef.current = ms;
    setT(ms);
  };
  // Reduced motion shows the end state instead of playing.
  const play = () => {
    if (reducedRef.current) {
      setPlaying(false);
      jump(T_END);
      return;
    }
    jump(0);
    setPlaying(true);
  };
  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  });
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      jump(T_END);
    }
  }, [reduced]);
  useEffect(() => {
    const h = () => playRef.current();
    window.addEventListener('bk-demo-play', h);
    return () => window.removeEventListener('bk-demo-play', h);
  }, []);
  const ticking = playing && inView && visible && !reduced && t < T_END;
  useEffect(() => {
    if (!ticking) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      tRef.current = Math.min(T_END, tRef.current + Math.min(200, now - last));
      last = now;
      setT(tRef.current);
    }, 66);
    return () => window.clearInterval(id);
  }, [ticking]);
  const page = pageAt(t);
  const step = stepAt(t);
  const vols = Array.from({
    length: VOLS
  }, (_, i) => volAt(i, t));
  const active = vols.filter(v => v.s === 'downloading' || v.s === 'importing');
  const dl = active.find(v => v.s === 'downloading');
  const sideDl = {
    n: vols.filter(v => v.s === 'downloading').length,
    speed: vols.filter(v => v.s === 'downloading').reduce((a, v) => a + SPEED_MIB(v.n), 0),
    label: dl ? `${TITLE} Vol ${dl.n}` : '',
    pct: dl?.pct ?? 0
  };
  const ended = t >= T_END;
  const dialog = t >= T_DIALOG && t < T_SHEET;
  const sheet = t >= T_SHEET && t < T_ADD;
  const toast = t >= T_ADD && t < T_SERIES + 450;
  const url = page === 'library' ? 'bookkeeprr.local:3000/library' : page === 'activity' ? 'bookkeeprr.local:3000/activity' : `bookkeeprr.local:3000/library/${SERIES_ID}`;
  const crumbs = page === 'library' ? ['Library'] : page === 'activity' ? ['Activity'] : ['Library', TITLE];
  const owned = vols.filter(v => v.s === 'owned').length;
  const stepLabel = STEPS.find(s => s.key === step)?.label ?? '';
  const mainLabel = ended ? 'Play again' : playing ? 'Pause' : t > 0 ? 'Resume' : 'Play demo';
  const onMain = () => {
    if (ended || reduced) play();
    else setPlaying(p => !p);
  };
  return <section id="demo" className="scroll-mt-16 pb-20 pt-6 lg:pb-28" aria-labelledby="demo-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHead eyebrow="Live demo" title={<span id="demo-title">Try it: add a series and watch the volumes arrive.</span>} />
          <Reveal delay={120}>
            <div className="flex items-center gap-2">
              {reduced ? <button type="button" disabled aria-label="Animation off (reduced motion)" className="inline-flex h-10 w-[148px] items-center justify-center rounded-full border border-border bg-[var(--elevated)] px-4 text-[14px] font-medium text-muted-foreground">
                  Animation off
                </button> : <button type="button" onClick={onMain} className="inline-flex h-10 w-[148px] items-center justify-center gap-2 rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition hover:brightness-110">
                  {playing && !ended ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                  {mainLabel}
                </button>}
              {!reduced && <button type="button" onClick={play} className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-[var(--elevated)] px-4 text-[14px] font-medium text-foreground transition hover:bg-[var(--elevated-2)]">
                <RotateCcw className="size-4" aria-hidden /> Restart
              </button>}
            </div>
          </Reveal>
        </div>

        <Reveal delay={80} className="mt-8">
          <ol data-demo-steps className="flex flex-wrap items-center gap-x-2 gap-y-2" aria-label="Demo steps">
            {STEPS.map((s, i) => {
            const idx = STEPS.findIndex(x => x.key === step);
            const on = s.key === step;
            const done = i < idx;
            return <li key={s.key} className="flex items-center gap-2">
                  {i > 0 && <span className={`hidden h-px w-5 sm:block sm:w-10 ${i <= idx ? 'bg-primary' : 'bg-[var(--border)]'}`} aria-hidden />}
                  <button type="button" aria-current={on ? 'step' : undefined} onClick={() => jump(s.at + (s.key === 'search' ? 0 : 1))} className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px] font-medium transition ${on ? 'border-primary bg-[var(--elevated-2)] text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                    <span className={`grid size-4 place-items-center rounded-full ${on || done ? 'bg-primary text-primary-foreground' : 'border border-border'}`}>{done ? <Check className="size-2.5" strokeWidth={4} aria-hidden /> : on ? <span className="size-1.5 rounded-full bg-[var(--primary-foreground)]" /> : null}</span>
                    {s.label}
                  </button>
                </li>;
          })}
          </ol>
        </Reveal>

        <Reveal delay={120} className="mt-5">
          <div ref={viewRef}>
            {narrow ? <div className="flex justify-center">
                <div data-demo-app className="relative" style={{
              width: M_W * M_S + 20,
              height: M_H * M_S + 20,
              padding: 10,
              borderRadius: 52,
              background: 'var(--device-body)',
              boxShadow: 'inset 0 0 0 1.5px var(--device-edge), 0 0 0 1px var(--device-ring), var(--shadow-deep)'
            }}>
                  <span className="absolute -left-[3px] top-[110px] h-[26px] w-[3px] rounded-sm" style={{
                background: 'linear-gradient(90deg, var(--device-edge), var(--device-body))'
              }} aria-hidden />
                  <span className="absolute -left-[3px] top-[156px] h-[52px] w-[3px] rounded-sm" style={{
                background: 'linear-gradient(90deg, var(--device-edge), var(--device-body))'
              }} aria-hidden />
                  <span className="absolute -left-[3px] top-[218px] h-[52px] w-[3px] rounded-sm" style={{
                background: 'linear-gradient(90deg, var(--device-edge), var(--device-body))'
              }} aria-hidden />
                  <span className="absolute -right-[3px] top-[180px] h-[84px] w-[3px] rounded-sm" style={{
                background: 'linear-gradient(270deg, var(--device-edge), var(--device-body))'
              }} aria-hidden />
                  <div className="relative h-full w-full overflow-hidden rounded-[42px] bg-[var(--background)]" role="img" aria-label={`bookkeeprr iPhone app demo, ${stepLabel} step`}>
                    <div ref={mRef} className="absolute left-0 top-0 origin-top-left" style={{
                  width: M_W,
                  height: M_H,
                  transform: `scale(${M_S})`
                }}>
                      <MobileScreen t={t} vols={vols} />
                      {!reduced && <Cursor t={t} root={mRef} scale={M_S} kf={KF_M} w={M_W} h={M_H} touch />}
                    </div>
                  </div>
                </div>
              </div> : <BrowserChrome url={url} title={page === 'activity' ? 'Activity · bookkeeprr' : page === 'series' ? `${TITLE} · bookkeeprr` : 'Library · bookkeeprr'}>
                <div ref={fitRef} data-demo-app className="relative w-full overflow-hidden" style={{
              height: APP_H * scale
            }} role="img" aria-label={`bookkeeprr web app demo, ${stepLabel} step${page === 'series' ? `, ${owned} of ${VOLS} volumes on disk` : ''}`}>
                  <div ref={appRef} className="absolute left-0 top-0 origin-top-left" style={{
                width: APP_W,
                height: APP_H,
                transform: `scale(${scale})`
              }}>
                    <div className="flex h-full w-full bg-[var(--background)] text-foreground">
                      <aside className="h-full w-[264px] shrink-0 border-r border-border bg-[var(--sunken)]">
                        <Sidebar active={page === 'activity' ? 'Activity' : 'Library'} badge={active.length} dl={sideDl} onActivity={() => jump(T_ACT + 1)} />
                      </aside>
                      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
                        <TopBar crumbs={crumbs} />
                        <div key={page} className="min-h-0 flex-1 overflow-hidden fade-in">
                          {page === 'library' && <LibraryPage onAdd={() => jump(T_DIALOG + 1)} />}
                          {page === 'series' && <SeriesPage t={t} vols={vols} />}
                          {page === 'activity' && <ActivityPage vols={vols} onBack={() => jump(T_BACK + 1)} />}
                        </div>
                        {dialog && <AddDialog t={t} onCaret={() => jump(T_MENU + 1)} onConfigure={() => jump(T_SHEET + 1)} onAdd={() => jump(T_SHEET + 1)} />}
                        {sheet && <ConfigureSheet t={t} onAdd={() => jump(T_ADD + 1)} />}
                        {toast && <div role="status" className="toast-in absolute bottom-6 left-1/2 z-30 flex w-[440px] -translate-x-1/2 items-center gap-3 rounded-xl border border-border bg-[var(--popover)] p-3 pl-3.5 shadow-2xl">
                            <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{
                          background: 'var(--ok)',
                          color: 'var(--on-type)'
                        }}>
                              <Check className="size-3.5" strokeWidth={3} aria-hidden />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[14px] font-medium text-foreground">Added “{TITLE}”</div>
                            </div>
                            <button type="button" tabIndex={-1} data-demo="toast-view" onClick={() => jump(T_SERIES + 1)} className="h-8 rounded-lg px-3 text-[14px] font-medium text-primary hover:bg-[var(--hover)]">
                              View series
                            </button>
                            <X className="size-3.5 text-muted-foreground" aria-hidden />
                          </div>}
                      </div>
                    </div>
                    {!reduced && <Cursor t={t} root={appRef} scale={scale} />}
                  </div>
                </div>
              </BrowserChrome>}
          </div>
        </Reveal>
        <p className="mt-3 font-mono text-[12px] text-muted-foreground">A simulation that runs in your browser. Nothing is searched or downloaded.</p>
      </div>
    </section>;
}
