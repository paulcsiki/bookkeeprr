'use client';

import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from 'react';
import { ArrowDown, Check, Minus, X } from 'lucide-react';
import { useInView } from './useInView';
import { DOT_META, TYPE_LABEL, TYPE_VAR, type ContentType, type DotState } from './data';
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const h = () => setReduced(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return reduced;
}

/** Fade and rise once when scrolled into view. Children can stagger with `delay`. */
export function Reveal({
  children,
  delay = 0,
  className = '',
  as: Tag = 'div'
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: ElementType;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, {
    once: true,
    margin: '0px 0px -8% 0px'
  });
  return <Tag ref={ref} className={`rv ${inView ? 'in' : ''} ${className}`} style={{
    transitionDelay: `${delay}ms`
  }}>
      {children}
    </Tag>;
}

/** Shared timer loop: calls tick every `ms` while `active`. */
export function useTicker(active: boolean, ms: number, tick: () => void) {
  const cb = useRef(tick);
  cb.current = tick;
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => cb.current(), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}
export function LogoMark({
  size = 28
}: {
  size?: number;
}) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <rect x="8" y="9" width="16" height="3" rx="1.5" fill="var(--primary-foreground)" />
      <rect x="8" y="14.5" width="12" height="3" rx="1.5" fill="var(--primary-foreground)" />
      <rect x="8" y="20" width="16" height="3" rx="1.5" fill="var(--primary-foreground)" />
    </svg>;
}
export function Logo({
  size = 28
}: {
  size?: number;
}) {
  return <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} />
      <span className="font-display text-[19px] font-semibold tracking-[-0.02em] text-foreground">
        bookkeep<span className="text-primary">rr</span>
      </span>
    </span>;
}
export function TypePill({
  type,
  size = 'sm'
}: {
  type: ContentType;
  size?: 'xs' | 'sm';
}) {
  return <span className={`inline-flex items-center rounded-full font-mono font-semibold uppercase leading-none tracking-[0.06em] ${size === 'xs' ? 'h-[18px] px-1.5 text-[9.5px]' : 'h-[22px] px-2 text-[10.5px]'}`} style={{
    background: TYPE_VAR[type],
    color: 'var(--on-type)'
  }}>
      {TYPE_LABEL[type]}
    </span>;
}

/** Approved card rule: top-right dot with a glyph per state, ring + ripple when something new landed. */
export function StatusDot({
  state,
  fresh,
  size = 'md',
  animate = false
}: {
  state: DotState;
  fresh?: boolean;
  size?: 'xs' | 'sm' | 'md';
  animate?: boolean;
}) {
  const m = DOT_META[state];
  const box = size === 'md' ? 'size-6' : size === 'sm' ? 'size-[18px]' : 'size-[14px]';
  const dot = size === 'md' ? 'size-4' : size === 'sm' ? 'size-3' : 'size-[9px]';
  const glyph = size === 'md' ? 'size-2.5' : size === 'sm' ? 'size-2' : 'size-[6px]';
  const Glyph = state === 'complete' ? Check : state === 'missing' ? Minus : state === 'downloading' ? ArrowDown : X;
  const label = fresh ? `${m.label}, new release` : m.label;
  return <span className={`relative grid ${box} shrink-0 place-items-center rounded-full border border-border bg-card`} role="img" aria-label={label} title={label}>
      {fresh && <span className="status-pulse absolute inset-0 rounded-full" aria-hidden />}
      <span key={animate ? state : undefined} className={`grid ${dot} place-items-center rounded-full ${state === 'downloading' ? 'status-spin' : ''} ${animate ? 'flip' : ''}`} style={{
      background: m.color,
      color: state === 'missing' ? 'var(--warn-foreground)' : 'var(--on-type)'
    }}>
        <Glyph className={glyph} strokeWidth={4} aria-hidden />
      </span>
    </span>;
}
export function NewChip({
  small = false
}: {
  small?: boolean;
}) {
  return <span className={`inline-flex shrink-0 items-center rounded-full bg-primary font-mono font-semibold uppercase leading-none tracking-[0.08em] text-primary-foreground ${small ? 'h-[16px] px-1.5 text-[8.5px]' : 'h-6 px-2 text-[11px]'}`}>
      New
    </span>;
}
export function AvailabilityLine({
  state,
  text,
  small = false
}: {
  state: DotState;
  text: string;
  small?: boolean;
}) {
  return <div className={`flex min-w-0 items-center gap-1.5 font-mono text-foreground/80 tnum ${small ? 'mt-0.5 text-[10px]' : 'mt-1 text-[12.5px]'}`}>
      <span className={`${small ? 'size-1' : 'size-1.5'} shrink-0 rounded-full`} style={{
      background: DOT_META[state].color
    }} aria-hidden />
      <span className="truncate">{text}</span>
    </div>;
}
export function Cover({
  src,
  title,
  className = '',
  style
}: {
  src: string;
  title: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={`grid place-items-center bg-[var(--elevated-2)] p-2 text-center font-display text-[13px] text-muted-foreground ${className}`} style={style}>
        {title}
      </div>;
  return <img src={src} alt={`${title} cover`} loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} style={style} draggable={false} />;
}

