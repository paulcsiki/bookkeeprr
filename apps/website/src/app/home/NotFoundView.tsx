'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Code,
  Compass,
  Menu,
  Moon,
  Palette,
  RefreshCw,
  Search,
  Star,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { useAppVersion } from '../components/VersionProvider';
import { COVERS, LINKS, THEMES, versionLabel, type Mode, type ThemeCls } from './data';
import { Footer } from './More';
import { Cover, Logo, StatusDot, btnGhost, btnPrimary } from './ui';

const NAV_LINKS = [
  { href: '/#features', label: 'Features' },
  { href: '/#apps', label: 'Apps' },
  { href: '/#self-host', label: 'Self-host' },
  { href: '/#faq', label: 'FAQ' },
  { href: LINKS.docs, label: 'Docs' },
] as const;

const QUICK_LINKS = [
  {
    href: '/#demo',
    label: 'Interactive demo',
    meta: 'Watch a volume land',
    icon: Compass,
  },
  {
    href: LINKS.docs,
    label: 'API reference',
    meta: 'REST & Readarr surface',
    icon: Code,
  },
  {
    href: '/#apps',
    label: 'Mobile & tablet apps',
    meta: 'iOS, iPadOS & Android',
    icon: BookOpen,
  },
] as const;

const VERDICTS = [
  'Checked library folders, 3 indexers and Suwayomi. Still nothing shelved here.',
  'Searched again. Zero matching releases and no chapters in staging.',
  'Definitely not misfiled in another collection either. Head back to the library.',
] as const;

