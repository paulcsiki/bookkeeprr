'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Compass, Eye, FileText, Headphones, Pause, Play, RefreshCw, Search, Server, X } from 'lucide-react';
import { COVERS, TYPES, TYPE_VAR, type ContentType } from './data';
import { StatusBar, TabletBezel } from './frames';
import { Chip, Cover, MiniCard, Reveal, SectionHead, StatusDot, useReducedMotion, useTicker } from './ui';
import { useInView } from './useInView';

/** The design's default observer: start a little before the fold line. */
const LOOP_VIEW = { margin: '0px 0px -10% 0px', threshold: 0.05 };

/* ------------------------------------------------------------------ Content types */

export function ContentTypes() {
  const [active, setActive] = useState<ContentType>('manga');
  const info = TYPES.find(t => t.key === active)!;
  const idx = TYPES.findIndex(t => t.key === active);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = TYPES[(idx + (e.key === 'ArrowRight' ? 1 : TYPES.length - 1)) % TYPES.length]!;
    setActive(next.key);
    document.getElementById(`type-tab-${next.key}`)?.focus();
  };
  return <section id="features" className="scroll-mt-16 py-20 lg:py-28" aria-labelledby="types-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <SectionHead eyebrow="Five content types" title={<span id="types-title">Each kind of book is handled as itself.</span>} body="A manga volume, a comic issue and an audiobook are tracked differently, named differently and come from different metadata. bookkeeprr keeps a separate model for each." />
        <Reveal delay={120} className="mt-10">
          <div role="tablist" aria-label="Content type" onKeyDown={onKey} className="hide-scroll -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {TYPES.map(t => {
            const on = t.key === active;
            return <button key={t.key} id={`type-tab-${t.key}`} role="tab" type="button" aria-selected={on} aria-controls="type-panel" tabIndex={on ? 0 : -1} onClick={() => setActive(t.key)} className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[14.5px] font-medium transition ${on ? 'border-transparent' : 'border-border bg-[var(--elevated)] text-foreground hover:bg-[var(--elevated-2)]'}`} style={on ? {
              background: TYPE_VAR[t.key],
              color: 'var(--on-type)'
            } : undefined}>
                  {!on && <span className="size-2 rounded-full" style={{
                background: TYPE_VAR[t.key]
              }} aria-hidden />}
                  {t.tab}
                </button>;
          })}
          </div>
        </Reveal>

        <Reveal delay={160} className="mt-6">
          <div id="type-panel" role="tabpanel" aria-labelledby={`type-tab-${active}`} className="surface overflow-hidden rounded-2xl">
            <div key={active} className="fade-in grid gap-0 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <div className="relative p-6 sm:p-8">
                <div className="pointer-events-none absolute inset-0 opacity-[0.12]" style={{
                background: `radial-gradient(70% 80% at 20% 10%, ${TYPE_VAR[active]}, transparent 70%)`
              }} aria-hidden />
                <h3 className="relative text-[24px] font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-[28px]">{info.headline}</h3>
                <p className="relative mt-3 max-w-[520px] text-[15.5px] leading-[1.6] text-muted-foreground">{info.body}</p>
                <div className="relative mt-8 grid max-w-[520px] grid-cols-3 gap-4">
                  {info.cards.map((c, i) => <div key={c.title} className="drop" style={{
                  animationDelay: `${i * 90}ms`
                }}>
                      <MiniCard title={c.title} cover={c.cover} state={c.state} line={c.line} fresh={!!c.fresh} size="sm" />
                    </div>)}
                </div>
              </div>
              <dl className="grid content-start gap-0 border-t border-border bg-[var(--sunken)] p-6 sm:p-8 lg:border-l lg:border-t-0">
                <Fact label="Tracks">
                  <span className="text-[15px] text-foreground">{info.tracks}</span>
                </Fact>
                <Fact label="Formats">
                  <div className="flex flex-wrap gap-1.5">{info.formats.map(f => <Chip key={f}>{f}</Chip>)}</div>
                </Fact>
                <Fact label="Metadata">
                  <div className="flex flex-wrap gap-1.5">{info.metadata.map(f => <Chip key={f}>{f}</Chip>)}</div>
                </Fact>
                <Fact label="Grabbed from">
                  <span className="text-[15px] text-foreground">{info.sources}</span>
                </Fact>
                <Fact label="Lands as" last>
                  <code className="block rounded-lg border border-border bg-[var(--background)] px-3 py-2 font-mono text-[12.5px] text-foreground/90">{info.file.split('/').map((seg, i, a) => <span key={i}>{seg}{i < a.length - 1 && <>/<wbr /></>}</span>)}</code>
                </Fact>
              </dl>
            </div>
          </div>
        </Reveal>
      </div>
    </section>;
}
function Fact({
  label,
  children,
  last = false
}: {
  label: string;
  children: ReactNode;
  last?: boolean;
}) {
  return <div className={`grid gap-2 py-4 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center ${last ? '' : 'border-b border-border'}`}>
      <dt className="eyebrow">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>;
}

/* ------------------------------------------------------------------ How it works */

const PHASES = [{
  col: 0,
  caption: 'AniList lists Vinland Saga Vol 28'
}, {
  col: 0,
  caption: 'Nyaa has a matching release'
}, {
  col: 1,
  caption: 'Passes the quality profile, gets its name'
}, {
  col: 1,
  caption: 'Sent to qBittorrent'
}, {
  col: 2,
  caption: 'Imported into the library'
}, {
  col: 2,
  caption: 'Open in the reader'
}];
export function HowItWorks() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, LOOP_VIEW);
  const [phase, setPhase] = useState(0);
  useTicker(inView && !reduced, 1500, () => setPhase(p => (p + 1) % PHASES.length));
  const p = reduced ? PHASES.length - 1 : phase;
  const phaseNow = PHASES[p]!;
  const col = phaseNow.col;
  const pos = ['16.66%', '50%', '83.33%'][col];
  const lit = (n: number) => reduced ? false : p === n;
  return <section className="py-20 lg:py-28" aria-labelledby="how-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <SectionHead eyebrow="How it works" title={<span id="how-title">You add a series once. The rest happens while you read something else.</span>} />
        <div ref={ref} className="relative mt-14">
          {/* track (desktop) */}
          <div className="relative mb-6 hidden h-10 lg:block" aria-hidden>
            <div className="pipe-track absolute left-[16.66%] right-[16.66%] top-1/2 h-px" />
            <div className="pipe-fill absolute left-[16.66%] top-1/2 h-px" style={{
            width: `calc(${pos} - 16.66%)`
          }} />
            {[0, 1, 2].map(i => <span key={i} className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors duration-500 ${i <= col ? 'border-primary bg-primary' : 'border-border bg-[var(--background)]'}`} style={{
            left: ['16.66%', '50%', '83.33%'][i]
          }} />)}
            <span className="pipe-token absolute top-1/2 inline-flex h-8 -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-primary pl-1 pr-3 text-[12.5px] font-semibold text-primary-foreground shadow-deep" style={{
            left: pos
          }}>
              <Cover src={COVERS.vinland} title="Vinland Saga" className="h-6 w-4 rounded-sm" />
              Vol 28
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Stage title="Watch" icon={<Eye className="size-4" aria-hidden />} active={col === 0 && !reduced} body="Metadata providers tell bookkeeprr when a new volume, issue or book is out. It then searches your indexers for a release that matches.">
              <div className="eyebrow mb-2">Metadata</div>
              <div className="flex flex-wrap gap-1.5">
                <Chip lit={lit(0)}>AniList</Chip>
                <Chip>MangaDex</Chip>
                <Chip>ComicVine</Chip>
                <Chip>Google Books</Chip>
                <Chip>Audnex</Chip>
              </div>
              <div className="eyebrow mb-2 mt-4">Indexers</div>
              <div className="flex flex-wrap gap-1.5">
                <Chip lit={lit(1)}>Nyaa</Chip>
                <Chip>Prowlarr</Chip>
                <Chip>MyAnonaMouse</Chip>
              </div>
            </Stage>
            <Stage title="Grab" icon={<RefreshCw className="size-4" aria-hidden />} active={col === 1 && !reduced} body="Every result is checked against your quality profile. The best one goes to your download client and is renamed with the template for its type.">
              <div className={`rounded-xl border p-3 transition-colors duration-300 ${lit(2) ? 'node-lit' : 'border-border bg-[var(--sunken)]'}`}>
                <div className="flex items-center justify-between text-[13px] text-foreground">
                  <span>Quality profile</span>
                  <span className="font-mono text-[12px] text-muted-foreground">Manga · Digital</span>
                </div>
                <div className="mt-2 truncate font-mono text-[12px] text-muted-foreground">Vinland Saga v28.cbz</div>
              </div>
              <div className="eyebrow mb-2 mt-4">Download clients</div>
              <div className="flex flex-wrap gap-1.5">
                <Chip lit={lit(3)}>qBittorrent</Chip>
                <Chip>rTorrent</Chip>
                <Chip>Suwayomi</Chip>
              </div>
            </Stage>
            <Stage title="Read" icon={<BookOpen className="size-4" aria-hidden />} active={col === 2 && !reduced} body="When the download finishes it is imported into your library. Open it in the reader on the web or in the apps, and pick up where you stopped.">
              <div className={`flex items-center gap-3 rounded-xl border p-3 transition-colors duration-300 ${lit(4) ? 'node-lit' : 'border-border bg-[var(--sunken)]'}`}>
                <Cover src={COVERS.vinland} title="Vinland Saga" className="h-12 w-8 shrink-0 rounded" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] text-foreground">Vinland Saga</div>
                  <div className="font-mono text-[12px] text-muted-foreground">Complete</div>
                </div>
                <StatusDot state="complete" size="sm" />
              </div>
              <div className={`mt-2 flex items-center gap-2 rounded-xl border p-3 text-[13.5px] transition-colors duration-300 ${lit(5) ? 'node-lit text-foreground' : 'border-border bg-[var(--sunken)] text-muted-foreground'}`}>
                <BookOpen className="size-4" aria-hidden /> Open in reader
                <span className="ml-auto font-mono text-[12px]">Vol 28</span>
              </div>
            </Stage>
          </div>
          <p className="sr-only">The animation follows one new volume, Vinland Saga Vol 28, from Watch to Grab to Read.</p>
          <p className="mt-6 text-center font-mono text-[13px] text-muted-foreground" aria-hidden="true">
            <span className="text-primary">{reduced ? 'Done' : 'Now'}</span> · {phaseNow.caption}
          </p>
        </div>
      </div>
    </section>;
}
function Stage({
  title,
  icon,
  body,
  active,
  children
}: {
  title: string;
  icon: ReactNode;
  body: string;
  active: boolean;
  children: ReactNode;
}) {
  return <div className={`surface rounded-2xl p-6 transition-[border-color,transform] duration-500 ${active ? 'lg:-translate-y-1' : ''}`} style={active ? {
    borderColor: 'var(--primary)'
  } : undefined}>
      <div className="flex items-center gap-2.5">
        <span className={`grid size-8 place-items-center rounded-full transition-colors duration-500 ${active ? 'bg-primary text-primary-foreground' : 'bg-[var(--elevated-2)] text-foreground'}`}>{icon}</span>
        <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">{title}</h3>
      </div>
      <p className="mt-3 text-[15px] leading-[1.6] text-muted-foreground">{body}</p>
      <div className="mt-5">{children}</div>
    </div>;
}

