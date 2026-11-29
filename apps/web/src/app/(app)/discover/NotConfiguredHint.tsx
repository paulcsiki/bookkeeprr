'use client';

import Link from 'next/link';
import { Settings2 } from 'lucide-react';
import type { NotConfiguredProvider } from '@/app/api/discover/search/route';
import { providerLabel } from './ProviderErrorNotice';

const WHAT: Record<NotConfiguredProvider['provider'], string> = {
  comicvine: 'needs an API key',
  googlebooks: 'needs an API key',
  mal: 'needs a client id',
  novelupdates: 'needs FlareSolverr',
};

/**
 * One quiet line per search provider that is switched on but not set up
 * (skipped by search), with a link to where it is set up. Not an outage, so
 * it is styled as a hint, not a warning.
 */
export function NotConfiguredHint({
  items,
  className,
}: {
  items: NotConfiguredProvider[] | undefined;
  className?: string;
}): React.JSX.Element | null {
  if (!items || items.length === 0) return null;
  const unique = [...new Map(items.map((i) => [i.provider, i])).values()];
  return (
    <div data-testid="discover-not-configured" className={className}>
      {unique.map((i) => (
        <p key={i.provider} className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {providerLabel(i.provider)} is not set up ({WHAT[i.provider]}), so it was skipped.{' '}
            <Link href={i.settingsPath} className="text-primary underline-offset-2 hover:underline">
              Set it up
            </Link>
          </span>
        </p>
      ))}
    </div>
  );
}
