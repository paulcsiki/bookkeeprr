'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { CommandPalette } from '@/components/search/CommandPalette';

/**
 * Top-bar search affordance. Looks like a search box but is a button: clicking
 * opens the global search palette, which searches what is already in the
 * library (plus pages and actions). Cmd/Ctrl+K toggles it from anywhere.
 * Adding new things lives in Discover, which the palette hands off to.
 */
export function SearchTrigger(): React.JSX.Element {
  const [open, setOpen] = useState(false);

  // Global Cmd/Ctrl+K shortcut. Safe to always intercept: it never conflicts
  // with a plain typing context the way a bare key would.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search your library"
        aria-keyshortcuts="Meta+K Control+K"
        aria-haspopup="dialog"
        className="flex h-9 w-[240px] items-center gap-2 rounded-md border border-border bg-elevated px-3 text-sm text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] xl:w-[300px]"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left">Search your library</span>
        <kbd className="rounded border border-border bg-card px-1.5 font-mono text-[11px] text-muted-foreground">
          ⌘K
        </kbd>
      </button>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
}
