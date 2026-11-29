'use client';

/* Device frames built from CSS shapes, plus the app screens shown inside them.
   Screens are laid out at real device size (390 x 844 for an iPhone, 1180 x 820 for an iPad...)
   and scaled down, so type, tab bars and cards keep the proportions of the real apps. */
import type { CSSProperties, ReactNode } from 'react';
import { ArrowUpDown, Calendar, ChevronLeft, ChevronRight, Compass, Download, Home, LayoutGrid, Library, List, Lock, Menu, MoreHorizontal, MoreVertical, PanelLeft, Plus, RotateCw, Search, Settings, Signal, Wifi, X } from 'lucide-react';
import { STAGE_LIB, TYPE_VAR, type ContentType } from './data';
import { LogoMark, MiniCard } from './ui';
export type Platform = 'ios' | 'android';

/* ------------------------------------------------------------------ status bars */

function Battery({
  scale = 1
}: {
  scale?: number;
}) {
  return <span className="inline-flex items-center" style={{
    gap: 1.5 * scale
  }} aria-hidden>
      <span className="relative rounded-[4px] border border-[color-mix(in_oklab,var(--foreground)_45%,transparent)]" style={{
      width: 25 * scale,
      height: 12 * scale,
      padding: 1.5 * scale,
      borderRadius: 4 * scale
    }}>
        <span className="block h-full rounded-[2px] bg-foreground" style={{
        width: '82%'
      }} />
      </span>
      <span className="rounded-r-sm bg-[color-mix(in_oklab,var(--foreground)_45%,transparent)]" style={{
      width: 1.5 * scale,
      height: 4 * scale
    }} />
    </span>;
}
export function StatusBar({
  platform,
  variant = 'phone'
}: {
  platform: Platform;
  variant?: 'phone' | 'tablet';
}) {
  if (variant === 'tablet') return <div className="flex h-6 items-center justify-between px-5 text-[13px] font-semibold text-foreground">
        <span>
          9:41 <span className="ml-1 font-medium text-foreground/80">Mon 22 Nov</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Wifi className="size-[15px]" strokeWidth={2.4} />
          <span className="text-[12px]">100%</span>
          <Battery scale={0.95} />
        </span>
      </div>;
  if (platform === 'android') return <div className="relative flex h-10 items-center justify-between px-6 text-[14px] font-medium text-foreground">
        <span>9:41</span>
        <span className="absolute left-1/2 top-[11px] size-[18px] -translate-x-1/2 rounded-full" style={{
      background: 'var(--device-black)',
      boxShadow: 'inset 0 0 0 2px var(--device-edge)'
    }} />
        <span className="flex items-center gap-1.5">
          <Wifi className="size-[16px]" strokeWidth={2.4} />
          <Signal className="size-[16px]" strokeWidth={2.4} />
          <span className="relative h-[14px] w-[8px] rounded-[2px] border-[1.5px] border-foreground">
            <span className="absolute inset-x-0 bottom-0 h-[78%] bg-foreground" />
          </span>
        </span>
      </div>;
  return <div className="relative flex h-[54px] items-center justify-between px-8 pt-1 text-[17px] font-semibold text-foreground">
      <span className="w-[72px] text-center">9:41</span>
      <span className="absolute left-1/2 top-[11px] h-[37px] w-[126px] -translate-x-1/2 rounded-full" style={{
      background: 'var(--device-black)'
    }} />
      <span className="flex items-center gap-[6px]">
        <Signal className="size-[17px]" strokeWidth={2.6} />
        <Wifi className="size-[17px]" strokeWidth={2.6} />
        <Battery />
      </span>
    </div>;
}

/* ------------------------------------------------------------------ shared app pieces */

