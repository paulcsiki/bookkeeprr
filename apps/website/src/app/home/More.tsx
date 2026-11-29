'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Bell, Bot, Calendar, Check, ChevronDown, Code, Copy, FolderInput, KeyRound, Moon, Palette, Plus, RefreshCw, ScrollText, Search, SlidersHorizontal, Star, Sun, Terminal, Users } from 'lucide-react';
import { COVERS, FAQ, LINKS, NAV, THEMES, composeFor, versionLabel, type Mode, type ThemeCls } from './data';
import { useAppVersion } from '../components/VersionProvider';
import { Chip, Cover, Logo, NewChip, Reveal, SectionHead, StatusDot, TypePill, btnGhost, btnPrimary, scrollToId } from './ui';

/* ------------------------------------------------------------------ Everything else */

function Tile({
  icon,
  title,
  body,
  className = '',
  children,
  delay = 0
}: {
  icon: ReactNode;
  title: string;
  body: ReactNode;
  className?: string;
  children?: ReactNode;
  delay?: number;
}) {
  return <Reveal delay={delay} className={`surface flex min-w-0 flex-col rounded-2xl p-5 sm:p-6 ${className}`}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--elevated-2)] text-primary">{icon}</span>
        <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
      </div>
      <p className="mt-3 text-[14.5px] leading-[1.6] text-muted-foreground">{body}</p>
      {children && <div className="mt-5 flex-1">{children}</div>}
    </Reveal>;
}
const RESULTS = [{
  name: 'Vinland Saga v28 (Digital)',
  meta: 'CBZ · 212 MB · 41 seeders',
  verdict: 'Accepted',
  tone: 'ok' as const
}, {
  name: 'Vinland Saga v28 (Scan)',
  meta: 'CBR · 180 MB · 9 seeders',
  verdict: 'Below cutoff',
  tone: 'warn' as const
}, {
  name: 'Vinland Saga v1-28 Pack',
  meta: 'CBZ · 4.6 GB · 12 seeders',
  verdict: 'Already owned',
  tone: 'muted' as const
}];
export function Everything({
  theme,
  mode,
  onTheme,
  onToggleMode
}: {
  theme: ThemeCls;
  mode: Mode;
  onTheme: (t: ThemeCls) => void;
  onToggleMode: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [readOnly, setReadOnly] = useState(true);
  const [approved, setApproved] = useState(false);
  const current = THEMES.find(t => t.cls === theme)!;
  return <section className="py-20 lg:py-28" aria-labelledby="more-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <SectionHead eyebrow="Everything else" title={<span id="more-title">The parts you only notice when they are missing.</span>} />
        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
          {/* Themes */}
          <Reveal className="surface flex min-w-0 flex-col rounded-2xl p-5 sm:p-6 md:col-span-6 lg:col-span-6 lg:row-span-2">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg bg-[var(--elevated-2)] text-primary">
                <Palette className="size-4" aria-hidden />
              </span>
              <h3 className="text-[17px] font-semibold text-foreground">Eight accent themes</h3>
            </div>
            <p className="mt-3 text-[14.5px] leading-[1.6] text-muted-foreground">Pick one and the whole interface takes the colour, this page included. Content-type colours and status colours stay put.</p>
            <div role="radiogroup" aria-label="Accent theme" className="mt-6 grid grid-cols-4 gap-2 sm:gap-3">
              {THEMES.map(t => {
              const on = t.cls === theme;
              return <button key={t.cls} type="button" role="radio" aria-checked={on} onClick={() => onTheme(t.cls)} className={`group flex flex-col items-center gap-2 rounded-xl border p-3 transition ${on ? 'border-primary bg-[var(--elevated-2)]' : 'border-border hover:bg-[var(--hover)]'}`}>
                    <span className={`bk-home ${t.cls} grid size-9 place-items-center rounded-full !bg-transparent`} data-mode={t.mode ?? undefined}>
                      <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground ring-1 ring-[var(--border)] transition group-hover:scale-105">{on && <Check className="size-4" strokeWidth={3} aria-hidden />}</span>
                    </span>
                    <span className="text-[13px] font-medium text-foreground">{t.name}</span>
                    <span className="-mt-1.5 font-mono text-[10.5px] text-muted-foreground">{t.note}</span>
                  </button>;
            })}
            </div>
            <div className="mt-6 flex flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
                <span className="mr-1 font-mono text-[11.5px] text-muted-foreground">Never retinted</span>
                {(['manga', 'comic', 'novel', 'ebook', 'audio'] as const).map(t => <TypePill key={t} type={t} size="xs" />)}
                <span className="ml-auto flex items-center gap-1">
                  <StatusDot state="complete" size="xs" />
                  <StatusDot state="missing" size="xs" />
                  <StatusDot state="downloading" size="xs" />
                  <StatusDot state="error" size="xs" />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-[var(--sunken)] p-4">
                <span className="relative">
                  <Cover src={COVERS.witchhat} title="Witch Hat Atelier" className="h-[72px] w-12 rounded-md" />
                  <span className="absolute -right-2 -top-2">
                    <StatusDot state="missing" fresh size="sm" />
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[14px] font-medium text-foreground">
                    Witch Hat Atelier <NewChip small />
                  </div>
                  <div className="font-mono text-[12px] text-muted-foreground">Now using {current.name}</div>
                </div>
                <span className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground">Read</span>
              </div>
            </div>
          </Reveal>

          {/* Quality + interactive search */}
          <Tile delay={60} className="md:col-span-6 lg:col-span-6" icon={<SlidersHorizontal className="size-4" aria-hidden />} title="Quality profiles and interactive search" body="Say which formats and sources you want per content type. Or search by hand and see why each release was accepted or turned down.">
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-[var(--sunken)]">
              {RESULTS.map((r, i) => <li key={r.name} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] text-foreground">{r.name}</div>
                    <div className="truncate font-mono text-[11.5px] text-muted-foreground">{r.meta}</div>
                  </div>
                  <span className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold" style={r.tone === 'ok' ? {
                background: 'var(--ok)',
                color: 'var(--on-type)'
              } : r.tone === 'warn' ? {
                background: 'var(--warn)',
                color: 'var(--warn-foreground)'
              } : {
                background: 'var(--elevated-2)',
                color: 'var(--muted-foreground)'
              }}>
                    {r.verdict}
                  </span>
                  {i === 0 && <button type="button" onClick={() => setSent(true)} disabled={sent} className="h-7 shrink-0 rounded-full bg-primary px-3 text-[12px] font-semibold text-primary-foreground transition hover:brightness-110 disabled:opacity-80">
                      {sent ? 'Sent' : 'Grab'}
                    </button>}
                </li>)}
            </ul>
          </Tile>

          <Tile delay={80} className="md:col-span-3 lg:col-span-3" icon={<Calendar className="size-4" aria-hidden />} title="Calendar" body="Upcoming volumes, issues and books in one place, so you know what lands this week.">
            <div className="grid grid-cols-7 gap-1 text-center">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className={`rounded-md py-1.5 ${i === 3 ? 'bg-primary text-primary-foreground' : 'bg-[var(--sunken)] text-muted-foreground'}`}>
                  <div className="font-mono text-[10.5px]">{d}</div>
                  <div className="mx-auto mt-1 size-1.5 rounded-full" style={{
                background: i === 1 ? 'var(--comic)' : i === 3 ? 'var(--primary-foreground)' : i === 5 ? 'var(--novel)' : 'transparent'
              }} />
                </div>)}
            </div>
            <div className="mt-3 truncate font-mono text-[12px] text-muted-foreground">Thu · Witch Hat Atelier Vol 13</div>
          </Tile>

          <Tile delay={100} className="md:col-span-3 lg:col-span-3" icon={<Bell className="size-4" aria-hidden />} title="Notifications" body="Discord and Apprise. Apprise reaches Pushover, Telegram, ntfy, Slack, Gotify, email and more.">
            <div className="flex flex-wrap gap-1.5">
              <Chip>Discord</Chip>
              <Chip>Apprise</Chip>
            </div>
          </Tile>

          <Tile delay={0} className="md:col-span-6 lg:col-span-6" icon={<Bot className="size-4" aria-hidden />} title="AI agents over MCP" body="Connect Claude Code, claude.ai, Codex or any MCP client with just your server URL. Every approval expires, and can be read-only.">
            <div className="rounded-xl border border-border bg-[var(--sunken)] p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-foreground">Claude Code wants access</div>
                  <div className="truncate font-mono text-[11.5px] text-muted-foreground">to your bookkeeprr library</div>
                </div>
                {approved ? <span className="fade-in inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-mono text-[12px] font-semibold" style={{
                background: 'var(--ok)',
                color: 'var(--on-type)'
              }}>
                    <Check className="size-3.5" strokeWidth={3} aria-hidden /> {days} days{readOnly ? ', read-only' : ''}
                  </span> : <button type="button" onClick={() => setApproved(true)} className="h-8 shrink-0 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:brightness-110">
                    Approve
                  </button>}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <div role="radiogroup" aria-label="Approval lasts" className="flex rounded-full border border-border bg-[var(--card)] p-0.5">
                  {([7, 30, 90] as const).map(n => <button key={n} type="button" role="radio" aria-checked={days === n} onClick={() => {
                  setDays(n);
                  setApproved(false);
                }} className={`h-7 rounded-full px-3 font-mono text-[12px] transition ${days === n ? 'bg-[var(--elevated-2)] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                      {n} days
                    </button>)}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-foreground">
                  <button type="button" role="switch" aria-checked={readOnly} onClick={() => {
                  setReadOnly(r => !r);
                  setApproved(false);
                }} className={`relative h-5 w-9 rounded-full transition ${readOnly ? 'bg-primary' : 'bg-[var(--elevated-2)]'}`}>
                    <span className={`absolute top-0.5 size-4 rounded-full bg-[var(--foreground)] transition-all ${readOnly ? 'left-[18px]' : 'left-0.5'}`} />
                  </button>
                  Read-only
                </label>
              </div>
            </div>
          </Tile>

          <Tile delay={60} className="md:col-span-3 lg:col-span-3" icon={<Users className="size-4" aria-hidden />} title="Household" body="Admin and Member roles, and everyone keeps their own reading progress.">
            <ul className="space-y-2">
              {[['Mara', 'Admin', 64], ['Jonas', 'Member', 22]].map(([n, r, p]) => <li key={n as string} className="flex items-center gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--elevated-2)] font-display text-[12px] font-semibold text-foreground">{(n as string)[0]}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between text-[13px] text-foreground">
                      {n as string} <span className="font-mono text-[11px] text-muted-foreground">{r as string}</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--elevated-2)]">
                      <div className="h-full bg-primary" style={{
                    width: `${p}%`
                  }} />
                    </div>
                  </div>
                </li>)}
            </ul>
          </Tile>

          <Tile delay={120} className="md:col-span-3 lg:col-span-3" icon={<KeyRound className="size-4" aria-hidden />} title="Sign-in" body="Email and password with two-factor, OpenID Connect, or forward-auth behind your reverse proxy.">
            <div className="flex flex-wrap gap-1.5">
              <Chip>TOTP</Chip>
              <Chip>Authentik</Chip>
              <Chip>Authelia</Chip>
              <Chip>Keycloak</Chip>
            </div>
          </Tile>

          <Tile delay={0} className="md:col-span-6 lg:col-span-5" icon={<FolderInput className="size-4" aria-hidden />} title="Naming templates and import" body="Each content type has its own naming template. Point bookkeeprr at the folders you already have: scans are read-only by default, and renaming is a one-time opt-in.">
            <div className="space-y-1.5 rounded-xl border border-border bg-[var(--sunken)] p-3 font-mono text-[12px]">
              <div className="truncate text-muted-foreground line-through decoration-[var(--muted-foreground)]">vinland_saga_28_digital_final.cbz</div>
              <div className="flex items-center gap-1.5 truncate text-foreground">
                <ArrowRight className="size-3.5 shrink-0 text-primary" aria-hidden /> Vinland Saga/Vinland Saga v28.cbz
              </div>
            </div>
          </Tile>

          <Tile delay={60} className="md:col-span-3 lg:col-span-4" icon={<RefreshCw className="size-4" aria-hidden />} title="Library sync" body="Tells Audiobookshelf and Calibre Content Server to rescan when something lands.">
            <div className="flex flex-wrap gap-1.5">
              <Chip>Audiobookshelf</Chip>
              <Chip>Calibre</Chip>
            </div>
          </Tile>

          <Tile delay={120} className="md:col-span-3 lg:col-span-3" icon={<ScrollText className="size-4" aria-hidden />} title="Audit log" body="Who changed what, and when.">
            <ul className="space-y-1 font-mono text-[11.5px] text-muted-foreground">
              <li className="truncate">
                <span className="text-foreground">Mara</span> edited a quality profile
              </li>
              <li className="truncate">
                <span className="text-foreground">Jonas</span> added Saga
              </li>
            </ul>
          </Tile>

          <Tile delay={0} className="md:col-span-3 lg:col-span-6" icon={<Code className="size-4" aria-hidden />} title="APIs" body="A Readarr-compatible API for the tools you already run, and a documented REST API with an OpenAPI description.">
            <div className="flex flex-wrap gap-1.5">
              <Chip>Readarr-compatible</Chip>
              <Chip>REST</Chip>
              <Chip>OpenAPI</Chip>
            </div>
          </Tile>

          <Tile delay={60} className="md:col-span-3 lg:col-span-6" icon={mode === 'dark' ? <Moon className="size-4" aria-hidden /> : <Sun className="size-4" aria-hidden />} title="Light and dark" body="Both modes, on the web and in the apps. Try it here.">
            <button type="button" role="switch" aria-label="Dark mode" aria-checked={mode === 'dark'} onClick={onToggleMode} className="inline-flex items-center gap-3 rounded-full border border-border bg-[var(--sunken)] p-1 pr-4 text-[13.5px] text-foreground">
              <span className="relative flex h-8 w-16 items-center rounded-full bg-[var(--elevated-2)]">
                <span className={`absolute grid size-7 place-items-center rounded-full bg-primary text-primary-foreground transition-all duration-300 ${mode === 'light' ? 'left-[34px]' : 'left-0.5'}`}>
                  {mode === 'light' ? <Sun className="size-3.5" aria-hidden /> : <Moon className="size-3.5" aria-hidden />}
                </span>
              </span>
              {mode === 'light' ? 'Light' : 'Dark'}
            </button>
          </Tile>
        </div>
      </div>
    </section>;
}

/* ------------------------------------------------------------------ Self-host */

const STEPS = [{
  key: 'install',
  label: 'Install',
  note: 'One container, one compose file.'
}, {
  key: 'connect',
  label: 'Connect',
  note: 'Point it at your download client.'
}, {
  key: 'add',
  label: 'Add a series',
  note: 'Search, add, and it starts watching.'
}] as const;
type ClientKey = 'qBittorrent' | 'rTorrent' | 'Suwayomi';
const CLIENTS: Record<ClientKey, [string, string][]> = {
  qBittorrent: [['Host', 'http://qbittorrent:8080'], ['Username', 'admin'], ['Category', 'bookkeeprr']],
  rTorrent: [['XML-RPC URL', 'http://rtorrent:8000/RPC2'], ['Label', 'bookkeeprr'], ['Download path', '/downloads']],
  Suwayomi: [['Server URL', 'http://suwayomi:4567'], ['Used for', 'Manga and comics'], ['Order', 'After torrents']]
};
const SEARCH = [{
  title: 'Witch Hat Atelier',
  meta: 'Manga · Kamome Shirahama',
  cover: COVERS.witchhat,
  src: 'AniList'
}, {
  title: 'Witch Hat Atelier',
  meta: 'Manga · Kamome Shirahama',
  cover: COVERS.witchhat,
  src: 'MangaDex'
}, {
  title: 'Spy x Family',
  meta: 'Manga · Tatsuya Endo',
  cover: COVERS.spyfam,
  src: 'AniList'
}, {
  title: 'Death Note',
  meta: 'Manga · Tsugumi Ohba',
  cover: COVERS.deathnote,
  src: 'MyAnimeList'
}, {
  title: 'Mistborn',
  meta: 'Ebook · Brandon Sanderson',
  cover: COVERS.mistborn,
  src: 'Google Books'
}, {
  title: 'Kafka on the Shore',
  meta: 'Ebook · Haruki Murakami',
  cover: COVERS.kafka,
  src: 'Open Library'
}];
function CopyButton({
  text,
  label = 'Copy'
}: {
  text: string;
  label?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copied = status === 'copied';
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        /* nothing else to try */
      }
      ta.remove();
    }
    setStatus(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus('idle'), 1800);
  };
  return <button type="button" onClick={copy} aria-label={`${label} to clipboard`} className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition ${copied ? 'border-transparent' : 'border-border bg-[var(--elevated-2)] text-foreground hover:border-primary'}`} style={copied ? {
    background: 'var(--ok)',
    color: 'var(--on-type)'
  } : undefined}>
      {copied ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      <span aria-hidden>{copied ? 'Copied' : status === 'failed' ? 'Copy failed' : label}</span>
      <span className="sr-only" aria-live="polite">{copied ? 'Copied' : status === 'failed' ? 'Copy failed' : ''}</span>
    </button>;
}
function YamlLine({
  line
}: {
  line: string;
}) {
  const comment = line.indexOf(' #');
  const body = comment >= 0 ? line.slice(0, comment) : line;
  const m = body.match(/^(\s*-?\s*)([\w-]+)(:)(.*)$/);
  return <div className="whitespace-pre">
      {m ? <>
          {m[1]}
          <span className="text-primary">{m[2]}</span>
          <span className="text-muted-foreground">{m[3]}</span>
          <span className="text-foreground">{m[4]}</span>
        </> : <span className="text-foreground">{body}</span>}
      {comment >= 0 && <span className="text-muted-foreground">{line.slice(comment)}</span>}
    </div>;
}
export function SelfHost() {
  const [step, setStep] = useState<(typeof STEPS)[number]['key']>('install');
  const [client, setClient] = useState<ClientKey>('qBittorrent');
  const [q, setQ] = useState('Witch Hat');
  const [added, setAdded] = useState<string | null>(null);
  const results = SEARCH.filter(r => r.title.toLowerCase().includes(q.trim().toLowerCase()));
  const idx = STEPS.findIndex(s => s.key === step);
  const compose = composeFor(useAppVersion());
  return <section id="self-host" className="scroll-mt-16 border-y border-border bg-[var(--sunken)] py-20 lg:py-28" aria-labelledby="sh-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <SectionHead eyebrow="Self-host" title={<span id="sh-title">Running in five minutes.</span>} body="One Docker container on the machine that already holds your library. Bring your indexers and your download client; bookkeeprr does the rest." />

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <Reveal>
            <ol className="relative" aria-label="Setup">
              <span className="absolute bottom-6 left-[11px] top-6 w-px bg-[var(--border)]" aria-hidden />
              <span className="absolute left-[11px] top-6 w-px bg-primary transition-all duration-500" style={{
              height: `calc(${idx * 50}% - ${idx * 12}px)`
            }} aria-hidden />
              {STEPS.map((s, i) => {
              const on = s.key === step;
              const done = i < idx;
              return <li key={s.key}>
                    <button type="button" onClick={() => setStep(s.key)} aria-current={on ? 'step' : undefined} className={`relative flex w-full items-start gap-4 rounded-xl p-3 pl-0 text-left transition ${on ? '' : 'opacity-75 hover:opacity-100'}`}>
                      <span className={`relative z-[1] mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 transition ${on || done ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-[var(--sunken)]'}`}>
                        {done ? <Check className="size-3" strokeWidth={3} aria-hidden /> : on ? <span className="size-2 rounded-full bg-[var(--primary-foreground)]" /> : null}
                      </span>
                      <span>
                        <span className={`block font-display text-[20px] font-semibold ${on ? 'text-foreground' : 'text-foreground/85'}`}>{s.label}</span>
                        <span className="block text-[14.5px] text-muted-foreground">{s.note}</span>
                      </span>
                    </button>
                  </li>;
            })}
            </ol>
          </Reveal>

          <Reveal delay={80} className="min-w-0">
            <div className="surface shadow-deep min-h-[460px] overflow-hidden rounded-2xl">
              <div key={step} className="fade-in">
                {step === 'install' && <div>
                    <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                      <Terminal className="size-4 text-muted-foreground" aria-hidden />
                      <span className="font-mono text-[13px] text-foreground">docker-compose.yml</span>
                      <span className="ml-auto">
                        <CopyButton text={compose} />
                      </span>
                    </div>
                    <pre tabIndex={0} role="region" aria-label="docker-compose.yml" className="code-scroll focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-ring)] overflow-x-auto bg-[var(--background)] px-4 py-4 font-mono text-[12.5px] leading-[1.7] sm:px-5 sm:text-[13px]">
                      {compose.split('\n').map((l, i) => <YamlLine key={i} line={l} />)}
                    </pre>
                    <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 sm:px-5">
                      <code className="font-mono text-[13px] text-foreground">
                        <span className="text-muted-foreground">$</span> docker compose up -d
                      </code>
                      <span className="ml-auto">
                        <CopyButton text="docker compose up -d" />
                      </span>
                    </div>
                    <p className="border-t border-border px-4 py-3 text-[14px] text-muted-foreground sm:px-5">
                      Then open <span className="font-mono text-foreground">http://localhost:3000</span>. The first-run wizard creates the admin account and connects your download client.
                    </p>
                  </div>}

                {step === 'connect' && <div className="p-4 sm:p-6">
                    <div role="tablist" aria-label="Download client" className="flex w-fit flex-wrap gap-1 rounded-full border border-border bg-[var(--sunken)] p-1">
                      {(Object.keys(CLIENTS) as ClientKey[]).map(c => <button key={c} type="button" role="tab" aria-selected={client === c} onClick={() => {
                    setClient(c);
                  }} className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition ${client === c ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                          {c}
                        </button>)}
                    </div>
                    <div key={client} className="fade-in mt-6 grid gap-4 sm:grid-cols-2">
                      {CLIENTS[client].map(([label, value]) => <label key={label} className="block">
                          <span className="mb-1.5 block text-[13px] text-muted-foreground">{label}</span>
                          <input value={value} readOnly disabled aria-readonly className="h-10 w-full cursor-not-allowed rounded-lg border border-border bg-[var(--sunken)] px-3 font-mono text-[13px] text-muted-foreground opacity-70 outline-none" />
                        </label>)}
                      {client !== 'Suwayomi' && <label className="block">
                          <span className="mb-1.5 block text-[13px] text-muted-foreground">Password</span>
                          <input type="password" value="example-password" readOnly disabled aria-readonly className="h-10 w-full cursor-not-allowed rounded-lg border border-border bg-[var(--sunken)] px-3 font-mono text-[13px] text-muted-foreground opacity-70 outline-none" />
                        </label>}
                    </div>
                    {client === 'Suwayomi' && <p className="mt-4 text-[13.5px] text-muted-foreground">bookkeeprr asks Suwayomi only when your torrent indexers find nothing, and downloads chapters from the sources installed on that server.</p>}
                    <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-border bg-[var(--sunken)] px-3 py-1.5 font-mono text-[12px] text-muted-foreground">
                      Preview · Configured in Settings &gt; Download clients
                    </p>
                  </div>}

                {step === 'add' && <div className="p-4 sm:p-6">
                    <label className="flex h-11 items-center gap-2 rounded-xl border border-border bg-[var(--background)] px-3 focus-within:border-primary">
                      <Search className="size-4 text-muted-foreground" aria-hidden />
                      <span className="sr-only">Search every metadata provider</span>
                      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search every provider" className="h-full flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground" />
                      <span className="hidden font-mono text-[11.5px] text-muted-foreground sm:inline">Discover</span>
                    </label>
                    <ul className="mt-4 grid gap-2">
                      {results.length === 0 && <li className="rounded-xl border border-dashed border-border p-6 text-center text-[14px] text-muted-foreground">Nothing matches "{q}". Try another title.</li>}
                      {results.map(r => {
                    const id = `${r.title}-${r.src}`;
                    const isAdded = added === id;
                    return <li key={id} className="flex items-center gap-3 rounded-xl border border-border bg-[var(--elevated)] p-2.5">
                            <Cover src={r.cover} title={r.title} className="h-14 w-10 shrink-0 rounded-md" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[14.5px] font-medium text-foreground">{r.title}</div>
                              <div className="truncate text-[12.5px] text-muted-foreground">{r.meta}</div>
                            </div>
                            <span className="hidden sm:inline-flex"><Chip>{r.src}</Chip></span>
                            <button type="button" onClick={() => setAdded(id)} disabled={isAdded} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition ${isAdded ? '' : 'bg-primary text-primary-foreground hover:brightness-110'}`} style={isAdded ? {
                        background: 'var(--ok)',
                        color: 'var(--on-type)'
                      } : undefined}>
                              {isAdded ? <Check className="size-4" strokeWidth={3} aria-hidden /> : <Plus className="size-4" aria-hidden />}
                              {isAdded ? 'Watching' : 'Add'}
                            </button>
                          </li>;
                  })}
                    </ul>
                  </div>}
              </div>
            </div>
          </Reveal>
        </div>

        <div className="mt-12 grid gap-6 border-t border-border pt-10 md:grid-cols-3">
          {[['Requirements', 'Docker, about 512 MB of RAM, and the storage your library already lives on.'], ['First run', 'Open port 3000. A wizard creates the admin account and connects your download client.'], ['Updates', 'bookkeeprr checks for new releases every day and tells you in the app (and through Discord or Apprise if you like), with the exact command for your setup. Pull the new image and restart; the database migrates itself.']].map(([t, b], i) => <Reveal key={t} delay={i * 60}>
              <div className="eyebrow">{t}</div>
              <p className="mt-2 text-[15px] leading-[1.6] text-foreground/85">{b}</p>
            </Reveal>)}
        </div>
      </div>
    </section>;
}

/* ------------------------------------------------------------------ FAQ */

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return <section id="faq" className="scroll-mt-16 py-20 lg:py-28" aria-labelledby="faq-title">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <SectionHead eyebrow="FAQ" title={<span id="faq-title">Questions people ask first.</span>} body={<>Something else? Ask on <a className="text-foreground underline decoration-[var(--primary)] underline-offset-4" href={LINKS.discord} target="_blank" rel="noreferrer">Discord</a> or open an issue on GitHub.</>} />
        <Reveal delay={80}>
          <div className="divide-y divide-border border-y border-border">
            {FAQ.map((f, i) => {
            const on = open === i;
            return <div key={f.q}>
                  <h3 className="!font-sans">
                    <button type="button" id={`faq-q-${i}`} aria-expanded={on} aria-controls={`faq-a-${i}`} onClick={() => setOpen(on ? null : i)} className="flex w-full items-center gap-4 py-5 text-left text-[17px] font-medium text-foreground transition hover:text-primary">
                      <span className="flex-1">{f.q}</span>
                      <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform duration-300 ${on ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                  </h3>
                  <div id={`faq-a-${i}`} inert={!on} role="region" aria-labelledby={`faq-q-${i}`} className={`acc-body ${on ? 'open' : ''}`}>
                    <div>
                      <p className="max-w-[680px] pb-6 text-[15.5px] leading-[1.65] text-muted-foreground">{f.a}</p>
                    </div>
                  </div>
                </div>;
          })}
          </div>
        </Reveal>
      </div>
    </section>;
}

/* ------------------------------------------------------------------ Closing + footer */

export function Closing() {
  return <section className="relative overflow-hidden py-24 lg:py-28" aria-labelledby="cta-title">
      <div className="lamp-center pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto max-w-[1240px] px-4 sm:px-6">
        <Reveal className="surface shadow-deep relative overflow-hidden rounded-3xl px-6 py-14 text-center sm:px-12">
          <div className="mx-auto flex w-fit -space-x-3" aria-hidden>
            {[COVERS.vinland, COVERS.saga, COVERS.piranesi, COVERS.hailmary, COVERS.spice].map((c, i) => <Cover key={c} src={c} title="" className="h-[84px] w-14 rounded-md border-2 border-[var(--card)] shadow-lg shadow-black/30" style={{
            transform: `rotate(${(i - 2) * 5}deg) translateY(${Math.abs(i - 2) * 4}px)`
          }} />)}
          </div>
          <h2 id="cta-title" className="mx-auto mt-8 max-w-[640px] text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-foreground sm:text-[46px]">
            Set it up once. New volumes find their own way to your shelf.
          </h2>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => scrollToId('self-host')} className={btnPrimary}>
              Self-host it <ArrowRight className="size-4" aria-hidden />
            </button>
            <a href={LINKS.github} target="_blank" rel="noreferrer" className={btnGhost}>
              <Star className="size-4" aria-hidden /> Star on GitHub
            </a>
          </div>
        </Reveal>
      </div>
    </section>;
}
export function Footer() {
  const version = versionLabel(useAppVersion());
  const cols: {
    title: string;
    links: {
      label: string;
      href?: string;
      id?: string;
    }[];
  }[] = [{
    title: 'Product',
    links: NAV.map(n => ({
      label: n.label,
      id: n.id
    }))
  }, {
    title: 'Resources',
    links: [{
      label: 'Docs',
      href: LINKS.docs
    }, {
      label: 'Releases',
      href: `${LINKS.github}/releases`
    }, {
      label: 'Live demo',
      href: LINKS.demo
    }, {
      label: 'Privacy',
      href: '/privacy/'
    }]
  }, {
    title: 'Community',
    links: [{
      label: 'GitHub',
      href: LINKS.github
    }, {
      label: 'Discord',
      href: LINKS.discord
    }, {
      label: 'Report an issue',
      href: `${LINKS.github}/issues`
    }]
  }];
  return <footer className="border-t border-border" aria-label="Footer">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-4 py-14 sm:px-6 md:grid-cols-[minmax(0,5fr)_repeat(3,minmax(0,2fr))]">
        <div>
          <Logo size={26} />
          <p className="mt-4 max-w-[340px] text-[14.5px] leading-[1.6] text-muted-foreground">Self-hosted manager for manga, comics, light novels, ebooks and audiobooks. It does not provide content.</p>
        </div>
        {cols.map(c => <nav key={c.title} aria-label={c.title}>
            <div className="eyebrow">{c.title}</div>
            <ul className="mt-4 space-y-2.5">
              {c.links.map(l => <li key={l.label}>
                  {l.id ? <button type="button" onClick={() => scrollToId(l.id!)} className="text-[14.5px] text-foreground/85 transition hover:text-primary">
                      {l.label}
                    </button> : <a href={l.href} target={l.href?.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className="text-[14.5px] text-foreground/85 transition hover:text-primary">
                      {l.label}
                    </a>}
                </li>)}
            </ul>
          </nav>)}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-4 py-5 font-mono text-[12.5px] text-muted-foreground sm:px-6">
          <span>MIT licensed · No telemetry</span>
          <span>{version}</span>
        </div>
      </div>
    </footer>;
}