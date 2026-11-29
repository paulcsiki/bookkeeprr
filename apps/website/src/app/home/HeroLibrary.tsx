'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, Search } from 'lucide-react';
import { COVERS, LINKS, type ContentType, type DotState } from './data';
import { BrowserChrome } from './frames';
import { AvailabilityLine, Cover, NewChip, StatusDot, TypePill, btnGhost, btnPrimary, scrollToId, useReducedMotion } from './ui';
import { useInView } from './useInView';

type HeroCard = {
  id: string;
  title: string;
  cover: string;
  type: ContentType;
};
const HERO_CARDS: HeroCard[] = [{
  id: 'vinland',
  title: 'Vinland Saga',
  cover: COVERS.vinland,
  type: 'manga'
}, {
  id: 'chainsaw',
  title: 'Chainsaw Man',
  cover: COVERS.chainsaw,
  type: 'manga'
}, {
  id: 'piranesi',
  title: 'Piranesi',
  cover: COVERS.piranesi,
  type: 'ebook'
}, {
  id: 'monstress',
  title: 'Monstress',
  cover: COVERS.monstress,
  type: 'comic'
}, {
  id: 'hailmary',
  title: 'Project Hail Mary',
  cover: COVERS.hailmary,
  type: 'audio'
}, {
  id: 'spice',
  title: 'Spice & Wolf',
  cover: COVERS.spice,
  type: 'novel'
}, {
  id: 'saga',
  title: 'Saga',
  cover: COVERS.saga,
  type: 'comic'
}, {
  id: 'witchhat',
  title: 'Witch Hat Atelier',
  cover: COVERS.witchhat,
  type: 'manga'
}];

