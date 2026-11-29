'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { cn } from '@/lib/utils';

/**
 * One row action. The SAME array feeds a row's ellipsis button menu and its
 * right-click menu, so the two surfaces can never drift apart.
 */
export type RowMenuItem = {
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  /** Navigates instead of calling onSelect. */
  href?: string;
  danger?: boolean;
  /** Draw a separator above this item. */
  sep?: boolean;
  disabled?: boolean;
  /** Shown next to a disabled item to say why. */
  hint?: string;
};

/** Editable targets keep the browser's own menu (paste, spellcheck, ...). */
function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  return (
    el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null
  );
}

/**
 * Right-click (or long-press on touch) anywhere on a row opens the row's action
 * menu. Covers the row's own links too, so the menu works across the whole row;
 * only editable fields keep the native menu. With no items the row is rendered
 * untouched, so rows without an actions button get no context menu either.
 *
 * `children` must be a single element that forwards refs and props.
 */
export function RowContextMenu({
  items,
  label,
  children,
}: {
  items: readonly RowMenuItem[];
  /** Accessible name of the menu, e.g. "Actions for Volume 1". */
  label: string;
  children: React.ReactElement;
}): React.JSX.Element {
  if (items.length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        // Stop Radix from opening (without preventDefault, so the native menu
        // still shows) when the right-click lands in an editable field.
        onContextMenuCapture={(e) => {
          if (isEditable(e.target)) e.stopPropagation();
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={label} className="min-w-[13rem]">
        {items.map((it) => {
          const Icon = it.icon;
          const body = (
            <>
              {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
              <span className="flex-1">{it.label}</span>
              {it.hint && it.disabled && (
                <span className="text-[11.5px] text-muted-foreground">{it.hint}</span>
              )}
            </>
          );
          const cls = cn(it.danger && !it.disabled && 'text-err focus:text-err');
          return (
            <Fragment key={it.label}>
              {it.sep && <ContextMenuSeparator />}
              {it.href && !it.disabled ? (
                <ContextMenuItem asChild className={cls}>
                  <Link href={it.href}>{body}</Link>
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  className={cls}
                  disabled={it.disabled}
                  onSelect={() => it.onSelect?.()}
                >
                  {body}
                </ContextMenuItem>
              )}
            </Fragment>
          );
        })}
      </ContextMenuContent>
    </ContextMenu>
  );
}
