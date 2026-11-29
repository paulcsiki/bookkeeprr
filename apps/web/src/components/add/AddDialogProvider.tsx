'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import type { ContentType } from '@/server/content-type';
import { AddDialog } from './AddDialog';
import { AddTargetContext, type AddTarget } from './add-target';

export type OpenAddDialogOptions = {
  /** Pre-populate the search input with this query. */
  query?: string;
  /** Pre-select a content-type filter chip. */
  contentType?: ContentType;
  /**
   * Admin only: titles added in this session join this collection (sent as
   * `bookSeriesId`, only for ebooks and audiobooks of the collection's `contentType`).
   */
  bookSeriesId?: number;
};

type AddDialogContextValue = {
  isOpen: boolean;
  open: (opts?: OpenAddDialogOptions) => void;
  close: () => void;
};

const AddDialogContext = createContext<AddDialogContextValue | null>(null);

/**
 * Provides the global "Add to library" dialog. Any descendant can call
 * `useAddDialog().open()` to launch the search-driven add flow. The dialog
 * itself is rendered once here, controlled by this provider's state.
 *
 * `open()` accepts an optional `{ query, contentType }` object to pre-populate
 * the search input and pre-select a content-type filter when opening from a
 * context where the target is already known (e.g. missing-book Add button on
 * the series page). All existing callers that call `open()` with no args are
 * unaffected.
 */
export function AddDialogProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const [initialOpts, setInitialOpts] = useState<OpenAddDialogOptions | undefined>(undefined);

  // The provider lives in the app layout and survives navigation, so close the
  // dialog whenever the route changes (e.g. after "Add & configure").
  const pathname = usePathname();
  const lastPathname = useRef(pathname);
  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    setIsOpen(false);
  }, [pathname]);

  const open = useCallback((opts?: OpenAddDialogOptions) => {
    setInitialOpts(opts);
    setIsOpen(true);
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  const value = useMemo<AddDialogContextValue>(
    () => ({ isOpen, open, close }),
    [isOpen, open, close],
  );

  const target = useMemo<AddTarget>(
    () =>
      initialOpts?.bookSeriesId !== undefined && initialOpts.contentType !== undefined
        ? { bookSeriesId: initialOpts.bookSeriesId, contentType: initialOpts.contentType }
        : null,
    [initialOpts],
  );

  return (
    <AddDialogContext.Provider value={value}>
      <AddTargetContext.Provider value={target}>
        {children}
        <AddDialog open={isOpen} onOpenChange={setIsOpen} initialOpts={initialOpts} />
      </AddTargetContext.Provider>
    </AddDialogContext.Provider>
  );
}

export function useAddDialog(): AddDialogContextValue {
  const ctx = useContext(AddDialogContext);
  if (ctx === null) {
    throw new Error('useAddDialog must be used within an <AddDialogProvider>');
  }
  return ctx;
}
