'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, BookMarked, Download, Monitor, QrCode, Server, SlidersHorizontal, Smartphone, Tablet } from 'lucide-react';
import { LINKS } from './data';
import { Reveal, SectionHead } from './ui';
import { Device, deviceSpec, type DeviceKind, type Platform } from './frames';
const DEVICES: {
  key: DeviceKind;
  label: string;
  icon: typeof Monitor;
}[] = [{
  key: 'web',
  label: 'Web',
  icon: Monitor
}, {
  key: 'phone',
  label: 'Phone',
  icon: Smartphone
}, {
  key: 'tablet',
  label: 'Tablet',
  icon: Tablet
}, {
  key: 'fold',
  label: 'Foldable',
  icon: BookMarked
}];
const STAGE_W = 760;
function useFitScale(natural: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setScale(Math.min(1, e.contentRect.width / natural));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [natural]);
  return [ref, scale] as const;
}

/** Official store marks: the one place colours are not tokens. Copied from the current website. */
export function StoreBadges() {
  const cls = 'inline-flex h-[52px] items-center gap-2.5 rounded-xl px-4 transition hover:brightness-125';
  const st = {
    background: 'var(--device-body)',
    color: 'var(--device-fg)',
    boxShadow: 'inset 0 0 0 1px var(--device-edge)'
  };
  return <div className="mt-7 flex flex-wrap gap-3">
      <a className={cls} style={st} href={LINKS.appStore} target="_blank" rel="noopener" aria-label="Download on the App Store">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <path d="M17.05 12.04c-.03-3.07 2.51-4.54 2.62-4.61-1.43-2.09-3.65-2.38-4.44-2.41-1.89-.19-3.69 1.11-4.65 1.11-.97 0-2.45-1.08-4.02-1.05-2.07.03-3.97 1.2-5.04 3.05-2.15 3.73-.55 9.24 1.54 12.27 1.04 1.48 2.27 3.14 3.88 3.08 1.56-.06 2.15-1.01 4.04-1.01s2.42 1.01 4.07.98c1.68-.03 2.74-1.5 3.77-3 1.19-1.72 1.68-3.39 1.71-3.48-.04-.02-3.28-1.26-3.31-4.93zM14.07 3.92c.85-1.03 1.43-2.47 1.27-3.92-1.23.05-2.71.81-3.59 1.83-.79.91-1.49 2.38-1.3 3.78 1.37.11 2.78-.7 3.62-1.69z" />
        </svg>
        <span className="text-left leading-tight">
          <span className="block text-[10.5px] opacity-80">Download on the</span>
          <span className="block text-[17px] font-semibold tracking-[-0.01em]">App Store</span>
        </span>
      </a>
      <a className={cls} style={st} href={LINKS.googlePlay} target="_blank" rel="noopener" aria-label="Get it on Google Play">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
          <path fill="#01875f" d="M3.6 1.3c-.4.4-.6.9-.6 1.6v18.2c0 .7.2 1.3.6 1.6l.1.1 10.2-10.2v-.2-.2L3.6 1.3z" />
          <path fill="#ffc107" d="M17.3 15.6L14 12.3v-.2-.2l3.3-3.3.1.1 4 2.3c1.1.6 1.1 1.7 0 2.3l-4 2.3z" />
          <path fill="#ea4335" d="M17.4 15.5l-3.5-3.4L3.6 22.6c.4.4 1 .4 1.7.1l12.1-7.2z" />
          <path fill="#1976d2" d="M17.4 8.5L5.3 1.4C4.6 1 4 1.1 3.6 1.5l10.3 10.3 3.5-3.3z" />
        </svg>
        <span className="text-left leading-tight">
          <span className="block text-[10.5px] uppercase tracking-[0.04em] opacity-80">Get it on</span>
          <span className="block text-[17px] font-semibold tracking-[-0.01em]">Google Play</span>
        </span>
      </a>
    </div>;
}
export function Apps() {
  const [device, setDevice] = useState<DeviceKind>('phone');
  const [platform, setPlatform] = useState<Platform>('ios');
  const [folded, setFoldedRaw] = useState(false);
  const [morph, setMorph] = useState(false);
  const [selected, setSelected] = useState(1);
  const morphTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(morphTimer.current), []);
  // same behaviour as useFold in the approved foldable designs
  const setFolded = (v: boolean) => {
    if (v === folded) return;
    setMorph(true);
    setFoldedRaw(v);
    window.clearTimeout(morphTimer.current);
    morphTimer.current = window.setTimeout(() => setMorph(false), 480);
  };
  const sp = deviceSpec(device, platform, folded);
  // the foldable keeps one stage size for both states, so Fold / Unfold never moves the controls
  const open = deviceSpec(device, platform, false);
  const stageH = (device === 'fold' ? Math.max(open.h, deviceSpec(device, platform, true).h) : sp.h) + 40;
  const [wrap, scale] = useFitScale((device === 'fold' ? open.w : sp.w) + 40);
  const label = device === 'web' ? 'bookkeeprr library in a browser window' : device === 'fold' ? `bookkeeprr library on a ${platform === 'ios' ? 'book-style foldable iPhone' : 'book-style Android foldable'}, ${folded ? 'folded, cover screen' : 'unfolded, inner screen'}` : `bookkeeprr library on ${platform === 'ios' ? device === 'phone' ? 'an iPhone' : 'an iPad' : device === 'phone' ? 'an Android phone' : 'an Android tablet'}`;
  return <section id="apps" className="scroll-mt-16 py-20 lg:py-28" aria-labelledby="apps-title">
      <div className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start">
        <div className="order-2 min-w-0 lg:sticky lg:top-24 lg:order-1">
          <Reveal>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div role="tablist" aria-label="Device" className="flex rounded-full border border-border bg-[var(--elevated)] p-1">
                {DEVICES.map(x => {
                const on = device === x.key;
                const Icon = x.icon;
                return <button key={x.key} role="tab" type="button" aria-selected={on} onClick={() => setDevice(x.key)} className={`inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13.5px] font-medium transition min-[380px]:px-3 sm:px-4 ${on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                      <Icon className="hidden size-4 min-[380px]:block" aria-hidden />
                      {x.label}
                    </button>;
              })}
              </div>
              <div role="radiogroup" aria-label="Platform" className={`flex rounded-full border border-border bg-[var(--elevated)] p-1 transition-opacity ${device === 'web' ? 'pointer-events-none opacity-40' : ''}`} aria-disabled={device === 'web'}>
                {(['ios', 'android'] as const).map(p => <button key={p} type="button" role="radio" aria-checked={platform === p} tabIndex={device === 'web' ? -1 : 0} onClick={() => setPlatform(p)} className={`h-9 rounded-full px-3.5 text-[13.5px] font-medium transition ${platform === p ? 'bg-[var(--elevated-2)] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                    {p === 'ios' ? 'iOS' : 'Android'}
                  </button>)}
              </div>
            </div>
          </Reveal>
          <Reveal delay={80}>
            <div ref={wrap} data-device-stage className="relative mt-6 w-full transition-[height] duration-[460ms] [transition-timing-function:cubic-bezier(.32,.72,0,1)]" style={{
            height: stageH * scale
          }}>
              <div className="absolute left-1/2 top-0 transition-[height] duration-[460ms] [transition-timing-function:cubic-bezier(.32,.72,0,1)]" style={{
              width: STAGE_W,
              height: stageH,
              transform: `translateX(-50%) scale(${scale})`,
              transformOrigin: 'top center'
            }}>
                <div className="pointer-events-none absolute inset-x-16 bottom-6 h-24 rounded-full opacity-40 blur-3xl" style={{
                background: 'var(--primary)'
              }} aria-hidden />
                <div className="absolute inset-0 grid place-items-center" role="img" aria-label={label}>
                  <Device kind={device} platform={platform} folded={folded} morph={morph} selected={device === 'fold' ? selected : undefined} onSelect={device === 'fold' ? setSelected : undefined} />
                </div>
              </div>
            </div>
          </Reveal>
          <div className="mt-4 flex min-h-10 items-center justify-center">
            {device === 'fold' && <div className="fade-in flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={() => setFolded(!folded)} className="inline-flex h-9 w-[112px] items-center justify-center gap-2 rounded-full border border-border bg-[var(--elevated)] px-4 text-[13.5px] font-medium text-foreground transition hover:border-primary">
                  <BookOpen className="size-4" aria-hidden />
                  {folded ? 'Unfold' : 'Fold'}
                </button>
              </div>}
          </div>
        </div>

        <div className="order-1 lg:order-2">
          <SectionHead eyebrow="Apps" title={<span id="apps-title">The same library on every screen you read on.</span>} body="Native apps for iPhone, iPad and Android phones and tablets, with layouts made for foldable phones, folded and open. The full library, the reader and every setting from the web app." />
          <Reveal delay={140}>
            <div className="mt-8 rounded-2xl border-2 border-primary bg-[var(--elevated)] p-5">
              <div className="flex items-start gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                  <Server className="size-5" aria-hidden />
                </span>
                <div>
                  <div className="text-[16px] font-semibold text-foreground">Needs your server</div>
                  <p className="mt-1.5 text-[14.5px] leading-[1.6] text-muted-foreground">
                    The apps connect to the bookkeeprr server you run, at home or on a VPS. They do not work on their own. Install bookkeeprr first, then open <span className="text-foreground">Account</span> in the web app and scan the QR code it shows.
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-border bg-[var(--sunken)] p-3">
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-[var(--foreground)] text-[var(--background)]">
                  <QrCode className="size-8" aria-hidden />
                </span>
                <div className="min-w-0 font-mono text-[12.5px] leading-[1.5] text-muted-foreground">
                  <div className="text-foreground">Account · Sign in a device</div>
                  <div className="truncate">Scan with the bookkeeprr app</div>
                </div>
              </div>
            </div>
          </Reveal>
          <Reveal delay={200}>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {[[Download, 'Offline downloads', 'Keep books on the device. Interrupted downloads resume.'], [SlidersHorizontal, 'Every setting', 'Indexers, clients, profiles and users, all on mobile.']].map(([Icon, t, b]) => {
              const I = Icon as typeof Download;
              return <li key={t as string} className="flex gap-3">
                    <I className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <div>
                      <div className="text-[14.5px] font-medium text-foreground">{t as string}</div>
                      <div className="text-[13.5px] leading-[1.5] text-muted-foreground">{b as string}</div>
                    </div>
                  </li>;
            })}
            </ul>
          </Reveal>
          <Reveal delay={240}>
            <StoreBadges />
          </Reveal>
        </div>
      </div>
    </section>;
}