/** A library card that follows the approved rule (status cluster top right, availability-only footer). */
export function MiniCard({
  title,
  cover,
  state,
  line,
  fresh,
  size = 'md',
  type,
  animateDot
}: {
  title: string;
  cover: string;
  state: DotState;
  line: string;
  fresh?: boolean;
  size?: 'xs' | 'sm' | 'md';
  type?: ContentType;
  animateDot?: boolean;
}) {
  const xs = size === 'xs';
  return <div className="min-w-0">
      <div className={`relative aspect-[2/3] overflow-hidden ${xs ? 'rounded-md' : 'rounded-xl'} shadow-lg shadow-black/25`}>
        <Cover src={cover} title={title} className="h-full w-full" />
        {type && !xs && <div className="absolute left-1.5 top-1.5">
            <TypePill type={type} size="xs" />
          </div>}
        <div className={`absolute flex items-center gap-1 ${xs ? 'right-1 top-1' : 'right-2 top-2'}`}>
          {fresh && <NewChip small={size !== 'md'} />}
          <StatusDot state={state} fresh={fresh} size={size} animate={animateDot} />
        </div>
      </div>
      <div className={`${xs ? 'mt-1 text-[10px] leading-[13px]' : size === 'sm' ? 'mt-2 text-[12.5px] leading-4' : 'mt-3 text-[14.5px] leading-5'} truncate font-medium text-foreground`}>{title}</div>
      <AvailabilityLine state={state} text={line} small={xs} />
    </div>;
}
export function Chip({
  children,
  lit = false,
  className = ''
}: {
  children: ReactNode;
  lit?: boolean;
  className?: string;
}) {
  return <span className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[12px] transition-colors duration-300 ${lit ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-[var(--elevated-2)] text-foreground/85'} ${className}`}>
      {children}
    </span>;
}
export function SectionHead({
  eyebrow,
  title,
  body,
  center = false
}: {
  eyebrow: string;
  title: ReactNode;
  body?: ReactNode;
  center?: boolean;
}) {
  return <div className={center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      <Reveal>
        <div className="eyebrow">{eyebrow}</div>
      </Reveal>
      <Reveal delay={60}>
        <h2 className="mt-3 text-balance text-[32px] font-semibold leading-[1.08] tracking-[-0.025em] text-foreground sm:text-[44px]">{title}</h2>
      </Reveal>
      {body && <Reveal delay={120}>
          <p className="mt-4 text-[16.5px] leading-[1.6] text-muted-foreground sm:text-[17.5px]">{body}</p>
        </Reveal>}
    </div>;
}
export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}
export const btnPrimary = 'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]';
export const btnGhost = 'inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-[var(--elevated)] px-5 text-[15px] font-medium text-foreground transition hover:bg-[var(--elevated-2)] active:scale-[0.98]';