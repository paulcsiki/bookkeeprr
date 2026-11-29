/* Phone version of the live demo: the same clock and steps, rendered with the approved mobile designs
   (Library, Discover search, title sheet, Series detail, Home header Activity button, Activity) inside
   the iPhone frame. The screen is a true 390 x 844 layout scaled into the frame; every block has a fixed
   size so nothing reflows while it plays. */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowDown, ArrowDownToLine, ArrowUpDown, BookOpen, Check, CheckCircle2, ChevronDown, ChevronLeft, Clock, Compass, Download, Eye, Home, LayoutGrid, Library, List, Loader2, MoreHorizontal, Plus, Search, Settings, X } from 'lucide-react';
import { COVERS, STAGE_LIB } from './data';
import { StatusBar } from './frames';
import { MiniCard, TypePill } from './ui';
import { TileBadge, tileWord } from './tiles';
import type { Key } from './Demo';
import { HYD_META, HYD_SEARCH, HYD_VOLS, SIZE_MIB, SPEED_MIB, T_ACT, T_ADD, T_BACK, T_DIALOG, T_MENU, T_RESULTS, T_SERIES, T_SHEET, T_TYPE, T_TYPED, TITLE, TYPE_MS, VOLS, type Vol } from './demoTime';
export const M_W = 390;
export const M_H = 844;
const T_HOME = T_ACT - 1300;
const T_SCROLL_BACK = T_BACK + 1600;
export const KF_M: Key[] = [{
  at: 0,
  target: 'center'
}, {
  at: T_DIALOG,
  target: 'm-add',
  click: true
}, {
  at: T_TYPE - 100,
  target: 'm-field',
  click: true
}, {
  at: T_MENU,
  target: 'm-hit',
  click: true
}, {
  at: T_SHEET,
  target: 'm-opts',
  click: true
}, {
  at: 7700,
  target: 'm-monitor'
}, {
  at: T_ADD,
  target: 'm-add-btn',
  click: true
}, {
  at: T_SERIES,
  target: 'm-view',
  click: true
}, {
  at: 13500,
  target: 'm-tab-volumes'
}, {
  at: T_HOME,
  target: 'm-home',
  click: true
}, {
  at: T_ACT,
  target: 'm-activity',
  click: true
}, {
  at: 22500,
  target: 'm-stats'
}, {
  at: T_BACK,
  target: 'm-row-title',
  click: true
}, {
  at: 33000,
  target: 'm-filter-ondisk'
}];
type MPage = 'library' | 'series' | 'home' | 'activity';
function mPageAt(t: number): MPage {
  if (t < T_SERIES) return 'library';
  if (t >= T_HOME && t < T_ACT) return 'home';
  if (t >= T_ACT && t < T_BACK) return 'activity';
  return 'series';
}

/* ------------------------------------------------------------------ atoms from the mobile kit */