const CHIPS: {
  label: string;
  type?: ContentType;
  n: number;
}[] = [{
  label: 'All',
  n: 148
}, {
  label: 'Manga',
  type: 'manga',
  n: 61
}, {
  label: 'Comics',
  type: 'comic',
  n: 32
}, {
  label: 'Light novels',
  type: 'novel',
  n: 19
}, {
  label: 'Ebooks',
  type: 'ebook',
  n: 24
}, {
  label: 'Audiobooks',
  type: 'audio',
  n: 12
}];
function Chips({
  size = 'md'
}: {
  size?: 'md' | 'lg';
}) {
  return <div className="flex min-w-0 flex-1 gap-1.5 overflow-hidden">
      {CHIPS.map((c, i) => <span key={c.label} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 font-medium ${size === 'lg' ? 'h-10 text-[14.5px]' : 'h-9 text-[13.5px]'} ${i === 0 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-[var(--elevated)] text-foreground'}`}>
          {c.type && <span className="size-2 rounded-[2px]" style={{
        background: TYPE_VAR[c.type]
      }} />}
          {c.label}
          <span className={`font-mono text-[11px] ${i === 0 ? 'opacity-80' : 'text-muted-foreground'}`}>{c.n}</span>
        </span>)}
    </div>;
}
export type Pick = {
  selected?: number;
  onSelect?: (i: number) => void;
};
function Cards({
  cols,
  count,
  gapX = 12,
  gapY = 20,
  size = 'sm',
  selected,
  onSelect
}: {
  cols: number;
  count: number;
  gapX?: number;
  gapY?: number;
  size?: 'sm' | 'md';
} & Pick) {
  // keep the selected series on screen: start the window on the row that holds it
  const start = selected !== undefined && selected >= count ? Math.floor((selected - count + cols) / cols) * cols : 0;
  return <div className="grid" style={{
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    columnGap: gapX,
    rowGap: gapY
  }}>
      {STAGE_LIB.slice(start, start + count).map((x, k) => {
      const i = start + k;
      const on = selected === i;
      return <div key={x.title} onClick={onSelect ? () => onSelect(i) : undefined} className={`relative rounded-xl ${onSelect ? 'cursor-pointer' : ''}`}>
            <MiniCard title={x.title} cover={x.cover} state={x.state} line={x.line} fresh={x.fresh} size={size} type={size === 'md' ? x.type : undefined} />
            {on && <span className="pointer-events-none absolute -inset-[5px] rounded-[16px] border-[3px] border-primary" />}
          </div>;
    })}
    </div>;
}
function SortRow() {
  return <div className="flex h-10 items-center gap-2 text-[13px] text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <ArrowUpDown className="size-3.5" /> Recently added
      </span>
      <span className="flex-1" />
      <span className="flex rounded-lg border border-border bg-[var(--sunken)] p-0.5">
        <span className="grid h-8 w-9 place-items-center rounded-md bg-primary text-primary-foreground">
          <LayoutGrid className="size-4" />
        </span>
        <span className="grid h-8 w-9 place-items-center rounded-md">
          <List className="size-4" />
        </span>
      </span>
    </div>;
}
const TABS = [{
  label: 'Home',
  icon: Home
}, {
  label: 'Library',
  icon: Library
}, {
  label: 'Discover',
  icon: Compass
}, {
  label: 'Settings',
  icon: Settings
}];

/** iOS: floating glass capsule plus a round Search button. Android: Material 3 navigation bar. */
function PhoneTabBar({
  platform
}: {
  platform: Platform;
}) {
  if (platform === 'android') return <div className="absolute inset-x-0 bottom-0 z-10 bg-[var(--elevated)] pb-6">
        <div className="grid grid-cols-4 pt-3">
          {TABS.map((t, i) => <span key={t.label} className="flex h-16 flex-col items-center gap-1">
              <span className="relative grid h-8 w-16 place-items-center rounded-full" style={i === 1 ? {
          background: 'color-mix(in oklab, var(--primary) 30%, var(--card))'
        } : undefined}>
                <t.icon className={`size-6 ${i === 1 ? 'text-foreground' : 'text-muted-foreground'}`} strokeWidth={2} />
              </span>
              <span className={`text-[12px] font-medium tracking-[0.03em] ${i === 1 ? 'text-foreground' : 'text-muted-foreground'}`}>{t.label}</span>
            </span>)}
        </div>
        <span className="absolute bottom-2 left-1/2 h-1 w-[108px] -translate-x-1/2 rounded-full bg-foreground/70" />
      </div>;
  return <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-[30px] pt-6" style={{
    background: 'linear-gradient(180deg, transparent, color-mix(in oklab, var(--background) 70%, transparent) 55%)'
  }}>
      <div className="flex items-center gap-2.5">
        <div className="glass relative h-[62px] flex-1 rounded-full p-1">
          <span className="glass-lens absolute bottom-1 top-1 rounded-full" style={{
          width: 'calc((100% - 8px) / 4 + 18px)',
          left: 'calc(4px + (100% - 8px) / 4 - 9px)'
        }} />
          <div className="relative grid h-full grid-cols-4 items-center">
            {TABS.map((t, i) => <span key={t.label} className={`flex h-full flex-col items-center justify-center gap-0.5 ${i === 1 ? 'text-primary' : 'text-foreground/80'}`}>
                <t.icon className="size-[22px]" strokeWidth={i === 1 ? 2.3 : 1.8} />
                <span className="text-[10.5px] font-medium">{t.label}</span>
              </span>)}
          </div>
        </div>
        <span className="glass grid size-[62px] shrink-0 place-items-center rounded-full text-foreground">
          <Search className="size-[22px]" />
        </span>
      </div>
      <span className="absolute bottom-2 left-1/2 h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-foreground" />
    </div>;
}