/* ------------------------------------------------------------------ Suwayomi */

const CHAPTERS = [141, 142, 143, 144, 145, 146, 147, 148];
// 8 arrivals, a beat, bundle, seal, hold
const SW_STEPS = 16;
export function Suwayomi() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, LOOP_VIEW);
  const [step, setStep] = useState(0);
  useTicker(inView && !reduced, 520, () => setStep(s => (s + 1) % SW_STEPS));
  const s = reduced ? 12 : step;
  const arrived = Math.min(8, s);
  const bundling = s >= 9;
  const sealed = s >= 10;
  return <section className="relative overflow-hidden border-y border-border bg-[var(--sunken)] py-20 lg:py-28" aria-labelledby="sw-title">
      <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <SectionHead eyebrow="Suwayomi" title={<span id="sw-title">When the torrents run dry.</span>} body="Some manga and comics only ever turn up as chapters. bookkeeprr always tries your torrent indexers first. When nothing matches, it asks your Suwayomi server for the chapters, from the sources you installed there." />
          <Reveal delay={160}>
            <ul className="mt-8 space-y-4">
              {[['Torrents first', 'Suwayomi is only asked when your indexers come back empty.'], ['One file per volume', 'Chapters are bundled into a single volume CBZ once every chapter of that volume is on disk.'], ['Your place is kept', 'Reading position moves from the chapter files to the new volume.'], ['Browse it from Discover', 'Search and browse your Suwayomi sources next to the metadata providers.']].map(([t, b]) => <li key={t} className="flex gap-3">
                  <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  </span>
                  <div>
                    <div className="text-[15.5px] font-medium text-foreground">{t}</div>
                    <div className="text-[14.5px] leading-[1.55] text-muted-foreground">{b}</div>
                  </div>
                </li>)}
            </ul>
          </Reveal>
        </div>

        <Reveal delay={120}>
          <p className="sr-only">The animation shows a search for Chainsaw Man Vol 17 with no torrent results. Suwayomi downloads its 8 chapters, they are bundled into one volume file, and the reading position moves from chapter 144 page 12 to Vol 17 page 74.</p>
          <div ref={ref} className="surface shadow-deep rounded-2xl p-4 sm:p-6" aria-hidden="true">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-[var(--elevated-2)] px-2.5 font-mono text-[12px] text-muted-foreground">
                <Search className="size-3.5" aria-hidden /> Torrents · Chainsaw Man Vol 17
              </span>
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-mono text-[12px] font-semibold" style={{
              background: 'var(--err)',
              color: 'var(--on-type)'
            }}>
                <X className="size-3.5" strokeWidth={3} aria-hidden /> No results
              </span>
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary px-2.5 font-mono text-[12px] font-semibold text-primary-foreground">
                <Server className="size-3.5" aria-hidden /> Suwayomi · {arrived} of 8
              </span>
            </div>

            <div className="relative mt-5 h-[230px] sm:h-[280px]" aria-hidden>
              {CHAPTERS.map((c, i) => {
              const here = i < arrived;
              const left = bundling ? '76%' : `${i % 4 * 17.5}%`;
              const top = bundling ? '18%' : i < 4 ? '0%' : '52%';
              return <div key={c} className={`chap absolute flex h-[46%] w-[15%] flex-col justify-between rounded-lg border p-2 ${here ? 'border-border bg-[var(--elevated-2)]' : 'border-dashed border-border bg-transparent'}`} style={{
                left,
                top,
                opacity: bundling ? 0 : here ? 1 : 0.4,
                transform: bundling ? `scale(0.6) rotate(${(i - 4) * 2}deg)` : here ? 'none' : 'translateY(8px)',
                transitionDelay: bundling ? `${i * 45}ms` : '0ms'
              }}>
                    <FileText className="size-4 text-muted-foreground" />
                    <div>
                      <div className="font-mono text-[11px] font-semibold text-foreground sm:text-[12.5px]">Ch {c}</div>
                      <div className="mt-1 flex items-center gap-1 font-mono text-[9.5px] text-muted-foreground sm:text-[10.5px]">
                        {here ? <Check className="size-3" style={{
                      color: 'var(--ok)'
                    }} strokeWidth={3} /> : null}
                        {here ? 'on disk' : 'waiting'}
                      </div>
                    </div>
                  </div>;
            })}
              <div className="absolute right-0 top-0 h-full w-[22%] min-w-[80px]">
                <div className={`relative h-full overflow-hidden rounded-xl border transition-all duration-500 ${sealed ? 'border-transparent shadow-deep' : 'border-dashed border-border'}`} style={{
                transform: sealed ? 'none' : 'scale(0.96)'
              }}>
                  {sealed ? <div className="fade-in absolute inset-0">
                      <Cover src={COVERS.chainsaw} title="Chainsaw Man" className="h-full w-full" />
                      <div className="absolute right-1.5 top-1.5">
                        <StatusDot state="complete" size="sm" animate />
                      </div>
                    </div> : <div className="grid h-full place-items-center p-2 text-center font-mono text-[11.5px] text-muted-foreground">Vol 17</div>}
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="font-mono text-[13px] text-foreground">{sealed ? 'Chainsaw Man Vol 17.cbz' : bundling ? 'Bundling chapters' : arrived < 8 ? 'Downloading chapters' : 'Every chapter on disk'}</span>
              <span className="font-mono text-[12px] text-muted-foreground tnum">{sealed ? '8 chapters, 1 file' : `${arrived} / 8`}</span>
            </div>

            <div className="mt-5 rounded-xl border border-border bg-[var(--sunken)] p-3">
              <div className="flex items-center justify-between font-mono text-[12px] text-muted-foreground">
                <span>Reading position</span>
                <span className="text-foreground">{sealed ? 'Vol 17 · page 74' : 'Ch 144 · page 12'}</span>
              </div>
              <div className="relative mt-3 h-2">
                <div className="absolute inset-0 flex gap-[3px]">
                  {CHAPTERS.map((c, i) => <div key={c} className="h-full flex-1 bg-[var(--elevated-2)] transition-all duration-500" style={{
                  borderRadius: sealed ? i === 0 ? '999px 0 0 999px' : i === 7 ? '0 999px 999px 0' : 0 : 999,
                  marginRight: sealed ? -3 : 0
                }} />)}
                </div>
                <div className="absolute left-0 top-0 h-full rounded-full bg-primary transition-all duration-700" style={{
                width: sealed ? '42%' : '40.5%'
              }} />
                <div className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--card)] bg-primary transition-all duration-700" style={{
                left: sealed ? '42%' : '40.5%'
              }} />
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>;
}