function Badge({
  bg,
  fg,
  icon: I,
  spin,
  children
}: {
  bg: string;
  fg: string;
  icon?: LucideIcon;
  spin?: boolean;
  children: ReactNode;
}) {
  return <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-[3px] font-mono text-[10.5px] font-semibold" style={{
    background: bg,
    color: fg
  }}>
      {I && <I className={`size-3 ${spin ? 'animate-spin' : ''}`} aria-hidden />}
      {children}
    </span>;
}
function Seg({
  items,
  on,
  demo
}: {
  items: ReactNode[];
  on: number;
  demo?: (i: number) => string | undefined;
}) {
  return <div className="grid rounded-xl border border-border bg-[var(--sunken)] p-[3px]" style={{
    gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`
  }}>
      {items.map((l, i) => <span key={i} data-demo={demo?.(i)} className={`flex h-8 items-center justify-center gap-1 rounded-[9px] text-[13px] font-medium ${i === on ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground'}`}>
          {l}
        </span>)}
    </div>;
}
const TABS: {
  label: string;
  icon: LucideIcon;
}[] = [{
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
function TabBar({
  active
}: {
  active: number;
}) {
  return <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-[30px] pt-6" style={{
    background: 'linear-gradient(180deg, transparent, color-mix(in oklab, var(--background) 70%, transparent) 55%)'
  }}>
      <div className="flex items-center gap-2.5">
        <div className="glass relative h-[62px] flex-1 rounded-full p-1">
          <span className="glass-lens absolute bottom-1 top-1 rounded-full transition-[left] duration-[420ms] [transition-timing-function:cubic-bezier(.34,1.45,.5,1)]" style={{
          width: 'calc((100% - 8px) / 4 + 18px)',
          left: `clamp(4px, calc(4px + (100% - 8px) / 4 * ${active} - 9px), calc(100% - 4px - ((100% - 8px) / 4 + 18px)))`
        }} />
          <div className="relative grid h-full grid-cols-4 items-center">
            {TABS.map((t, i) => <span key={t.label} data-demo={i === 0 ? 'm-home' : undefined} className={`flex h-full flex-col items-center justify-center gap-0.5 ${i === active ? 'text-primary' : 'text-foreground/80'}`}>
                <t.icon className="size-[22px]" strokeWidth={i === active ? 2.3 : 1.8} />
                <span className="text-[10.5px] font-medium">{t.label}</span>
              </span>)}
          </div>
        </div>
        <span className="glass grid size-[62px] shrink-0 place-items-center rounded-full text-foreground">
          <Search className="size-[22px]" />
        </span>
      </div>
    </div>;
}

/* ------------------------------------------------------------------ screens */

function LibraryScreen() {
  const items = STAGE_LIB.filter(x => x.title !== TITLE).slice(0, 9);
  const chips: [string, number, string | null][] = [['All', 148, null], ['Manga', 61, 'manga'], ['Comics', 32, 'comic'], ['Light novels', 19, 'novel']];
  return <div className="relative h-full">
      <div className="px-5 pt-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="font-display text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">Library</div>
            <div className="mt-1 font-mono text-[12px] text-muted-foreground">148 series · 121 monitored · 12 groups · 24.9 GB</div>
          </div>
          <span className="grid size-11 place-items-center rounded-full border border-border bg-[var(--elevated)]">
            <MoreHorizontal className="size-5" />
          </span>
          <span data-demo="m-add" className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-black/30">
            <Plus className="size-[22px]" />
          </span>
        </div>
      </div>
      <div className="mt-4 flex gap-1.5 overflow-hidden py-2.5 pl-5">
        {chips.map(([l, n, k], i) => <span key={l} className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13.5px] font-medium ${i === 0 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-[var(--elevated)]'}`}>
            {k && <span className="size-2 rounded-[2px]" style={{
          background: `var(--${k})`
        }} />}
            {l}
            <span className={`font-mono text-[11px] ${i === 0 ? 'opacity-80' : 'text-muted-foreground'}`}>{n}</span>
          </span>)}
      </div>
      <div className="px-5">
        <div className="flex h-10 items-center gap-2 text-[13px] text-muted-foreground">
          <ArrowUpDown className="size-3.5" /> Recently added
          <span className="flex-1" />
          <span className="flex rounded-lg border border-border bg-[var(--sunken)] p-0.5">
            <span className="grid h-8 w-9 place-items-center rounded-md bg-primary text-primary-foreground">
              <LayoutGrid className="size-4" />
            </span>
            <span className="grid h-8 w-9 place-items-center rounded-md">
              <List className="size-4" />
            </span>
          </span>
        </div>
        <div className="mt-1 grid grid-cols-3 gap-x-3 gap-y-5">
          {items.map(x => <MiniCard key={x.title} title={x.title} cover={x.cover} state={x.state} line={x.line} fresh={x.fresh} size="sm" />)}
        </div>
      </div>
      <TabBar active={1} />
    </div>;
}
function SearchOverlay({
  t
}: {
  t: number;
}) {
  const typed = t < T_TYPE ? '' : TITLE.slice(0, Math.min(TITLE.length, Math.floor((t - T_TYPE) / TYPE_MS) + 1));
  const loading = t >= T_TYPED && t < T_RESULTS;
  const show = t >= T_RESULTS;
  const keys = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  return <div className="absolute inset-0 z-20 flex flex-col bg-[var(--background)] fade-in">
      <StatusBar platform="ios" />
      <div className="h-[436px] overflow-hidden px-4 pt-3">
        {!show && !loading && <div>
            <div className="eyebrow">Recent searches</div>
            <ul className="mt-1">
              {['frieren', 'brandon sanderson', 'saga'].map(r => <li key={r} className="flex min-h-11 items-center gap-3 text-[15px]">
                  <Clock className="size-4 text-muted-foreground" /> {r}
                </li>)}
            </ul>
            <div className="eyebrow mt-4">Searches 6 sources</div>
            <p className="mt-1 text-[13px] text-muted-foreground">AniList, MangaDex, MyAnimeList, ComicVine, Google Books, Audnex</p>
          </div>}
        {loading && <div className="flex flex-col items-center py-14 text-center">
            <div className="relative h-[84px] w-[60px]">
              {['var(--manga)', 'var(--novel)', 'var(--comic)'].map((c, i) => <span key={i} className="absolute inset-0 rounded-lg border border-border" style={{
            background: c,
            transform: `rotate(${(i - 1) * 8}deg)`,
            opacity: 0.85
          }} />)}
            </div>
            <div className="mt-5 text-[15px] font-semibold">Searching for "{TITLE}"</div>
            <div className="mt-1 font-mono text-[12px] text-muted-foreground">Asking AniList · 6 sources</div>
          </div>}
        {show && <div>
            <div className="flex gap-1.5">
              {['AniList', 'MangaDex'].map(p => <span key={p} className="flex h-7 items-center gap-1.5 rounded-full border border-border bg-[var(--elevated)] px-2.5 font-mono text-[11px]">
                  <span className="size-1.5 rounded-full" style={{
              background: 'var(--ok)'
            }} />
                  {p}
                  <span className="text-muted-foreground">1</span>
                </span>)}
            </div>
            <ul className="mt-2">
              {['AniList', 'MangaDex'].map((p, i) => <li key={p} data-demo={i === 0 ? 'm-hit' : undefined} className={`flex h-[64px] items-center gap-3 rounded-xl px-1 fade-in ${i === 0 && t >= T_MENU - 300 ? 'bg-[var(--hover)]' : ''}`} style={{
            animationDelay: `${i * 70}ms`
          }}>
                  <img src={COVERS.vinland} alt="" className="h-14 w-[38px] shrink-0 rounded-md object-cover" draggable={false} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{TITLE}</span>
                    <span className="block truncate font-mono text-[12px] text-muted-foreground">Makoto Yukimura · 2005 · {p}</span>
                  </span>
                  <TypePill type="manga" size="xs" />
                </li>)}
            </ul>
          </div>}
      </div>
      <div className="px-4">
        <div className="flex gap-1.5 overflow-hidden">
          {['All', 'Manga', 'Comics', 'Light novels', 'Ebooks'].map((c, i) => <span key={c} className={`flex h-8 shrink-0 items-center rounded-full border px-3 text-[13px] font-medium ${i === 1 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-[var(--elevated)]'}`}>
              {c}
            </span>)}
        </div>
        <div className="mt-2.5 flex items-center gap-2.5 pb-2.5">
          <div data-demo="m-field" className="glass flex h-[52px] min-w-0 flex-1 items-center gap-2 rounded-full px-4">
            <Search className="size-[18px] shrink-0 text-muted-foreground" />
            <span className={`min-w-0 flex-1 truncate text-[16px] ${typed ? 'text-foreground' : 'text-muted-foreground'}`}>
              {typed || 'Search manga by title or author'}
              {t >= T_TYPE - 100 && t < T_RESULTS && <span className="ml-px inline-block h-[18px] w-px animate-pulse bg-foreground align-middle" />}
            </span>
          </div>
          <span className="glass grid size-[52px] shrink-0 place-items-center rounded-full">
            <X className="size-5" />
          </span>
        </div>
      </div>
      <div className="mt-auto bg-[var(--elevated-2)] px-1 pb-[30px] pt-2" aria-hidden>
        {keys.map((r, i) => <div key={r} className="mb-2 flex justify-center gap-[5px]" style={{
        paddingInline: i * 14
      }}>
            {r.split('').map(k => <span key={k} className="grid h-10 flex-1 place-items-center rounded-md bg-[var(--card)] text-[16px] text-foreground/80 shadow-sm">
                {k}
              </span>)}
          </div>)}
        <div className="flex gap-[5px] px-1">
          <span className="grid h-10 w-[22%] place-items-center rounded-md bg-[var(--card)] text-[13px] text-foreground/70">123</span>
          <span className="h-10 flex-1 rounded-md bg-[var(--card)]" />
          <span className="grid h-10 w-[22%] place-items-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">search</span>
        </div>
      </div>
    </div>;
}
function TitleSheet({
  t
}: {
  t: number;
}) {
  const opts = t >= T_SHEET;
  const pressed = t >= T_ADD - 120 && t < T_ADD + 200;
  const pick = (label: string, value: string, demo?: string) => <div>
      <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">{label}</div>
      <div data-demo={demo} className="flex h-12 items-center justify-between rounded-xl border border-[var(--input)] bg-[var(--sunken)] px-3.5 text-[15px]">
        {value}
        <ChevronDown className="size-4 text-muted-foreground" />
      </div>
    </div>;
  return <div className="absolute inset-0 z-30 bg-black/45 fade-in">
      <div className="sheet-in absolute inset-x-0 bottom-0 flex h-[790px] flex-col overflow-hidden rounded-t-[28px] border-t border-border bg-[var(--card)]">
        <div className="mx-auto mt-2 h-[5px] w-9 rounded-full bg-[var(--elevated-2)]" />
        <div className="relative overflow-hidden px-5 pb-4 pt-3">
          <img src={COVERS.vinland} alt="" className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-2xl" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent to-[var(--card)]" />
          <div className="relative flex gap-4">
            <img src={COVERS.vinland} alt="" className="aspect-[2/3] w-[108px] shrink-0 rounded-xl object-cover shadow-xl shadow-black/50" draggable={false} />
            <div className="flex min-w-0 flex-1 flex-col items-start justify-end">
              <TypePill type="manga" size="xs" />
              <div className="mt-1.5 font-display text-[21px] font-semibold leading-tight">{TITLE}</div>
              <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">Vinrando Saga · ヴィンランド・サガ</div>
              <div className="mt-1 text-[13.5px]">Makoto Yukimura</div>
              <div className="mt-1 font-mono text-[11.5px] text-muted-foreground">2005 · AniList · 14 volumes</div>
            </div>
          </div>
        </div>
        <div className="px-5">
          <div className="eyebrow">Synopsis</div>
          <p className="mt-2 line-clamp-3 text-[14.5px] leading-relaxed text-foreground/90">A boy raised among warriors spends his youth chasing revenge, and slowly learns what that kind of life costs.</p>
          <section className="mt-4 h-[360px] overflow-hidden rounded-2xl border border-border bg-[var(--elevated)]">
            <div data-demo="m-opts" className="flex h-[64px] items-center gap-3 px-3.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Add options</span>
                <span className="block truncate font-mono text-[11.5px] text-muted-foreground">{opts ? 'Applied when you press Add' : '/media/comics · monitor all · CBZ, English'}</span>
              </span>
              <ChevronDown className={`size-4 text-muted-foreground transition-transform ${opts ? 'rotate-180' : ''}`} />
            </div>
            <div className={`flex flex-col gap-3.5 border-t border-border p-3.5 transition-opacity duration-300 ${opts ? 'opacity-100' : 'opacity-0'}`}>
              <div>
                <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">Folder</div>
                <div className="flex h-12 items-center rounded-xl border border-[var(--input)] bg-[var(--sunken)] px-3.5 font-mono text-[14px]">/media/comics</div>
              </div>
              {pick('Monitoring', 'All', 'm-monitor')}
              <div>
                <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">Track by</div>
                <Seg items={['Volumes', 'Chapters']} on={0} />
              </div>
            </div>
          </section>
        </div>
        <div className="mt-auto border-t border-border px-5 pb-[34px] pt-3">
          <p className="mb-2 text-center text-[12.5px] text-muted-foreground">Uses your defaults unless you change them above.</p>
          <div data-demo="m-add-btn" className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[16px] font-semibold text-primary-foreground transition ${pressed ? 'scale-95 brightness-110' : ''}`}>
            <Plus className="size-[18px]" /> Add to library
          </div>
        </div>
      </div>
    </div>;
}
function VolTile({
  v
}: {
  v: Vol;
}) {
  const cover = v.s === 'owned' || v.s === 'downloading' || v.s === 'importing';
  return <div>
      <div data-tile className="relative aspect-[2/3] w-full">
        {v.s === 'skeleton' ? <div className="skel h-full w-full !rounded-lg" /> : cover ? <img src={COVERS.vinland} alt="" className={`h-full w-full rounded-lg object-cover transition-opacity duration-500 ${v.s === 'downloading' ? 'opacity-60' : v.s === 'importing' ? 'opacity-80' : ''}`} draggable={false} /> : <div className={`grid h-full w-full place-items-center rounded-lg border border-dashed bg-[var(--elevated)] text-center ${v.s === 'searching' ? 'border-[var(--warn)]' : 'border-border'}`}>
            <div className="w-full px-1">
              <div className="font-display text-[24px] font-semibold text-muted-foreground/60">{v.n}</div>
              <div className="truncate font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">{tileWord(v)}</div>
            </div>
          </div>}
        <span className="absolute inset-x-1.5 bottom-2 flex justify-start overflow-hidden">
          <TileBadge v={v} size="phone" />
        </span>
      </div>
      <div className="mt-1.5 text-[13px] font-medium">Volume {v.n}</div>
      <div className="h-4 truncate font-mono text-[11px] text-muted-foreground">{v.s === 'owned' ? `${SIZE_MIB(v.n)} MiB` : v.s === 'downloading' || v.s === 'importing' ? tileWord(v) : ''}</div>
    </div>;
}
const HERO_H = 330;
function SeriesScreen({
  t,
  vols
}: {
  t: number;
  vols: Vol[];
}) {
  const st = t - T_SERIES;
  const hyd = st < HYD_META ? 'Fetching metadata…' : st < HYD_VOLS ? 'Fetching volumes…' : st < HYD_SEARCH ? 'Searching releases…' : null;
  const owned = vols.filter(v => v.s === 'owned').length;
  const offset = t >= T_SCROLL_BACK ? 930 : st >= HYD_VOLS + 500 ? HERO_H : 0;
  return <div className="relative h-full overflow-hidden">
      <div className="absolute inset-x-0 top-0 z-10 flex h-[56px] items-end gap-2 bg-[var(--background)]/90 px-3 pb-1.5 backdrop-blur-xl">
        <span className="glass grid size-11 place-items-center rounded-full">
          <ChevronLeft className="size-6" strokeWidth={2.2} />
        </span>
        <span className={`min-w-0 flex-1 truncate pb-2.5 text-center text-[16px] font-semibold transition-opacity ${offset ? 'opacity-100' : 'opacity-0'}`}>{TITLE}</span>
        <span className="glass grid size-11 place-items-center rounded-full">
          <MoreHorizontal className="size-[21px]" />
        </span>
      </div>
      <div className="absolute inset-x-0 top-[56px] transition-transform duration-700 [transition-timing-function:cubic-bezier(.32,.72,0,1)]" style={{
      transform: `translateY(${-offset}px)`
    }}>
        <div className="px-5" style={{
        height: HERO_H
      }}>
          <div className="flex gap-4">
            <img src={COVERS.vinland} alt="" className="aspect-[2/3] w-[118px] shrink-0 rounded-xl object-cover shadow-xl shadow-black/40" draggable={false} />
            <div className="flex min-w-0 flex-1 flex-col justify-end">
              <div className="flex h-6 items-center gap-1.5">
                <TypePill type="manga" size="xs" />
              </div>
              <span className={`mt-1.5 inline-flex h-6 w-fit items-center gap-1.5 rounded-full bg-primary px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-primary-foreground transition-opacity ${hyd ? 'opacity-100' : 'opacity-0'}`}>
                <Loader2 className="size-3 animate-spin" /> {hyd ?? 'Up to date'}
              </span>
              <div className="mt-2 font-display text-[24px] font-semibold leading-tight">{TITLE}</div>
              <div className="mt-0.5 text-[14px] text-foreground/85">Makoto Yukimura</div>
            </div>
          </div>
          <div className="mt-4 flex gap-1.5 overflow-hidden">
            <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium">
              <Eye className="size-3.5 text-muted-foreground" /> Monitoring: all
            </span>
            <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium">
              <Check className="size-3.5 text-muted-foreground" />
              <span className="font-mono tnum">
                {owned} / {VOLS}
              </span>
              on disk
            </span>
          </div>
          <div className="mt-4 flex h-[58px] items-center gap-3.5 rounded-2xl px-3 transition-colors duration-500" style={owned > 0 ? {
          background: 'var(--primary)',
          color: 'var(--primary-foreground)'
        } : {
          border: '1px dashed var(--border)',
          color: 'var(--muted-foreground)'
        }}>
            {owned > 0 ? <>
                <BookOpen className="size-5" />
                <span className="flex-1 text-[16px] font-semibold">Read Volume 1</span>
              </> : <span className="w-full text-center text-[14px]">Nothing on disk yet. Searching for releases.</span>}
          </div>
        </div>
        <div className="bg-[var(--background)] px-5 py-2.5">
          <Seg on={1} demo={i => i === 1 ? 'm-tab-volumes' : undefined} items={['Overview', <>
                Volumes <span className="rounded-full bg-primary-foreground px-1.5 font-mono text-[10.5px] text-primary">{VOLS}</span>
              </>, 'Chapters', 'Settings']} />
        </div>
        <div className="px-5 pt-2">
          <Seg on={0} demo={i => i === 1 ? 'm-filter-ondisk' : undefined} items={[`All ${VOLS}`, `On disk ${owned}`, `Not on disk ${VOLS - owned}`]} />
          <div className="mt-4 grid grid-cols-3 gap-x-3 gap-y-4">
            {vols.map(v => <VolTile key={v.n} v={v} />)}
          </div>
        </div>
      </div>
      <TabBar active={1} />
    </div>;
}
function HomeScreen({
  active
}: {
  active: number;
}) {
  return <div className="relative h-full">
      <div className="flex items-start gap-2 px-5 pt-2">
        <div className="min-w-0 flex-1">
          <div className="font-display text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">Home</div>
          <div className="mt-1 text-[13.5px] text-muted-foreground">Good evening, Paul</div>
        </div>
        <span data-demo="m-activity" className="relative grid size-11 place-items-center rounded-full border border-border bg-[var(--elevated)]">
          <svg className="absolute inset-0 size-11 -rotate-90 animate-spin [animation-duration:2.4s]" viewBox="0 0 44 44" aria-hidden>
            <circle cx="22" cy="22" r="20.5" fill="none" stroke="var(--primary)" strokeWidth="2" strokeDasharray="34 96" strokeLinecap="round" />
          </svg>
          <ArrowDownToLine className="size-[20px] text-primary" />
          <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground ring-2 ring-[var(--background)]">{active}</span>
        </span>
        <span className="grid size-11 place-items-center rounded-full font-display text-[15px] font-semibold" style={{
        background: 'var(--novel)',
        color: 'var(--on-type)'
      }}>
          P
        </span>
      </div>
      <div className="px-5">
        <div className="eyebrow mt-6">Continue reading</div>
        <div className="mt-2 flex h-[112px] gap-3 rounded-2xl border border-border bg-card p-3">
          <img src={COVERS.spice} alt="" className="aspect-[2/3] h-full rounded-md object-cover" draggable={false} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">Spice &amp; Wolf</div>
            <div className="font-mono text-[12px] text-muted-foreground">Vol 6 · 42%</div>
            <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-[var(--elevated-2)]">
              <div className="h-full w-[42%] rounded-full bg-primary" />
            </div>
          </div>
        </div>
        <div className="eyebrow mt-6">Recently added</div>
        <div className="mt-2 grid grid-cols-3 gap-3">
          {[COVERS.vinland, COVERS.monstress, COVERS.piranesi].map(c => <img key={c} src={c} alt="" className="aspect-[2/3] w-full rounded-lg object-cover" draggable={false} />)}
        </div>
      </div>
      <TabBar active={0} />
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
    icon: CheckCircle2,
    bar: 'var(--ok)'
  }
} as const;
function ActivityScreen({
  vols
}: {
  vols: Vol[];
}) {
  const grabbed = vols.filter(v => v.s === 'queued' || v.s === 'downloading' || v.s === 'importing' || v.s === 'owned');
  const act = grabbed.filter(v => v.s === 'downloading' || v.s === 'importing');
  const queued = grabbed.filter(v => v.s === 'queued');
  const done = grabbed.filter(v => v.s === 'owned');
  const order = [...act, ...queued, ...done.slice().reverse()].slice(0, 4);
  const speed = act.filter(v => v.s === 'downloading').reduce((a, v) => a + SPEED_MIB(v.n), 0);
  const left = act.reduce((a, v) => a + SIZE_MIB(v.n) * (100 - v.pct) / 100, 0) + queued.reduce((a, v) => a + SIZE_MIB(v.n), 0);
  const eta = speed > 0 ? Math.max(1, Math.round(left / speed)) : 0;
  return <div className="relative h-full">
      <div className="grid h-[52px] grid-cols-[1fr_auto_1fr] items-center px-4">
        <span className="flex items-center text-[17px] text-primary">
          <ChevronLeft className="size-6" /> Home
        </span>
        <span className="text-[17px] font-semibold">Activity</span>
        <span className="flex justify-end">
          <MoreHorizontal className="size-5 text-primary" />
        </span>
      </div>
      <div className="px-4">
        <p className="mt-1 text-[13.5px] text-muted-foreground tnum">
          <span className="font-mono text-foreground">{act.length}</span> active · <span className="font-mono text-foreground">{queued.length}</span> queued
        </p>
        <div data-demo="m-stats" className="mt-3 grid h-[84px] grid-cols-4 gap-2 rounded-2xl border border-border bg-card p-3.5">
          {([['Speed', `${speed.toFixed(1)}`, 'MiB/s'], ['Progress', `${done.length}/${grabbed.length}`, ''], ['ETA', eta ? `${eta}s` : 'Idle', ''], ['Queue', `${queued.length}`, '']] as const).map(([k, v, u]) => <div key={k} className="min-w-0">
              <div className="eyebrow flex items-center gap-0.5 !text-[9.5px]">
                {k}
                {k === 'Speed' && <ArrowDown className="size-2.5" />}
              </div>
              <div className="mt-1.5 font-display text-[19px] font-semibold leading-none tnum">{v}</div>
              <div className="mt-1 h-3 font-mono text-[10px] text-muted-foreground">{u}</div>
            </div>)}
        </div>
        <div className="mt-3">
          <Seg on={0} items={[`All ${grabbed.length}`, `Active ${act.length + queued.length}`, `Done ${done.length}`, 'Failed 0']} />
        </div>
        <ul className="mt-3 flex flex-col gap-2.5">
          {[0, 1, 2, 3].map(slot => {
          const v = order[slot];
          if (!v) return <li key={slot} data-activity-row className="h-[124px] rounded-2xl border border-dashed border-border" />;
          const m = Q_META[v.s as keyof typeof Q_META];
          const size = SIZE_MIB(v.n);
          const sp = SPEED_MIB(v.n);
          const rem = Math.max(1, Math.round((100 - v.pct) * size / 100 / sp));
          const meta = v.s === 'downloading' ? `${Math.round(size * v.pct / 100)} / ${size} MiB · ${sp.toFixed(1)} MiB/s · ${rem}s left` : v.s === 'importing' ? 'Moving to /media/comics' : v.s === 'queued' ? 'Waiting for a slot' : `Imported · ${size} MiB`;
          return <li key={slot} data-activity-row className="h-[124px] overflow-hidden rounded-2xl border border-border bg-card p-3">
                <div className="flex gap-3">
                  <img src={COVERS.vinland} alt="" className="h-[72px] w-12 shrink-0 rounded-md object-cover" draggable={false} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                      <span data-demo={slot === 0 ? 'm-row-title' : undefined} className="truncate text-[15px] font-semibold">
                        {TITLE}
                      </span>
                      <span className="shrink-0 font-mono text-[12px] text-muted-foreground">Vol {v.n}</span>
                    </span>
                    <span className="mt-1 flex items-center gap-1.5">
                      <TypePill type="manga" size="xs" />
                      <Badge bg={m.bg} fg={m.fg} icon={m.icon} spin={v.s === 'importing'}>
                        {m.label}
                      </Badge>
                    </span>
                    <span className="mt-1.5 block truncate font-mono text-[11px] text-muted-foreground">{meta}</span>
                  </span>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--elevated-2)]">
                    <div className={`h-full rounded-full ${v.s === 'importing' ? 'animate-pulse' : ''}`} style={{
                  width: `${v.pct}%`,
                  background: m.bar
                }} />
                  </div>
                  <span className="w-9 text-right font-mono text-[11px] tnum">{v.pct}%</span>
                </div>
              </li>;
        })}
        </ul>
      </div>
    </div>;
}

/** The whole phone screen at 390 x 844 for the given moment. */
export function MobileScreen({
  t,
  vols
}: {
  t: number;
  vols: Vol[];
}) {
  const page = mPageAt(t);
  const active = vols.filter(v => v.s === 'downloading' || v.s === 'importing').length;
  const search = t >= T_DIALOG && t < T_ADD;
  const sheet = t >= T_MENU && t < T_ADD;
  const toast = t >= T_ADD && t < T_SERIES + 450;
  return <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--background)] text-foreground">
      <StatusBar platform="ios" />
      <div key={page} className="relative min-h-0 flex-1 fade-in">
        {page === 'library' && <LibraryScreen />}
        {page === 'series' && <SeriesScreen t={t} vols={vols} />}
        {page === 'home' && <HomeScreen active={active} />}
        {page === 'activity' && <ActivityScreen vols={vols} />}
      </div>
      {search && <SearchOverlay t={t} />}
      {sheet && <TitleSheet t={t} />}
      {toast && <div className="toast-in absolute inset-x-4 bottom-[112px] z-40 flex items-center gap-3 rounded-2xl border border-border bg-[var(--popover)] p-3 shadow-2xl">
          <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{
        background: 'var(--ok)',
        color: 'var(--on-type)'
      }}>
            <Check className="size-3.5" strokeWidth={3} />
          </span>
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">Added “{TITLE}”</span>
          <span data-demo="m-view" className="text-[14px] font-semibold text-primary">
            View series
          </span>
        </div>}
      <span className="absolute bottom-2 left-1/2 z-50 h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-foreground" />
    </div>;
}