/* ------------------------------------------------------------------ screens */

/** Phone library: large title, stats, type chips, three-up covers, platform tab bar. */
export function PhoneLibrary({
  platform,
  cols = 3,
  selected,
  onSelect
}: {
  platform: Platform;
  cols?: number;
} & Pick) {
  return <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--background)] text-foreground">
      <StatusBar platform={platform} />
      <div className="px-5">
        {platform === 'android' && <div className="mb-5 mt-1 flex h-14 items-center gap-3 rounded-full bg-[var(--elevated-2)] pl-4 pr-1.5 text-[16px] text-muted-foreground">
            <Search className="size-5 text-foreground" /> <span className="flex-1">Search your library</span>
            <span className="grid size-10 place-items-center rounded-full bg-primary font-display text-[15px] font-semibold text-primary-foreground">M</span>
          </div>}
        <div className={`flex items-start gap-2 ${platform === 'ios' ? 'pt-2' : ''}`}>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">Library</div>
            <div className="mt-1 font-mono text-[12px] text-muted-foreground">148 series · 121 monitored · 1.2 TB</div>
          </div>
          <span className="grid size-11 place-items-center rounded-full border border-border bg-[var(--elevated)]">{platform === 'android' ? <MoreVertical className="size-5" /> : <MoreHorizontal className="size-5" />}</span>
          {platform === 'ios' && <span className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground">
              <Plus className="size-[22px]" />
            </span>}
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2 py-2.5 pl-5 pr-3">
        <Chips />
      </div>
      <div className="px-5">
        <SortRow />
        <div className="mt-1">
          <Cards cols={cols} count={cols * 3} gapX={cols === 2 ? 16 : 12} gapY={cols === 2 ? 22 : 18} selected={selected} onSelect={onSelect} />
        </div>
      </div>
      <PhoneTabBar platform={platform} />
    </div>;
}