export function NotFoundView(): React.JSX.Element {
  const pathname = usePathname();
  const version = versionLabel(useAppVersion());
  const [mountedPath, setMountedPath] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('dark');
  const [theme, setTheme] = useState<ThemeCls>('theme-violet');
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const searchTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setMountedPath(pathname);
  }, [pathname]);

  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  useEffect(() => {
    if (!menuOpen && !paletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, paletteOpen]);

  const pickTheme = (nextTheme: ThemeCls) => {
    const forced = THEMES.find((t) => t.cls === nextTheme)?.mode;
    if (forced) setMode(forced);
    setTheme(nextTheme);
  };

  const toggleMode = () => {
    const next: Mode = mode === 'dark' ? 'light' : 'dark';
    const forced = THEMES.find((t) => t.cls === theme)?.mode;
    if (forced && forced !== next) setTheme('theme-violet');
    setMode(next);
  };

  const triggerSearch = () => {
    if (searching) return;
    setSearching(true);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      setSearching(false);
      setAttempts((n) => n + 1);
    }, 750);
  };

  const requestedPath =
    mountedPath && mountedPath !== '/' && !mountedPath.startsWith('/_not-found')
      ? mountedPath
      : '/missing-volume';
  const verdict = VERDICTS[attempts % VERDICTS.length]!;

  return (
    <div
      data-home-root
      className={`bk-home ${theme} relative flex min-h-screen w-full flex-col overflow-x-clip`}
      data-mode={mode}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Header */}
      <header className="nav-solid sticky top-0 z-50 border-b">
        <nav
          className="mx-auto flex h-16 max-w-[1240px] items-center gap-6 px-4 sm:px-6"
          aria-label="Primary"
        >
          <Link href="/" aria-label="bookkeeprr home" className="rounded-lg">
            <Logo size={28} />
          </Link>

          <ul className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className="rounded-full px-3 py-1.5 text-[14.5px] text-muted-foreground transition hover:bg-[var(--elevated-2)] hover:text-foreground"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>

          <div className="ml-auto flex items-center gap-2">
            <a
              href={`${LINKS.github}/releases`}
              target="_blank"
              rel="noreferrer"
              className="hidden h-8 items-center gap-2 rounded-full border border-border bg-[var(--elevated)] px-3 font-mono text-[12.5px] text-foreground/90 transition hover:border-primary sm:inline-flex"
              title="Latest release"
            >
              <span className="relative grid size-2 place-items-center">
                <span className="size-2 rounded-full" style={{ background: 'var(--ok)' }} />
              </span>
              {version}
            </a>

            <a
              href={LINKS.github}
              target="_blank"
              rel="noreferrer"
              className="hidden h-9 items-center gap-1.5 rounded-full px-3 text-[14px] text-muted-foreground transition hover:text-foreground md:inline-flex"
            >
              <Star className="size-4" aria-hidden /> GitHub
            </a>

            <div className="relative">
              <button
                type="button"
                onClick={() => setPaletteOpen((v) => !v)}
                aria-expanded={paletteOpen}
                aria-label="Choose accent theme"
                className="grid size-9 place-items-center rounded-full border border-border bg-[var(--elevated)] text-foreground transition hover:bg-[var(--elevated-2)]"
              >
                <Palette className="size-4" aria-hidden />
              </button>
              {paletteOpen && (
                <div
                  role="dialog"
                  aria-label="Accent theme"
                  className="surface shadow-deep sheet-in absolute right-0 top-11 z-50 w-[236px] rounded-2xl p-3"
                >
                  <div className="eyebrow mb-2 px-1">Accent theme</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {THEMES.map((t) => {
                      const active = t.cls === theme;
                      return (
                        <button
                          key={t.cls}
                          type="button"
                          onClick={() => {
                            pickTheme(t.cls);
                            setPaletteOpen(false);
                          }}
                          title={t.name}
                          aria-label={t.name}
                          className={`bk-home ${t.cls} flex flex-col items-center gap-1 rounded-xl border !bg-transparent p-2 transition ${
                            active
                              ? 'border-primary bg-[var(--elevated-2)]'
                              : 'border-transparent hover:bg-[var(--hover)]'
                          }`}
                          data-mode={t.mode ?? mode}
                        >
                          <span className="grid size-6 place-items-center rounded-full bg-primary text-primary-foreground ring-1 ring-[var(--border)]">
                            {active && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
                          </span>
                          <span className="font-mono text-[9.5px] text-muted-foreground">
                            {t.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleMode}
              aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="grid size-9 place-items-center rounded-full border border-border bg-[var(--elevated)] text-foreground transition hover:bg-[var(--elevated-2)]"
            >
              {mode === 'dark' ? (
                <Sun className="size-4" aria-hidden />
              ) : (
                <Moon className="size-4" aria-hidden />
              )}
            </button>

            <Link
              href="/#self-host"
              className="hidden h-9 items-center rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition hover:brightness-110 sm:inline-flex"
            >
              Self-host
            </Link>

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? 'not-found-mobile-menu' : undefined}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              className="grid size-9 place-items-center rounded-full border border-border bg-[var(--elevated)] text-foreground lg:hidden"
            >
              {menuOpen ? (
                <X className="size-4" aria-hidden />
              ) : (
                <Menu className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </nav>

        {menuOpen && (
          <div
            id="not-found-mobile-menu"
            className="sheet-in border-t border-border px-4 pb-5 pt-2 lg:hidden"
          >
            <ul className="flex flex-col">
              {NAV_LINKS.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="flex h-12 w-full items-center justify-between border-b border-border text-[16px] text-foreground"
                  >
                    {item.label}
                    <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex gap-2">
              <Link
                href="/#self-host"
                onClick={() => setMenuOpen(false)}
                className={`${btnPrimary} flex-1`}
              >
                Self-host it
              </Link>
              <a
                href={LINKS.github}
                target="_blank"
                rel="noreferrer"
                className={`${btnGhost} flex-1`}
              >
                <Star className="size-4" aria-hidden /> GitHub
              </a>
            </div>
            <div className="mt-3 font-mono text-[12.5px] text-muted-foreground">
              Latest release {version}
            </div>
          </div>
        )}
      </header>

      {/* Main 404 Stage */}
      <main id="main" className="relative flex flex-1 items-center overflow-hidden">
        <div className="lamp pointer-events-none absolute inset-0" aria-hidden />
        <div
          className="shelf-lines pointer-events-none absolute inset-x-0 top-0 h-[680px]"
          aria-hidden
        />

        <section
          aria-labelledby="not-found-title"
          className="relative mx-auto grid w-full max-w-[1240px] grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:py-14"
        >
          {/* Left column: copy + navigation */}
          <div className="min-w-0">
            <div className="fade-in inline-flex items-center gap-2.5 rounded-full border border-border bg-[var(--elevated)] py-1 pl-1.5 pr-3.5">
              <span
                className="rounded-full px-2.5 py-0.5 font-mono text-[11.5px] font-semibold tracking-[0.06em]"
                style={{ background: 'var(--warn)', color: 'var(--warn-foreground)' }}
              >
                404
              </span>
              <span className="font-mono text-[12.5px] text-muted-foreground">
                Missing from the shelf
              </span>
            </div>

            <h1
              id="not-found-title"
              className="fade-in mt-6 text-balance text-[40px] font-semibold leading-[1.04] tracking-[-0.035em] text-foreground sm:text-[52px] lg:text-[56px]"
              style={{ animationDelay: '60ms' }}
            >
              Nothing shelved <span className="text-primary">at this address.</span>
            </h1>

            <p
              className="fade-in mt-5 max-w-[500px] text-[16.5px] leading-[1.6] text-muted-foreground"
              style={{ animationDelay: '120ms' }}
            >
              bookkeeprr scanned your folders and checked every indexer, but this page is not on
              disk. It may have moved, been renamed by a template, or never existed.
            </p>

            <div
              className="fade-in mt-8 flex flex-wrap items-center gap-3"
              style={{ animationDelay: '180ms' }}
            >
              <Link href="/" className={btnPrimary}>
                <ArrowLeft className="size-4" aria-hidden />
                Back to home
              </Link>
              <Link href="/#self-host" className={btnGhost}>
                <Terminal className="size-4 text-primary" aria-hidden />
                Self-host guide
              </Link>
            </div>

            <div
              className="fade-in mt-7 grid gap-2 sm:grid-cols-3 lg:grid-cols-1"
              style={{ animationDelay: '240ms' }}
            >
              {QUICK_LINKS.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="group flex items-center gap-3 rounded-2xl border border-border bg-[var(--elevated)] px-3.5 py-2.5 transition hover:border-primary hover:bg-[var(--elevated-2)]"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--elevated-2)] text-primary transition group-hover:scale-105">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-foreground">
                        {item.label}
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        {item.meta}
                      </div>
                    </div>
                    <ArrowRight
                      className="hidden size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary lg:block"
                      aria-hidden
                    />
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Right column: Shelf Gap + Interactive Indexer Inspection */}
          <div className="fade-in min-w-0" style={{ animationDelay: '100ms' }}>
            <div className="surface shadow-deep overflow-hidden rounded-3xl">
              {/* Card top bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-[var(--elevated)] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-flex h-[20px] items-center rounded-full px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.06em]"
                    style={{ background: 'var(--manga)', color: 'var(--on-type)' }}
                  >
                    Shelf
                  </span>
                  <span className="text-[14px] font-medium text-foreground">Website routes</span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[12px] text-muted-foreground tnum">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: 'var(--ok)' }} />2
                    complete
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-foreground">
                    <span className="size-2 rounded-full" style={{ background: 'var(--warn)' }} />1
                    missing
                  </span>
                </div>
              </div>

              {/* Shelf of 3 volumes with the 404 gap in the middle */}
              <div className="grid grid-cols-3 gap-3 p-4 sm:gap-4 sm:p-5">
                <Link
                  href="/"
                  className="group flex flex-col rounded-2xl border border-border bg-[var(--sunken)] p-2.5 transition hover:border-primary"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[var(--elevated-2)]">
                    <Cover
                      src={COVERS.vinland}
                      title="Vinland Saga"
                      className="h-full w-full transition duration-300 group-hover:scale-[1.03]"
                    />
                    <div className="absolute right-2 top-2">
                      <StatusDot state="complete" />
                    </div>
                    <span className="absolute bottom-2 left-2 rounded-md bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-foreground ring-1 ring-[var(--border)]">
                      /home
                    </span>
                  </div>
                  <div className="mt-2.5 px-0.5">
                    <div className="truncate text-[13px] font-medium text-foreground">
                      Home library
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      On disk · 200 OK
                    </div>
                  </div>
                </Link>

                {/* Center MISSING 404 volume */}
                <div className="flex flex-col rounded-2xl border border-primary bg-[var(--elevated)] p-2.5 shadow-lg">
                  <div className="missing-slot relative flex aspect-[2/3] w-full flex-col items-center justify-center overflow-hidden rounded-xl px-2 pb-3 pt-5 text-center sm:p-3">
                    <div className="absolute right-2 top-2">
                      <StatusDot state="missing" />
                    </div>
                    <span
                      className="hidden rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] sm:inline-flex"
                      style={{ background: 'var(--warn)', color: 'var(--warn-foreground)' }}
                    >
                      Missing
                    </span>
                    <div className="font-display text-[32px] font-semibold leading-none tracking-[-0.04em] text-primary tnum sm:mt-2 sm:text-[50px]">
                      404
                    </div>
                    <div className="mt-1.5 font-mono text-[10px] text-muted-foreground sm:mt-2 sm:text-[10.5px]">
                      No file matched
                    </div>
                  </div>
                  <div className="mt-2.5 px-0.5">
                    <div className="truncate text-[13px] font-semibold text-foreground">
                      Requested page
                    </div>
                    <div className="font-mono text-[11px] font-medium text-primary">
                      Missing · 404
                    </div>
                  </div>
                </div>

                <Link
                  href={LINKS.docs}
                  className="group flex flex-col rounded-2xl border border-border bg-[var(--sunken)] p-2.5 transition hover:border-primary"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[var(--elevated-2)]">
                    <Cover
                      src={COVERS.witchhat}
                      title="Witch Hat Atelier"
                      className="h-full w-full transition duration-300 group-hover:scale-[1.03]"
                    />
                    <div className="absolute right-2 top-2">
                      <StatusDot state="complete" />
                    </div>
                    <span className="absolute bottom-2 left-2 rounded-md bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-foreground ring-1 ring-[var(--border)]">
                      /docs/api
                    </span>
                  </div>
                  <div className="mt-2.5 px-0.5">
                    <div className="truncate text-[13px] font-medium text-foreground">
                      API reference
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      On disk · 200 OK
                    </div>
                  </div>
                </Link>
              </div>

              {/* Interactive search / diagnostic log */}
              <div className="border-t border-border bg-[var(--sunken)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border border-border bg-[var(--card)] px-3 py-1 font-mono text-[12px]">
                    <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate text-foreground">GET {requestedPath}</span>
                  </div>

                  <button
                    type="button"
                    onClick={triggerSearch}
                    disabled={searching}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border bg-[var(--elevated-2)] px-3.5 text-[12.5px] font-medium text-foreground transition hover:border-primary disabled:opacity-70"
                  >
                    <RefreshCw
                      className={`size-3.5 text-primary ${searching ? 'animate-spin' : ''}`}
                      aria-hidden
                    />
                    {searching ? 'Searching...' : 'Search indexers'}
                  </button>
                </div>

                <ul className="mt-3.5 divide-y divide-border overflow-hidden rounded-xl border border-border bg-[var(--card)]">
                  <li className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] text-foreground">Local library scan</div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        Read-only folder check
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--elevated-2)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                      Not on disk
                    </span>
                  </li>

                  <li className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] text-foreground">Release indexers</div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        Prowlarr · Nyaa · MyAnonaMouse
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                      style={{ background: 'var(--warn)', color: 'var(--warn-foreground)' }}
                    >
                      {searching ? 'Checking...' : '0 releases'}
                    </span>
                  </li>

                  <li className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] text-foreground">Suwayomi fallback</div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        Asked after torrents came back empty
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                      style={{ background: 'var(--err)', color: 'var(--on-type)' }}
                    >
                      {searching ? 'Waiting' : 'No chapters'}
                    </span>
                  </li>
                </ul>

                <p className="mt-3 font-mono text-[12px] text-muted-foreground" aria-live="polite">
                  <span className="text-primary">Status</span> · {verdict}
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
