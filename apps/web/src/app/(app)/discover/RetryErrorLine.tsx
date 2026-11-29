'use client';

import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Inline error line for a failed Discover request or source, with a Retry button. */
export function RetryErrorLine({
  message,
  onRetry,
  retrying,
  link,
}: {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
  /** An optional place to fix the cause (e.g. the settings page). */
  link?: { href: string; label: string };
}): React.JSX.Element {
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[13px]"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-err" />
      <span className="min-w-0 flex-1 text-muted-foreground">
        {message}
        {link ? (
          <>
            {' '}
            <Link href={link.href} className="font-medium text-primary hover:underline">
              {link.label}
            </Link>
          </>
        ) : null}
      </span>
      <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
        Retry
      </Button>
    </div>
  );
}