/** Tablet library. iPadOS: floating glass top tab bar. Android: M3 navigation rail and docked search. */
export function TabletLibrary({
  platform,
  cols = 6,
  selected,
  onSelect
}: {
  platform: Platform;
  cols?: number;
} & Pick) {
  const header = <>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-display text-[34px] font-semibold leading-[1.15] tracking-[-0.02em]">Library</div>
          <div className="mt-1 font-mono text-[12.5px] text-muted-foreground">148 series · 121 monitored · 12 groups · 1.2 TB</div>
        </div>
        <span className="grid size-11 place-items-center rounded-full border border-border bg-[var(--elevated)]">{platform === 'android' ? <MoreVertical className="size-5" /> : <MoreHorizontal className="size-5" />}</span>
        <span className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground">
          <Plus className="size-[22px]" />
        </span>
      </div>
      <div className="mt-5 flex items-center gap-3">
        <Chips size="lg" />
      </div>
      <SortRow />
      <div className="mt-2">
        <Cards cols={cols} count={cols * 2} gapX={22} gapY={28} size="md" selected={selected} onSelect={onSelect} />
      </div>
    </>;
  if (platform === 'android') return <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--background)] text-foreground">
        <StatusBar platform="android" />
        <div className="flex min-h-0 flex-1">
          <div className="flex w-24 shrink-0 flex-col items-center pt-2">
            <span className="mb-4 grid size-12 place-items-center rounded-full">
              <Menu className="size-6" />
            </span>
            <span className="mb-6 grid size-14 place-items-center rounded-2xl shadow-lg shadow-black/30" style={{
          background: 'color-mix(in oklab, var(--primary) 32%, var(--card))'
        }}>
              <Plus className="size-6" />
            </span>
            <div className="flex flex-col gap-3">
              {TABS.map((t, i) => <span key={t.label} className="flex w-20 flex-col items-center gap-1">
                  <span className="grid h-8 w-14 place-items-center rounded-full" style={i === 1 ? {
              background: 'color-mix(in oklab, var(--primary) 30%, var(--card))'
            } : undefined}>
                    <t.icon className={`size-6 ${i === 1 ? 'text-foreground' : 'text-muted-foreground'}`} />
                  </span>
                  <span className={`text-[12px] font-medium ${i === 1 ? 'text-foreground' : 'text-muted-foreground'}`}>{t.label}</span>
                </span>)}
            </div>
          </div>
          <div className="min-w-0 flex-1 overflow-hidden pr-8 pt-2">
            <div className="mb-6 flex h-14 w-[460px] max-w-full items-center gap-3 rounded-full bg-[var(--elevated-2)] px-5 text-[16px] text-muted-foreground">
              <Search className="size-5 text-foreground" /> Search your library
            </div>
            {header}
          </div>
        </div>
        <span className="absolute bottom-2 left-1/2 h-1 w-[120px] -translate-x-1/2 rounded-full bg-foreground/60" />
      </div>;
  return <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--background)] text-foreground">
      <StatusBar platform="ios" variant="tablet" />
      <div className="flex items-center px-4 pt-2">
        <div className="flex w-[100px]">
          <span className="glass grid size-11 place-items-center rounded-full text-primary">
            <PanelLeft className="size-[22px]" />
          </span>
        </div>
        <div className="flex flex-1 justify-center">
          <div className="glass flex h-11 items-center gap-0.5 rounded-full p-1">
            {TABS.map((t, i) => <span key={t.label} className={`grid h-9 place-items-center rounded-full px-4 text-[14.5px] font-semibold ${i === 1 ? 'glass-lens text-primary' : 'text-foreground/80'}`}>
                {t.label}
              </span>)}
            <span className="grid h-9 w-11 place-items-center rounded-full text-foreground/80">
              <Search className="size-[18px]" />
            </span>
          </div>
        </div>
        <div className="flex w-[100px] justify-end">
          <span className="grid size-11 place-items-center rounded-full bg-[var(--elevated-2)] font-display text-[16px] font-semibold">M</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-8 pt-5">{header}</div>
      <span className="absolute bottom-2 left-1/2 h-[5px] w-[180px] -translate-x-1/2 rounded-full bg-foreground" />
    </div>;
}