/* ------------------------------------------------------------------ Reader */

const READER_THEMES = [{
  key: 'paper',
  label: 'Paper'
}, {
  key: 'sepia',
  label: 'Sepia'
}, {
  key: 'dark',
  label: 'Dark'
}, {
  key: 'oled',
  label: 'OLED'
}] as const;
const PAGES = [['It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.', 'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.'], ['"My dear Mr. Bennet," said his lady to him one day, "have you heard that Netherfield Park is let at last?"', 'Mr. Bennet replied that he had not.', '"But it is," returned she; "for Mrs. Long has just been here, and she told me all about it."'], ['Mr. Bennet made no answer.', '"Do you not want to know who has taken it?" cried his wife impatiently.', '"You want to tell me, and I have no objection to hearing it."', 'This was invitation enough.']];
const AUDIO_CHAPTERS = [{
  name: 'Chapter 4',
  len: 1460
}, {
  name: 'Chapter 5',
  len: 1925
}, {
  name: 'Chapter 6',
  len: 1690
}, {
  name: 'Chapter 7',
  len: 2210
}];
function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
export function Reader() {
  const [theme, setTheme] = useState<(typeof READER_THEMES)[number]['key']>('sepia');
  const [size, setSize] = useState(18);
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const turn = (d: 1 | -1) => {
    setDir(d === 1 ? 'fwd' : 'back');
    setPage(p => Math.max(0, Math.min(PAGES.length - 1, p + d)));
  };
  const [playing, setPlaying] = useState(false);
  const [chap, setChap] = useState(1);
  const [pos, setPos] = useState(612);
  useTicker(playing, 1000, () => {
    if (pos + 1 >= AUDIO_CHAPTERS[chap]!.len) {
      if (chap < AUDIO_CHAPTERS.length - 1) {
        setChap(chap + 1);
        setPos(0);
      } else setPlaying(false);
    } else setPos(pos + 1);
  });
  const pageNum = 12 + page;
  const chapNow = AUDIO_CHAPTERS[chap]!;
  return <section className="py-20 lg:py-28" aria-labelledby="reader-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <SectionHead eyebrow="Built-in reader" title={<span id="reader-title">Read it where it lands.</span>} body="Ebooks in EPUB, MOBI, AZW3 and PDF open with your theme, type size and spacing. Manga and comics get a page reader, audiobooks a player with chapters. Your progress follows you between devices." />
        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Reveal>
            <TabletBezel>
              <div className="bg-[var(--card)]">
                <StatusBar platform="ios" variant="tablet" />
              </div>
              <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-medium text-foreground">Pride and Prejudice</div>
                  <div className="font-mono text-[11.5px] text-muted-foreground">EPUB · Chapter 1</div>
                </div>
                <div role="radiogroup" aria-label="Reader theme" className="ml-auto flex rounded-full border border-border bg-[var(--sunken)] p-0.5">
                  {READER_THEMES.map(t => <button key={t.key} type="button" role="radio" aria-checked={theme === t.key} onClick={() => setTheme(t.key)} className={`h-7 rounded-full px-3 text-[12.5px] font-medium transition ${theme === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                      {t.label}
                    </button>)}
                </div>
              </div>
              <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
                <span className="text-[12px] text-muted-foreground" aria-hidden>
                  A
                </span>
                <input type="range" min={14} max={24} step={1} value={size} onChange={e => setSize(Number(e.target.value))} aria-label="Text size" className="w-full max-w-[220px]" />
                <span className="text-[18px] text-muted-foreground" aria-hidden>
                  A
                </span>
                <span className="font-mono text-[12px] text-muted-foreground tnum">{size}px</span>
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11.5px] font-semibold" style={{
                background: 'var(--ok)',
                color: 'var(--on-type)'
              }}>
                  <RefreshCw className="size-3" aria-hidden /> Synced
                </span>
              </div>
              <div className={`reader-page rd-${theme} relative`}>
                <button type="button" onClick={() => turn(-1)} disabled={page === 0} aria-label="Previous page" className="absolute inset-y-0 left-0 z-[1] w-1/3 cursor-w-resize disabled:cursor-default" />
                <button type="button" onClick={() => turn(1)} disabled={page === PAGES.length - 1} aria-label="Next page" className="absolute inset-y-0 right-0 z-[1] w-1/3 cursor-e-resize disabled:cursor-default" />
                <div key={page} className={`${dir === 'fwd' ? 'turn-fwd' : 'turn-back'} mx-auto h-[340px] max-w-[560px] overflow-hidden px-6 py-8 sm:h-[380px] sm:px-10`} style={{
                fontSize: size,
                lineHeight: 1.65
              }}>
                  {PAGES[page]!.map((para, i) => <p key={i} className="mb-4 last:mb-0">
                      {para}
                    </p>)}
                </div>
                <div className="flex items-center gap-3 px-6 pb-4 font-mono text-[12px] opacity-70 sm:px-10">
                  <button type="button" onClick={() => turn(-1)} disabled={page === 0} className="relative z-[2] grid size-7 place-items-center rounded-full disabled:opacity-30" aria-label="Previous page">
                    <ChevronLeft className="size-4" />
                  </button>
                  <div className="h-1 flex-1 overflow-hidden rounded-full" style={{
                  background: 'currentColor',
                  opacity: 0.25
                }}>
                    <div className="h-full" style={{
                    width: `${pageNum / 384 * 100}%`,
                    background: 'currentColor'
                  }} />
                  </div>
                  <span className="tnum">Page {pageNum} of 384</span>
                  <button type="button" onClick={() => turn(1)} disabled={page === PAGES.length - 1} className="relative z-[2] grid size-7 place-items-center rounded-full disabled:opacity-30" aria-label="Next page">
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              </div>
            </TabletBezel>
          </Reveal>

          <div className="grid content-start gap-4">
            <Reveal delay={80}>
              <div className="surface rounded-2xl p-5">
                <div className="flex items-center gap-3">
                  <Cover src={COVERS.hailmary} title="Project Hail Mary" className="h-[72px] w-12 shrink-0 rounded-md shadow-lg shadow-black/30" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Headphones className="size-3.5 text-muted-foreground" aria-hidden />
                      <span className="eyebrow">Audiobook · M4B</span>
                    </div>
                    <div className="mt-1 truncate text-[15px] font-medium text-foreground">Project Hail Mary</div>
                    <div className="font-mono text-[12px] text-muted-foreground tnum">
                      {chapNow.name} · {clock(pos)} / {clock(chapNow.len)}
                    </div>
                  </div>
                  <button type="button" onClick={() => setPlaying(p => !p)} aria-label={playing ? 'Pause' : 'Play'} className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition hover:brightness-110 active:scale-95">
                    {playing ? <Pause className="size-5" aria-hidden /> : <Play className="size-5 translate-x-px" aria-hidden />}
                  </button>
                </div>
                <div className="mt-4 h-1 overflow-hidden rounded-full bg-[var(--elevated-2)]">
                  <div className="h-full bg-primary transition-[width] duration-1000 ease-linear" style={{
                  width: `${pos / chapNow.len * 100}%`
                }} />
                </div>
                <ul className="mt-4 grid gap-1" aria-label="Chapters, from the file">
                  {AUDIO_CHAPTERS.map((c, i) => <li key={c.name}>
                      <button type="button" onClick={() => {
                    setChap(i);
                    setPos(0);
                  }} aria-current={i === chap} className={`flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13.5px] transition ${i === chap ? 'bg-[var(--elevated-2)] text-foreground' : 'text-muted-foreground hover:bg-[var(--hover)] hover:text-foreground'}`}>
                        <span className={`size-1.5 shrink-0 rounded-full ${i === chap ? 'bg-primary' : 'bg-[var(--border)]'}`} aria-hidden />
                        {c.name}
                        <span className="ml-auto font-mono text-[12px] tnum">{clock(c.len)}</span>
                      </button>
                    </li>)}
                </ul>
                <p className="mt-3 text-[13px] text-muted-foreground">Chapters embedded in M4B files are read straight from the file.</p>
              </div>
            </Reveal>
            <Reveal delay={140}>
              <div className="surface flex gap-4 rounded-2xl p-5">
                <div className="relative h-[92px] w-[124px] shrink-0">
                  <Cover src={COVERS.witchhat} title="Witch Hat Atelier" className="absolute left-0 top-0 h-[92px] w-[62px] rounded-l-md" />
                  <Cover src={COVERS.vinland} title="Vinland Saga" className="absolute left-[62px] top-0 h-[92px] w-[62px] rounded-r-md" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-medium text-foreground">Manga and comics</div>
                  <p className="mt-1 text-[13.5px] leading-[1.55] text-muted-foreground">A page reader for CBZ and CBR, with the same progress sync as books.</p>
                </div>
              </div>
            </Reveal>
            <Reveal delay={200}>
              <div className="surface flex items-center gap-3 rounded-2xl p-5">
                <Compass className="size-5 shrink-0 text-primary" aria-hidden />
                <p className="text-[13.5px] leading-[1.55] text-muted-foreground">
                  Stop on page {pageNum} in the browser, open the app on your phone and it is on page {pageNum} there too.
                </p>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>;
}