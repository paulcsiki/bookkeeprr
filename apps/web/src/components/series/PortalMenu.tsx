'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type MenuItem = {
  icon: LucideIcon;
  label: string;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  /** Draw a separator above this item. */
  sep?: boolean;
  disabled?: boolean;
};

type TriggerProps = {
  ref: (el: HTMLButtonElement | null) => void;
  onClick: () => void;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
};

/**
 * Action menu rendered in a portal on `document.body` with fixed positioning,
 * so no ancestor `overflow: hidden` or stacking context can clip it. Closes on
 * Esc, an outside click, scroll and resize. Arrow keys move between items.
 */
export function PortalMenu({
  items,
  label,
  width = 240,
  align = 'right',
  renderTrigger,
}: {
  items: MenuItem[];
  /** Accessible name of the menu. */
  label: string;
  width?: number;
  /** Which trigger edge the menu lines up with. */
  align?: 'left' | 'right';
  renderTrigger: (p: TriggerProps) => React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuH = menuRef.current?.offsetHeight ?? 0;
    let left = align === 'left' ? r.left : r.right - width;
    left = Math.max(8, Math.min(left, vw - width - 8));
    let top = r.bottom + 8;
    if (menuH > 0 && top + menuH > vh - 8 && r.top - 8 - menuH > 8) top = r.top - 8 - menuH;
    setPos({ top, left });
  }, [open, align, width]);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
    first?.focus();
    const onDown = (e: MouseEvent): void => {
      const n = e.target as Node;
      if (menuRef.current?.contains(n) || triggerRef.current?.contains(n)) return;
      close();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const els = Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
      );
      if (els.length === 0) return;
      e.preventDefault();
      const i = els.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
      els[next]?.focus();
    };
    const onScroll = (e: Event): void => {
      if (menuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onResize = (): void => close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  const itemCls = (it: MenuItem): string =>
    cn(
      'flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] outline-none hover:bg-hover focus-visible:bg-hover disabled:opacity-40',
      it.danger ? 'text-[var(--color-err)]' : 'text-foreground',
    );

  return (
    <>
      {renderTrigger({
        ref: (el) => {
          triggerRef.current = el;
        },
        onClick: () => setOpen((v) => !v),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
      })}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              className="fixed z-[70] overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-2xl"
              style={{
                width,
                maxWidth: 'calc(100vw - 16px)',
                top: pos?.top ?? -9999,
                left: pos?.left ?? -9999,
              }}
            >
              {items.map((it) => (
                <div key={it.label}>
                  {it.sep && <div className="my-1 h-px bg-border" role="separator" />}
                  {it.href ? (
                    <Link
                      href={it.href}
                      role="menuitem"
                      className={itemCls(it)}
                      onClick={() => close()}
                    >
                      <it.icon
                        className={cn('size-4', it.danger ? '' : 'text-muted-foreground')}
                        aria-hidden
                      />
                      {it.label}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={it.disabled}
                      className={itemCls(it)}
                      onClick={() => {
                        close();
                        it.onSelect?.();
                      }}
                    >
                      <it.icon
                        className={cn('size-4', it.danger ? '' : 'text-muted-foreground')}
                        aria-hidden
                      />
                      {it.label}
                    </button>
                  )}
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