/* Timeline in ms, one cycle. Cards drop in once; the status story repeats. */
const DROP_STAGGER = 110;
const DL_START = 1700;
const DL_END = 5600;
const FRESH_AT = 3300;
const IMPORT_AT = 6600;
const TOAST_END = 10200;
const CYCLE = 12500;
function cardState(id: string, t: number, reduced: boolean): {
  state: DotState;
  line: string;
  fresh?: boolean;
  animate?: boolean;
} {
  if (reduced) t = CYCLE - 1;
  switch (id) {
    case 'vinland':
      return t >= IMPORT_AT ? {
        state: 'complete',
        line: 'Complete',
        animate: true
      } : {
        state: 'missing',
        line: '1 missing · 96%'
      };
    case 'chainsaw':
      {
        if (t < DL_START) return {
          state: 'missing',
          line: '2 missing · 89%'
        };
        if (t < DL_END) {
          const pct = Math.min(99, Math.round((t - DL_START) / (DL_END - DL_START) * 100));
          return {
            state: 'downloading',
            line: `Downloading · ${pct}%`
          };
        }
        return {
          state: 'complete',
          line: 'Complete',
          animate: true
        };
      }
    case 'monstress':
      return t >= FRESH_AT ? {
        state: 'missing',
        line: '1 missing · 98%',
        fresh: true
      } : {
        state: 'complete',
        line: 'Complete'
      };
    case 'piranesi':
    case 'hailmary':
      return {
        state: 'complete',
        line: 'On disk'
      };
    case 'witchhat':
      return {
        state: 'missing',
        line: '1 missing · 92%'
      };
    default:
      return {
        state: 'complete',
        line: 'Complete'
      };
  }
}
export function LiveLibrary() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, {
    margin: '0px',
    threshold: 0.05
  });
  const [t, setT] = useState(0);
  const [cycle, setCycle] = useState(0);
  const last = useRef<number | null>(null);
  const tRef = useRef(0);
  useEffect(() => {
    if (reduced || !inView) {
      last.current = null;
      return;
    }
    let raf = 0;
    const loop = (now: number) => {
      if (last.current === null) last.current = now;
      const dt = Math.min(100, now - last.current);
      last.current = now;
      tRef.current += dt;
      if (tRef.current >= CYCLE) {
        tRef.current = 0;
        setCycle(c => c + 1);
      }
      setT(tRef.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      last.current = null;
    };
  }, [reduced, inView]);
  const dl = cardState('chainsaw', t, reduced);
  const dlPct = reduced ? 100 : t < DL_START ? 0 : t < DL_END ? Math.round((t - DL_START) / (DL_END - DL_START) * 100) : 100;
  const toast = reduced ? false : t >= IMPORT_AT && t < TOAST_END;
  return <div ref={ref} className="relative min-w-0">
      <p className="sr-only">An example bookkeeprr library of manga, comics, light novels, ebooks and audiobooks. A new volume is found, downloads through qBittorrent and is imported, and a notice confirms the import.</p>
      <div aria-hidden="true">
      <BrowserChrome>
        {/* toolbar */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
          <span className="font-display text-[17px] font-semibold text-foreground">Library</span>
          <span className="font-mono text-[12px] text-muted-foreground tnum">148 series</span>
          <div className="ml-auto hidden h-8 w-48 items-center gap-2 rounded-full border border-border bg-[var(--sunken)] px-3 text-[12.5px] text-muted-foreground sm:flex">
            <Search className="size-3.5" aria-hidden /> Search library
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-border bg-[var(--sunken)] px-2.5 py-1 font-mono text-[11.5px] text-muted-foreground">
            <span className="size-1.5 rounded-full" style={{
            background: 'var(--ok)'
          }} /> Watching
          </div>
        </div>
        {/* grid */}
        <div className="grid grid-cols-3 gap-x-3 gap-y-5 p-4 sm:grid-cols-4 sm:gap-x-4 sm:p-5">
          {HERO_CARDS.map((c, i) => {
          const s = cardState(c.id, t, reduced);
          return <div key={c.id} className={`min-w-0 ${reduced ? '' : 'drop'} ${i >= 6 ? 'hidden sm:block' : ''}`} style={{
            animationDelay: `${280 + i * DROP_STAGGER}ms`
          }}>
                <div data-tile className="relative aspect-[2/3] overflow-hidden rounded-xl shadow-lg shadow-black/30">
                  <Cover src={c.cover} title={c.title} className="h-full w-full" />
                  <div className="absolute left-1.5 top-1.5">
                    <TypePill type={c.type} size="xs" />
                  </div>
                  <div data-tile-badge className="absolute right-1.5 top-1.5 flex items-center gap-1">
                    {s.fresh && <NewChip small />}
                    <StatusDot key={`${c.id}-${cycle}-${s.state}-${s.fresh ? 1 : 0}`} state={s.state} fresh={s.fresh} size="sm" animate={s.animate} />
                  </div>
                  {s.state === 'downloading' && <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                      <div className="h-full" style={{
                  width: `${dlPct}%`,
                  background: 'var(--info)'
                }} />
                    </div>}
                </div>
                <div className="mt-2 truncate text-[13px] font-medium leading-4 text-foreground">{c.title}</div>
                <AvailabilityLine state={s.state} text={s.line} small />
              </div>;
        })}
        </div>
        {/* activity strip */}
        <div className="flex items-center gap-3 border-t border-border bg-[var(--sunken)] px-4 py-3 sm:px-5">
          <ArrowDownBadge state={dl.state} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-[13px] text-foreground">Chainsaw Man · Vol 19</span>
              <span className="shrink-0 font-mono text-[12px] text-muted-foreground tnum">{dlPct >= 100 ? 'Imported' : dlPct === 0 ? 'Queued' : `qBittorrent · ${dlPct}%`}</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--elevated-2)]">
              <div className="h-full rounded-full" style={{
              width: `${dlPct}%`,
              background: dlPct >= 100 ? 'var(--ok)' : 'var(--info)'
            }} />
            </div>
          </div>
        </div>
      </BrowserChrome>

      {toast && <div className="toast-in absolute -bottom-12 right-3 z-10 flex max-w-[calc(100%-24px)] items-center gap-3 rounded-xl border border-border bg-[var(--elevated-2)] py-2.5 pl-2.5 pr-4 shadow-deep sm:-right-5">
          <Cover src={COVERS.vinland} title="Vinland Saga" className="h-11 w-[30px] shrink-0 rounded" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-foreground">
              <StatusDot state="complete" size="xs" /> <span className="truncate">Vinland Saga · Vol 28 imported</span>
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">/media/Manga/Vinland Saga</div>
          </div>
        </div>}
      </div>
    </div>;
}
function ArrowDownBadge({
  state
}: {
  state: DotState;
}) {
  return <StatusDot state={state === 'downloading' ? 'downloading' : state === 'complete' ? 'complete' : 'missing'} size="md" />;
}

/** The hero buttons: scroll to the self-host steps, or scroll to the demo and start it. */
export function HeroCtas() {
  return <>
      <button type="button" onClick={() => scrollToId('self-host')} className={btnPrimary}>
        Self-host it <ArrowRight className="size-4" aria-hidden />
      </button>
      <a href={LINKS.demo} onClick={e => {
      e.preventDefault();
      scrollToId('demo');
      window.dispatchEvent(new Event('bk-demo-play'));
    }} className={btnGhost}>
        <Play className="size-4" aria-hidden /> Live demo
      </a>
    </>;
}
