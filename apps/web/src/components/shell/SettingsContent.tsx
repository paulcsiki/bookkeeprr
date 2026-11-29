'use client';

import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Pages that use the full content width and height (the log viewer). */
const FULL_BLEED = ['/settings/logs'];

/** Settings content column: centred at a readable width, except full-bleed pages. */
export function SettingsContent({ children }: { children: React.ReactNode }): React.JSX.Element {
  const pathname = usePathname() ?? '';
  const full = FULL_BLEED.some((p) => pathname === p || pathname.startsWith(p + '/'));
  return (
    <div
      className={cn(full ? 'w-full' : 'mx-auto max-w-[1120px]')}
      data-full-bleed={full || undefined}
    >
      {children}
    </div>
  );
}