/** Web app library at 1280 wide: sidebar, top bar, header, chips, cover grid. */
export function WebLibrary() {
  const nav: [typeof Home, string][] = [[Home, 'Home'], [Library, 'Library'], [Compass, 'Discover'], [Calendar, 'Calendar'], [Download, 'Activity'], [Settings, 'Settings']];
  return <div className="flex h-full w-full overflow-hidden bg-[var(--background)] text-foreground">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-border bg-[var(--sunken)] p-4">
        <div className="mb-6 flex items-center gap-2 px-1">
          <LogoMark size={26} />
          <span className="font-display text-[18px] font-semibold tracking-[-0.02em]">
            bookkeep<span className="text-primary">rr</span>
          </span>
        </div>
        {nav.map(([I, l], i) => <span key={l} className={`mb-0.5 flex h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] ${i === 1 ? 'bg-[var(--elevated-2)] font-medium text-foreground' : 'text-muted-foreground'}`}>
            <I className="size-[18px]" /> {l}
          </span>)}
        <div className="eyebrow mb-2 mt-6 px-3">Library</div>
        {CHIPS.slice(1).map(c => <span key={c.label} className="flex h-9 items-center gap-3 px-3 text-[14px] text-muted-foreground">
            <span className="size-2 rounded-[2px]" style={{
          background: TYPE_VAR[c.type!]
        }} />
            <span className="flex-1">{c.label}</span>
            <span className="font-mono text-[12px]">{c.n}</span>
          </span>)}
        <div className="mt-auto rounded-xl border border-border bg-[var(--elevated)] p-3">
          <div className="flex items-center gap-2 text-[13px] text-foreground">
            <span className="size-2 rounded-full" style={{
            background: 'var(--ok)'
          }} /> qBittorrent
          </div>
          <div className="mt-1 font-mono text-[11.5px] text-muted-foreground">2 active · 4.1 MB/s</div>
        </div>
      </aside>
      <div className="min-w-0 flex-1 overflow-hidden px-8 py-5">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-[340px] items-center gap-2 rounded-full border border-border bg-[var(--sunken)] px-4 text-[14px] text-muted-foreground">
            <Search className="size-4" /> Search library
          </span>
          <span className="flex-1" />
          <span className="grid size-10 place-items-center rounded-full bg-[var(--elevated-2)] font-display text-[15px] font-semibold">M</span>
        </div>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-display text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">Library</div>
            <div className="mt-1 font-mono text-[12.5px] text-muted-foreground">148 series · 121 monitored · 12 groups · 1.2 TB</div>
          </div>
          <span className="flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground">
            <Plus className="size-4" /> Add series
          </span>
        </div>
        <div className="mt-5 flex">
          <Chips />
        </div>
        <SortRow />
        <div className="mt-2">
          <Cards cols={7} count={14} gapX={20} gapY={26} size="md" />
        </div>
      </div>
    </div>;
}

/* ------------------------------------------------------------------ frames */

const FRAME_SHADOW = 'inset 0 0 0 1.5px var(--device-edge), 0 0 0 1px var(--device-ring), var(--shadow-deep)';

