'use client';

import { flushSync } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Menu, Moon, Star, Sun, X } from 'lucide-react';
import { LINKS, NAV, versionLabel, type Mode } from './data';
import { Logo, btnGhost, btnPrimary, scrollToId } from './ui';
import { useAppVersion } from '../components/VersionProvider';
export function Nav({
  mode,
  onToggleMode
}: {
  mode: Mode;
  onToggleMode: () => void;
}) {
  const version = versionLabel(useAppVersion());
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      if (e) setScrolled(!e.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const go = (id: string) => {
    flushSync(() => setOpen(false));
    scrollToId(id);
  };
  return <>
      <div ref={sentinel} className="absolute left-0 top-0 h-4 w-px" aria-hidden />
      <header className={`sticky top-0 z-50 border-b border-transparent transition-colors duration-300 ${scrolled || open ? 'nav-solid' : ''}`}>
        <nav className="mx-auto flex h-16 max-w-[1240px] items-center gap-6 px-4 sm:px-6" aria-label="Primary">
          <a href="#top" onClick={e => {
          e.preventDefault();
          window.scrollTo({
            top: 0,
            behavior: 'smooth'
          });
        }} aria-label="bookkeeprr home" className="rounded-lg">
            <Logo size={28} />
          </a>
          <ul className="hidden items-center gap-1 lg:flex">
            {NAV.map(n => <li key={n.id}>
                <button type="button" onClick={() => go(n.id)} className="rounded-full px-3 py-1.5 text-[14.5px] text-muted-foreground transition hover:bg-[var(--elevated-2)] hover:text-foreground">
                  {n.label}
                </button>
              </li>)}
            <li>
              <a href={LINKS.docs} className="rounded-full px-3 py-1.5 text-[14.5px] text-muted-foreground transition hover:bg-[var(--elevated-2)] hover:text-foreground">
                Docs
              </a>
            </li>
          </ul>
          <div className="ml-auto flex items-center gap-2">
            <a href={`${LINKS.github}/releases`} target="_blank" rel="noreferrer" className="hidden h-8 items-center gap-2 rounded-full border border-border bg-[var(--elevated)] px-3 font-mono text-[12.5px] text-foreground/90 transition hover:border-primary sm:inline-flex" title="Latest release">
              <span className="relative grid size-2 place-items-center">
                <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{
                background: 'var(--ok)'
              }} />
                <span className="size-2 rounded-full" style={{
                background: 'var(--ok)'
              }} />
              </span>
              {version}
            </a>
            <a href={LINKS.github} target="_blank" rel="noreferrer" className="hidden h-9 items-center gap-1.5 rounded-full px-3 text-[14px] text-muted-foreground transition hover:text-foreground md:inline-flex">
              <Star className="size-4" aria-hidden /> GitHub
            </a>
            <button type="button" onClick={onToggleMode} aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} className="grid size-9 place-items-center rounded-full border border-border bg-[var(--elevated)] text-foreground transition hover:bg-[var(--elevated-2)]">
              {mode === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
            </button>
            <button type="button" onClick={() => go('self-host')} className="hidden h-9 items-center rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition hover:brightness-110 sm:inline-flex">
              Self-host
            </button>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls={open ? "mobile-menu" : undefined} aria-label={open ? 'Close menu' : 'Open menu'} className="grid size-9 place-items-center rounded-full border border-border bg-[var(--elevated)] text-foreground lg:hidden">
              {open ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />}
            </button>
          </div>
        </nav>
        {open && <div id="mobile-menu" className="sheet-in border-t border-border px-4 pb-5 pt-2 lg:hidden">
            <ul className="flex flex-col">
              {NAV.map(n => <li key={n.id}>
                  <button type="button" onClick={() => go(n.id)} className="flex h-12 w-full items-center justify-between border-b border-border text-left text-[16px] text-foreground">
                    {n.label}
                    <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                  </button>
                </li>)}
              <li>
                <a href={LINKS.docs} className="flex h-12 w-full items-center justify-between border-b border-border text-[16px] text-foreground">
                  Docs <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                </a>
              </li>
            </ul>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => go('self-host')} className={`${btnPrimary} flex-1`}>
                Self-host it
              </button>
              <a href={LINKS.github} target="_blank" rel="noreferrer" className={`${btnGhost} flex-1`}>
                <Star className="size-4" aria-hidden /> GitHub
              </a>
            </div>
            <div className="mt-3 font-mono text-[12.5px] text-muted-foreground">Latest release {version}</div>
          </div>}
      </header>
    </>;
}
