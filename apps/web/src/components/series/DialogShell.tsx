'use client';

import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Modal shell for the series page dialogs: icon tile, title, subtitle, close. */
export function DialogShell({
  open,
  onOpenChange,
  icon: Icon,
  title,
  sub,
  tone,
  width = 520,
  children,
  footer,
  onOpenAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: LucideIcon;
  title: string;
  sub?: ReactNode;
  tone?: 'danger';
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
  onOpenAutoFocus?: (e: Event) => void;
}): React.JSX.Element {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onOpenAutoFocus={onOpenAutoFocus}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          style={{ maxWidth: width }}
        >
          <div className="flex items-start gap-3.5 border-b border-border px-5 pb-4 pt-5">
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-xl',
                tone === 'danger' ? '' : 'bg-primary text-primary-foreground',
              )}
              style={
                tone === 'danger'
                  ? { background: 'var(--color-err)', color: 'var(--color-status-foreground)' }
                  : undefined
              }
            >
              <Icon className="size-[18px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="font-display text-[19px] font-semibold leading-tight text-foreground">
                {title}
              </DialogPrimitive.Title>
              {sub ? (
                <DialogPrimitive.Description className="mt-1 text-[13.5px] text-muted-foreground">
                  {sub}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">
                  {title}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close"
              className="-mr-1 -mt-1 grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          {children}
          {footer ? (
            <div className="flex items-center justify-end gap-2 border-t border-border bg-elevated px-5 py-3">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
