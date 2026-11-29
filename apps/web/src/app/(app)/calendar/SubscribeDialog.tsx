'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarPlus, Check, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { useCopyFeedback } from '@/lib/use-copy-feedback';
import { CopyFailed } from '@/components/agents/AgentPrimitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Feed = { token: string; url: string; webcalUrl: string };

/** The feed link with its private key hidden, for display only. */
export function maskFeedUrl(url: string): string {
  return url.replace(/([?&]token=)[^&]*/, '$1••••');
}

/** Google Calendar's "add by URL" link for a webcal feed. */
export function googleCalendarUrl(webcalUrl: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`;
}

/**
 * Calendar page "Subscribe" action: the signed-in user's private iCal feed
 * link (GET /api/calendar/feed, created on first use, so only fetched once the
 * dialog opens), a copy button, calendar-app and Google Calendar shortcuts,
 * and "Make a new link" (POST) behind a confirmation, since the old link stops
 * working everywhere it is subscribed. Session only: the route refuses API keys.
 */
export function SubscribeButton(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarPlus className="h-3.5 w-3.5" />
        Subscribe
      </Button>
      <SubscribeDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function SubscribeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirmRenew, setConfirmRenew] = useState(false);
  const [renewing, setRenewing] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    try {
      const r = await apiFetch('/api/calendar/feed', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      setFeed((await r.json()) as Feed);
    } catch {
      setFailed(true);
    }
  }, []);

  // navigator.clipboard is missing on plain-http installs and can refuse the
  // write; then the full link is revealed in a selectable field instead.
  const { copied, failed: copyFailed, copy: copyText, reset: resetCopy } = useCopyFeedback();

  useEffect(() => {
    if (!open) {
      setConfirmRenew(false);
      // Closing hides the revealed link again: reopening must not show the
      // private link unprompted (or move initial focus into it).
      resetCopy();
      return;
    }
    if (feed === null) void load();
  }, [open, feed, load, resetCopy]);
  useEffect(() => {
    if (copied === 'feed-url') toast.success('Calendar link copied');
  }, [copied]);

  function copy(): void {
    if (feed) copyText('feed-url', feed.url);
  }

  async function renew(): Promise<void> {
    setRenewing(true);
    try {
      const r = await apiFetch('/api/calendar/feed', { method: 'POST' });
      if (!r.ok) throw new Error(String(r.status));
      setFeed((await r.json()) as Feed);
      setConfirmRenew(false);
      toast.success('New calendar link', {
        description: 'The old link no longer works. Subscribe again with this one.',
      });
    } catch {
      toast.error('Could not make a new link');
    } finally {
      setRenewing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Subscribe</DialogTitle>
          <DialogDescription>
            Add these release dates to your calendar app. It updates on its own.
          </DialogDescription>
        </DialogHeader>

        {failed ? (
          <div className="space-y-3">
            <p className="text-sm text-err">
              Couldn&apos;t get your calendar link. The server may be unreachable.
            </p>
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {/* Until the feed loads these are inert placeholders, not links:
                  an anchor with href="#" would still navigate (or open a blank
                  tab) when clicked, whatever aria-disabled says. */}
              <Button asChild size="sm">
                {feed ? (
                  <a href={feed.webcalUrl}>
                    <CalendarPlus className="h-3.5 w-3.5" />
                    Open in calendar app
                  </a>
                ) : (
                  <span aria-disabled="true" className="pointer-events-none opacity-50">
                    <CalendarPlus className="h-3.5 w-3.5" />
                    Open in calendar app
                  </span>
                )}
              </Button>
              <Button asChild variant="outline" size="sm">
                {feed ? (
                  <a
                    href={googleCalendarUrl(feed.webcalUrl)}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Add to Google Calendar
                  </a>
                ) : (
                  <span aria-disabled="true" className="pointer-events-none opacity-50">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Add to Google Calendar
                  </span>
                )}
              </Button>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted py-1.5 pl-3 pr-1.5">
              {feed ? (
                <span
                  data-testid="cal-subscribe-url"
                  className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
                >
                  {maskFeedUrl(feed.url)}
                </span>
              ) : (
                <span className="h-2.5 flex-1 animate-pulse rounded bg-elevated-2" />
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Copy calendar link"
                disabled={!feed}
                onClick={copy}
              >
                {copied === 'feed-url' ? (
                  <Check className="h-3.5 w-3.5 text-ok" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
            {feed && copyFailed === 'feed-url' ? (
              <div>
                <Input
                  data-testid="cal-subscribe-manual"
                  aria-label="Calendar link"
                  readOnly
                  autoFocus
                  value={feed.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="font-mono text-xs"
                />
                <CopyFailed />
              </div>
            ) : null}

            <p className="text-xs leading-relaxed text-muted-foreground">
              Paste the link into Apple Calendar (File, New Calendar Subscription), Google Calendar
              (Other calendars, From URL) or Outlook (Add calendar, Subscribe from web). It contains
              a private key, so only share it with people you trust.
            </p>

            {confirmRenew ? (
              <div className="space-y-3 rounded-lg border border-border bg-elevated p-3.5">
                <div className="flex gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                  <p className="text-sm">
                    The current link stops working in every calendar subscribed to it. You will need
                    to subscribe again with the new one.
                  </p>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRenew(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={renewing}
                    onClick={() => void renew()}
                  >
                    Make a new link
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="link"
                size="sm"
                className="h-auto px-0"
                disabled={!feed}
                onClick={() => setConfirmRenew(true)}
              >
                Make a new link
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