/** A browser window: traffic lights, one tab, toolbar and URL bar. */
export function BrowserChrome({
  children,
  url = 'bookkeeprr.local:3000/library',
  title = 'Library · bookkeeprr',
  className = '',
  style
}: {
  children: ReactNode;
  url?: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return <div className={`overflow-hidden rounded-xl border border-border bg-[var(--elevated-2)] shadow-deep ${className}`} style={style}>
      <div className="flex h-[38px] items-end gap-3 px-3">
        <span className="flex items-center gap-[7px] self-center" aria-hidden>
          <span className="size-3 rounded-full" style={{
          background: 'var(--err)'
        }} />
          <span className="size-3 rounded-full" style={{
          background: 'var(--warn)'
        }} />
          <span className="size-3 rounded-full" style={{
          background: 'var(--ok)'
        }} />
        </span>
        <span className="relative ml-2 flex h-[30px] w-[220px] shrink min-w-0 max-w-full items-center gap-2 rounded-t-lg bg-[var(--card)] px-3 text-[12px] text-foreground">
          <LogoMark size={13} />
          <span className="flex-1 truncate">{title}</span>
          <X className="size-3 text-muted-foreground" aria-hidden />
        </span>
        <Plus className="mb-2 size-3.5 text-muted-foreground" aria-hidden />
      </div>
      <div className="flex h-[38px] items-center gap-2 border-b border-border bg-[var(--card)] px-3 text-muted-foreground">
        <ChevronLeft className="size-4" aria-hidden />
        <ChevronRight className="size-4 opacity-50" aria-hidden />
        <RotateCw className="size-3.5" aria-hidden />
        <span className="ml-1 flex h-[26px] min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[var(--sunken)] px-3 font-mono text-[11.5px]">
          <Lock className="size-3 shrink-0" aria-hidden />
          <span className="truncate text-foreground/85">{url}</span>
        </span>
      </div>
      <div className="relative bg-[var(--background)]">{children}</div>
    </div>;
}
export type DeviceKind = 'web' | 'phone' | 'tablet' | 'fold';
type Spec = {
  w: number;
  h: number;
  r: number;
  bezel: number;
  cw: number;
  ch: number;
  s: number;
};
export function deviceSpec(kind: DeviceKind, platform: Platform, folded: boolean): Spec {
  const mk = (cw: number, ch: number, s: number, bezel: number, r: number): Spec => ({
    cw,
    ch,
    s,
    bezel,
    r,
    w: Math.round(cw * s + bezel * 2),
    h: Math.round(ch * s + bezel * 2)
  });
  switch (kind) {
    case 'phone':
      return platform === 'ios' ? mk(390, 844, 0.62, 10, 50) : mk(412, 915, 0.585, 9, 40);
    case 'tablet':
      return mk(1180, 820, 0.525, 16, 34);
    case 'fold':
      return folded ? mk(440, 844, 0.56, 11, 34) : mk(1000, 844, 0.56, 11, 30);
    case 'web':
      {
        const s = 0.547;
        return {
          cw: 1280,
          ch: 720,
          s,
          bezel: 0,
          r: 12,
          w: 700,
          h: Math.round(720 * s + 76)
        };
      }
  }
}
function SideButtons({
  kind,
  platform,
  folded
}: {
  kind: DeviceKind;
  platform: Platform;
  folded: boolean;
}) {
  const btn = 'absolute rounded-sm';
  const st: CSSProperties = {
    background: 'linear-gradient(90deg, var(--device-edge), var(--device-body))'
  };
  if (kind === 'phone' && platform === 'ios') return <>
        <span className={btn} style={{
      ...st,
      left: -3,
      top: 92,
      width: 3,
      height: 22
    }} />
        <span className={btn} style={{
      ...st,
      left: -3,
      top: 132,
      width: 3,
      height: 44
    }} />
        <span className={btn} style={{
      ...st,
      left: -3,
      top: 186,
      width: 3,
      height: 44
    }} />
        <span className={btn} style={{
      ...st,
      right: -3,
      top: 150,
      width: 3,
      height: 70,
      background: 'linear-gradient(270deg, var(--device-edge), var(--device-body))'
    }} />
      </>;
  if (kind === 'phone') return <>
        <span className={btn} style={{
      ...st,
      right: -3,
      top: 120,
      width: 3,
      height: 44,
      background: 'linear-gradient(270deg, var(--device-edge), var(--device-body))'
    }} />
        <span className={btn} style={{
      ...st,
      right: -3,
      top: 180,
      width: 3,
      height: 76,
      background: 'linear-gradient(270deg, var(--device-edge), var(--device-body))'
    }} />
      </>;
  if (kind === 'tablet') return <>
        <span className={btn} style={{
      ...st,
      top: -3,
      right: 60,
      height: 3,
      width: 46,
      background: 'linear-gradient(0deg, var(--device-body), var(--device-edge))'
    }} />
        <span className={btn} style={{
      ...st,
      top: -3,
      left: 40,
      height: 3,
      width: 30,
      background: 'linear-gradient(0deg, var(--device-body), var(--device-edge))'
    }} />
      </>;
  if (kind === 'fold') return <>
        {/* hinge spine, on the left edge when folded */}
        <span className="absolute -left-[7px] bottom-6 top-6 w-[9px] rounded-l-[6px] transition-opacity duration-300" style={{
      opacity: folded ? 1 : 0,
      background: 'repeating-linear-gradient(180deg, var(--device-edge) 0 18px, var(--device-body) 18px 20px)'
    }} />
        <span className={btn} style={{
      ...st,
      right: -3,
      top: 110,
      width: 3,
      height: 54,
      background: 'linear-gradient(270deg, var(--device-edge), var(--device-body))'
    }} />
      </>;
  return null;
}

/** The morphing device on the Apps stage. */
export function Device({
  kind,
  platform,
  folded,
  morph = false,
  selected,
  onSelect
}: {
  kind: DeviceKind;
  platform: Platform;
  folded: boolean;
  morph?: boolean;
} & Pick) {
  const sp = deviceSpec(kind, platform, folded);
  if (kind === 'fold') {
    /* Ported from the approved foldable frame: the screen springs between the cover and inner widths
       (460ms, cubic-bezier(.32,.72,0,1)), the content dims, softens and scales while it re-lays out,
       and the layout itself switches by a container query on the screen. Selection is kept. */
    return <div className="device relative" style={{
      width: sp.w,
      height: sp.h,
      borderRadius: sp.r,
      padding: sp.bezel,
      background: 'var(--device-body)',
      boxShadow: FRAME_SHADOW
    }}>
        <SideButtons kind={kind} platform={platform} folded={folded} />
        <div className="relative h-full w-full overflow-hidden" style={{
        borderRadius: Math.max(4, sp.r - sp.bezel),
        background: 'var(--background)'
      }}>
          <div className="fold-screen absolute left-0 top-0 origin-top-left" style={{
          width: sp.cw,
          height: sp.ch,
          transform: `scale(${sp.s})`
        }}>
            <div className={`fold-content h-full w-full ${morph ? 'fold-morph' : ''}`}>
              <div className="fold-narrow h-full w-full">
                <PhoneLibrary platform={platform} cols={2} selected={selected} onSelect={onSelect} />
              </div>
              <div className="fold-wide h-full w-full">
                <TabletLibrary platform={platform} cols={5} selected={selected} onSelect={onSelect} />
              </div>
            </div>
          </div>
          <span className="pointer-events-none absolute inset-y-0 left-1/2 w-10 -translate-x-1/2 transition-opacity duration-300" style={{
          opacity: folded ? 0 : 1,
          background: 'linear-gradient(90deg, transparent, color-mix(in oklab, var(--device-black) 22%, transparent) 42%, color-mix(in oklab, var(--device-edge) 30%, transparent) 50%, color-mix(in oklab, var(--device-black) 22%, transparent) 58%, transparent)'
        }} aria-hidden />
        </div>
      </div>;
  }
  const screen = kind === 'phone' ? <PhoneLibrary platform={platform} /> : kind === 'tablet' ? <TabletLibrary platform={platform} /> : <WebLibrary />;
  const scaled = <div key={`${kind}-${platform}-${folded}`} className="fade-in absolute inset-0">
      <div className="absolute left-0 top-0 origin-top-left" style={{
      width: sp.cw,
      height: sp.ch,
      transform: `scale(${sp.s})`
    }}>
        {screen}
      </div>
    </div>;
  if (kind === 'web') return <div className="device" style={{
    width: sp.w,
    height: sp.h
  }}>
        <BrowserChrome className="h-full">
          <div className="relative overflow-hidden" style={{
        height: sp.h - 76
      }}>
            {scaled}
          </div>
        </BrowserChrome>
      </div>;
  return <div className="device relative" style={{
    width: sp.w,
    height: sp.h,
    borderRadius: sp.r,
    padding: sp.bezel,
    background: 'var(--device-body)',
    boxShadow: FRAME_SHADOW
  }}>
      <SideButtons kind={kind} platform={platform} folded={folded} />
      {kind === 'tablet' && <span className="absolute left-1/2 top-[6px] size-[5px] -translate-x-1/2 rounded-full" style={{
      background: 'var(--device-black)',
      boxShadow: 'inset 0 0 0 1px var(--device-edge)'
    }} />}
      <div className="relative h-full w-full overflow-hidden" style={{
      borderRadius: Math.max(4, sp.r - sp.bezel),
      background: 'var(--background)'
    }}>
        {scaled}
      </div>
    </div>;
}

/** Unscaled tablet bezel used around live content (the reader). */
export function TabletBezel({
  children
}: {
  children: ReactNode;
}) {
  return <div className="relative rounded-[26px] p-[10px] sm:rounded-[34px] sm:p-[15px]" style={{
    background: 'var(--device-body)',
    boxShadow: FRAME_SHADOW
  }}>
      <span className="absolute left-1/2 top-[3px] size-[5px] -translate-x-1/2 rounded-full sm:top-[5px]" style={{
      background: 'var(--device-black)',
      boxShadow: 'inset 0 0 0 1px var(--device-edge)'
    }} aria-hidden />
      <span className="absolute -top-[3px] right-14 h-[3px] w-11 rounded-sm" style={{
      background: 'linear-gradient(0deg, var(--device-body), var(--device-edge))'
    }} aria-hidden />
      <div className="overflow-hidden rounded-[16px] bg-[var(--card)] sm:rounded-[20px]">{children}</div>
    </div>;
}