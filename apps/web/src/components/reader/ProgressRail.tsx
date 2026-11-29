'use client';

import { useRef, useState, type ReactNode } from 'react';
import { posFromClientX } from './lib/format';

export interface ProgressRailProps {
  /** Current position, 0..1. */
  position: number;
  /** Chapter starts, 0..1 (drawn as ticks). */
  ticks?: number[];
  /** Left label (where you are). */
  left: ReactNode;
  /** Right label (percent / time left). */
  right: ReactNode;
  /** Seek to a 0..1 position (click, drag or arrow keys). */
  onScrub?: (pos: number) => void;
  /** Preview shown above the rail while hovering or dragging. */
  bubble?: (pos: number) => ReactNode;
}

/**
 * The bottom rail: a scrubber with chapter ticks, a hover / drag preview
 * bubble and two mono labels. Lives in the reader's footer (bar chrome).
 */
export function ProgressRail({
  position,
  ticks = [],
  left,
  right,
  onScrub,
  bubble,
}: ProgressRailProps): React.JSX.Element {
  const railRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const pct = Math.max(0, Math.min(1, position)) * 100;

  const at = (clientX: number): number => {
    const el = railRef.current;
    if (!el) return 0;
    return posFromClientX(clientX, el.getBoundingClientRect());
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setDragging(true);
    const p = at(e.clientX);
    setHover(p);
    onScrub?.(p);
    const move = (ev: PointerEvent) => {
      const q = at(ev.clientX);
      setHover(q);
      onScrub?.(q);
    };
    const up = () => {
      setDragging(false);
      setHover(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <footer
      data-testid="reader-rail"
      className="relative z-30 shrink-0 border-t border-[var(--reader-line)] bg-[var(--reader-chrome)] px-4 pb-3 pt-3 md:px-6"
    >
      <div
        ref={railRef}
        data-reader-rail
        role="slider"
        tabIndex={0}
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        onPointerDown={onPointerDown}
        onMouseMove={(e) => setHover(at(e.clientX))}
        onMouseLeave={() => {
          if (!dragging) setHover(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            // Keep the reader's page-turn handler from also firing.
            e.stopPropagation();
            e.preventDefault();
            const step = e.key === 'ArrowRight' ? 0.01 : -0.01;
            onScrub?.(Math.max(0, Math.min(1, position + step)));
          }
        }}
        className="group relative flex h-5 cursor-pointer touch-none items-center"
      >
        <div className="relative h-1 w-full rounded-full bg-[var(--reader-line-2)] transition-all group-hover:h-1.5">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-[var(--reader-accent)]"
            style={{ width: `${pct}%` }}
          />
          {ticks
            .filter((t) => t > 0.001 && t < 0.999)
            .map((t, i) => (
              <span
                key={`${t}:${i}`}
                data-testid="reader-rail-tick"
                className="absolute top-1/2 h-2.5 w-0.5 -translate-y-1/2 rounded-full bg-[var(--reader-faint)]"
                style={{ left: `${t * 100}%` }}
              />
            ))}
        </div>
        <span
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--reader-chrome)] bg-[var(--reader-accent)] shadow transition group-hover:scale-125"
          style={{ left: `${pct}%` }}
        />
        {hover !== null && bubble && (
          <div
            data-testid="reader-scrub-bubble"
            className="pointer-events-none absolute bottom-7 -translate-x-1/2"
            style={{ left: `clamp(90px, ${hover * 100}%, calc(100% - 90px))` }}
          >
            <div className="rd-popin rounded-xl border border-[var(--reader-line-2)] bg-[var(--reader-chrome)] p-2 shadow-2xl">
              {bubble(hover)}
            </div>
          </div>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-4 font-mono text-[12px] text-[var(--reader-ink-soft)]">
        <span className="truncate" data-testid="reader-rail-left">
          {left}
        </span>
        <span className="shrink-0" data-testid="reader-rail-right">
          {right}
        </span>
      </div>
    </footer>
  );
}
