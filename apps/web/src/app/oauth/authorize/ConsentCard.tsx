'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bot,
  CalendarClock,
  Check,
  ExternalLink,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Skeleton, cn } from '@bookkeeprr/ui';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  AccessBadge,
  AccessChoices,
  BADGE,
  FullAccessWarning,
  NOTICE_TONE,
  Notice,
  Segmented,
  type AgentAccess,
} from '@/components/agents/AgentPrimitives';
import { apiFetch } from '@/lib/api-fetch';
import { navigateTo } from '@/lib/oauth-navigate';
import {
  displayRedirect,
  expiryLabel,
  redirectWithError,
  toRequestSearch,
  type AuthorizeQuery,
} from '@/lib/oauth-consent';

type Access = AgentAccess;
type Days = 7 | 30 | 90;
const DURATIONS: readonly Days[] = [7, 30, 90];
const AGENTS_HREF = '/account/ai-agents';

type RequestInfo = {
  client: { name: string; redirectHost: string; clientUri: string | null };
  requestedAccess: Access;
  user: { username: string; role: string };
};

type View =
  | { kind: 'loading' }
  | { kind: 'consent'; info: RequestInfo }
  | { kind: 'invalid'; error: string }
  | { kind: 'redirectable'; error: string; description: string }
  | { kind: 'must-change-password' }
  | { kind: 'load-failed'; message: string }
  | { kind: 'done'; info: RequestInfo; decision: 'approve' | 'deny'; days: Days; access: Access };

type ErrorBody = {
  error?: string;
  description?: string;
  redirectable?: boolean;
  message?: string;
};

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Maps a 400/403 body from either authorize endpoint to an error view, if it is one. */
function errorView(status: number, body: ErrorBody | null): View | null {
  if (status === 403 && body?.error === 'must_change_password') {
    return { kind: 'must-change-password' };
  }
  if (status === 400 && body && typeof body.redirectable === 'boolean' && body.error) {
    return body.redirectable
      ? { kind: 'redirectable', error: body.error, description: body.description ?? body.error }
      : { kind: 'invalid', error: body.error };
  }
  return null;
}

/** Shown for a decision 403 other than must_change_password: the CSRF origin check failed. */
export const ORIGIN_MISMATCH_MESSAGE =
  "Approval was blocked because this page's address doesn't match the server's public address. Ask an admin to set Settings, Authentication, Server address to the address in your browser, or make sure your reverse proxy forwards X-Forwarded-Proto and X-Forwarded-Host.";

const CARD =
  'flex w-full flex-col gap-[1.4rem] rounded-[0.875rem] border border-border bg-card p-5 shadow-2xl sm:p-7';
const GROUP_LABEL =
  'mb-0.5 flex items-center gap-1.5 p-0 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground';

function StateIcon({
  tone,
  children,
}: {
  tone: 'neutral' | 'ok' | 'danger';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      aria-hidden
      className={cn(
        'grid size-12 place-items-center rounded-full border',
        tone === 'neutral' && 'border-border bg-secondary text-muted-foreground',
        tone === 'ok' && 'border-transparent bg-primary text-primary-foreground',
        tone === 'danger' && NOTICE_TONE.danger,
      )}
    >
      {children}
    </div>
  );
}

function StateCard({
  icon,
  title,
  children,
  live,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  children: React.ReactNode;
  live?: boolean;
}): React.JSX.Element {
  return (
    <section
      className={CARD}
      aria-labelledby="consent-state-title"
      aria-live={live ? 'polite' : undefined}
    >
      {icon}
      <h1
        id="consent-state-title"
        className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-display text-[1.4rem] font-semibold"
      >
        {title}
      </h1>
      {children}
    </section>
  );
}

/** An attacker-chosen client name: plain text, truncated, full name on hover. */
function ClientName({ name }: { name: string }): React.JSX.Element {
  return (
    <span className="inline-block max-w-full truncate align-bottom" title={name}>
      {name}
    </span>
  );
}

function Copy({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className="-mt-2.5 mb-0 text-[0.9rem] leading-normal text-muted-foreground">{children}</p>
  );
}

function Facts({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <dl className="m-0 grid grid-cols-1 gap-3 rounded-md border border-border bg-background px-4 py-3.5 sm:grid-cols-2">
      {children}
    </dl>
  );
}

function Fact({
  label,
  children,
  mono,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-[0.6875rem] uppercase tracking-[0.06em] text-muted-foreground">
        {label}
      </dt>
      <dd className={cn('m-0 break-all text-[0.85rem]', mono && 'font-mono')}>{children}</dd>
    </div>
  );
}

function LoadingCard(): React.JSX.Element {
  return (
    <section className={CARD} data-testid="consent-loading" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-[3rem_1fr] items-center gap-3.5">
        <Skeleton variant="circle" width={48} height={48} />
        <div className="flex flex-col gap-2">
          <Skeleton variant="line" width="80%" height={20} />
          <Skeleton variant="line" width="45%" />
        </div>
      </div>
      <Skeleton variant="line" width="100%" height={38} />
      <div className="flex flex-col gap-2">
        <Skeleton variant="line" width="30%" />
        <Skeleton variant="line" width="100%" height={44} />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton variant="line" width="35%" />
        <Skeleton variant="line" width="100%" height={72} />
        <Skeleton variant="line" width="100%" height={72} />
      </div>
      <Skeleton variant="line" width="100%" height={42} />
    </section>
  );
}

function ConsentForm({
  info,
  query,
  onDone,
  onErrorView,
}: {
  info: RequestInfo;
  query: AuthorizeQuery;
  onDone: (decision: 'approve' | 'deny', days: Days, access: Access) => void;
  onErrorView: (v: View) => void;
}): React.JSX.Element {
  const [days, setDays] = useState<Days>(30);
  const [access, setAccess] = useState<Access>(info.requestedAccess);
  const [pending, setPending] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Guards against a second submit landing before the disabled state renders.
  const inFlight = useRef(false);
  const redirect = displayRedirect(query.redirectUri);
  const busy = pending !== null;

  async function decide(decision: 'approve' | 'deny'): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(decision);
    setError(null);
    try {
      const res = await apiFetch('/api/oauth/authorize/decision', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...query, decision, days, access }),
      });
      const body = await readJson<ErrorBody & { redirectTo?: string }>(res);
      if (res.ok && typeof body?.redirectTo === 'string') {
        navigateTo(body.redirectTo);
        onDone(decision, days, access);
        return;
      }
      const ev = errorView(res.status, body);
      if (ev) {
        onErrorView(ev);
        return;
      }
      setError(
        res.status === 403
          ? ORIGIN_MISMATCH_MESSAGE
          : `Your decision was not saved: ${
              body?.message ?? body?.description ?? body?.error ?? `Request failed (${res.status})`
            }`,
      );
    } catch {
      setError(
        'Your decision was not saved: Could not reach bookkeeprr. Check your connection and try again.',
      );
    }
    inFlight.current = false;
    setPending(null);
  }

  return (
    <section className={CARD} aria-labelledby="consent-title">
      <header className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-3.5">
        <div
          aria-hidden
          className="grid size-12 place-items-center rounded-xl border border-border bg-secondary text-primary"
        >
          <Bot size={22} />
        </div>
        <div className="min-w-0">
          <h1
            id="consent-title"
            className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-display text-[1.35rem] font-semibold leading-tight"
          >
            <span className="block max-w-full truncate text-foreground" title={info.client.name}>
              {info.client.name}
            </span>
            <span>wants to act as you</span>
          </h1>
          <p className="mb-0 mt-1 flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
            Signed in as{' '}
            <strong className="font-medium text-foreground">{info.user.username}</strong>
            <span
              className={cn(BADGE, 'border border-border bg-secondary uppercase text-foreground')}
            >
              {info.user.role}
            </span>
          </p>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border bg-background px-3 py-2.5 text-[0.8125rem]">
        <span className="text-muted-foreground">Will return to</span>
        <span className="min-w-0 break-all font-mono text-[0.78rem] text-foreground">
          {redirect.showFull ? redirect.full : redirect.host}
        </span>
        <span className="ml-auto rounded-full bg-secondary px-2 py-0.5 text-[0.6875rem] font-semibold text-muted-foreground">
          Name not verified
        </span>
      </div>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
        <legend className={GROUP_LABEL}>
          <CalendarClock size={14} /> How long
        </legend>
        <Segmented<Days>
          label="Duration"
          value={days}
          onChange={setDays}
          options={DURATIONS.map((d) => ({ value: d, label: `${d} days`, disabled: busy }))}
        />
        <p className="m-0 text-[0.8125rem] leading-snug text-muted-foreground">
          Access ends{' '}
          <span className="font-mono text-foreground">{expiryLabel(days, new Date())}</span>. It
          can&apos;t be extended; the agent will ask again.
        </p>
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
        <legend className={GROUP_LABEL}>
          <ShieldCheck size={14} /> What it can do
        </legend>
        <AccessChoices
          value={access}
          onChange={setAccess}
          disabled={busy}
          order={['full', 'read']}
          fullExtra={
            <span className={cn(BADGE, 'bg-primary text-primary-foreground')}>
              as {info.user.username}
            </span>
          }
        />
        {access === 'full' && <FullAccessWarning role={info.user.role} />}
      </fieldset>

      {error !== null && (
        <Notice tone="danger" role="alert" icon={<ShieldAlert size={15} />}>
          {error}
        </Notice>
      )}

      <footer className="grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_1fr]">
        <Button
          type="button"
          variant="outline"
          className="h-[2.6rem]"
          disabled={busy}
          loading={pending === 'deny'}
          onClick={() => void decide('deny')}
        >
          Deny
        </Button>
        <Button
          type="button"
          className="order-first h-[2.6rem] sm:order-none"
          disabled={busy}
          loading={pending === 'approve'}
          onClick={() => void decide('approve')}
        >
          {pending === 'approve' ? 'Approving' : `Approve for ${days} days`}
        </Button>
      </footer>
      <p className="-mt-2 mb-0 text-center text-xs text-muted-foreground">
        You can revoke access anytime in Account, AI agents.
      </p>
    </section>
  );
}

/**
 * The OAuth consent card: validates the agent's authorization request, lets the
 * user pick a duration and access level, and sends the decision. Client names
 * come from open client registration, so they are always rendered as text.
 */
export function ConsentCard({ query }: { query: AuthorizeQuery }): React.JSX.Element {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const search = toRequestSearch(query);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch(`/api/oauth/authorize/request?${search}`);
        // 401: apiFetch is already sending the user to /login; keep the skeleton.
        if (res.status === 401) return;
        const body = await readJson<RequestInfo & ErrorBody>(res);
        if (cancelled) return;
        if (res.ok && body?.client) {
          setView({ kind: 'consent', info: body });
          return;
        }
        setView(
          errorView(res.status, body) ?? {
            kind: 'load-failed',
            message: body?.message ?? body?.error ?? `Request failed (${res.status})`,
          },
        );
      } catch {
        if (!cancelled) {
          setView({ kind: 'load-failed', message: 'Could not reach bookkeeprr.' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [search, attempt]);

  switch (view.kind) {
    case 'loading':
      return <LoadingCard />;

    case 'consent':
      return (
        <ConsentForm
          info={view.info}
          query={query}
          onErrorView={setView}
          onDone={(decision, days, access) =>
            setView({ kind: 'done', info: view.info, decision, days, access })
          }
        />
      );

    case 'done': {
      const name = view.info.client.name;
      return view.decision === 'approve' ? (
        <StateCard
          live
          icon={
            <StateIcon tone="ok">
              <Check size={22} />
            </StateIcon>
          }
          title={
            <>
              <ClientName name={name} /> <span>is connected</span>
            </>
          }
        >
          <Copy>
            Return to <ClientName name={name} /> to continue. You can close this tab.
          </Copy>
          <Facts>
            <Fact label="Access">
              <AccessBadge access={view.access} />
            </Fact>
            <Fact label="Expires" mono>
              {expiryLabel(view.days, new Date())}
            </Fact>
          </Facts>
          <div className="flex flex-wrap gap-2">
            <Link
              href={AGENTS_HREF}
              target="_blank"
              rel="noopener"
              className={buttonVariants({ variant: 'outline' })}
            >
              Manage AI agents <ExternalLink size={14} />
            </Link>
          </div>
        </StateCard>
      ) : (
        <StateCard
          live
          icon={
            <StateIcon tone="neutral">
              <X size={22} />
            </StateIcon>
          }
          title="Access denied"
        >
          <Copy>
            <ClientName name={name} /> was told you declined. Nothing was shared.
          </Copy>
        </StateCard>
      );
    }

    case 'invalid':
      return (
        <StateCard
          icon={
            <StateIcon tone="danger">
              <ShieldAlert size={22} />
            </StateIcon>
          }
          title="This sign-in link is not valid"
        >
          <Copy>
            The agent sent a request bookkeeprr can&apos;t verify, so nothing was shared and you
            won&apos;t be redirected. Start the connection again from your agent.
          </Copy>
          <Facts>
            <Fact label="Reason" mono>
              {view.error}
            </Fact>
          </Facts>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              <ArrowLeft size={15} /> Back to bookkeeprr
            </Link>
          </div>
        </StateCard>
      );

    case 'redirectable':
      return (
        <StateCard
          icon={
            <StateIcon tone="danger">
              <ShieldAlert size={22} />
            </StateIcon>
          }
          title="The agent sent an incomplete request"
        >
          <Copy>{view.description}</Copy>
          <Facts>
            <Fact label="Reason" mono>
              {view.error}
            </Fact>
          </Facts>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigateTo(redirectWithError(query, view.error))}
            >
              Return to the agent <ExternalLink size={14} />
            </Button>
          </div>
        </StateCard>
      );

    case 'must-change-password':
      return (
        <StateCard
          icon={
            <StateIcon tone="neutral">
              <KeyRound size={22} />
            </StateIcon>
          }
          title="Change your password first"
        >
          <Copy>
            Your account needs a new password before you can connect an agent. Change it, then start
            the connection again from your agent.
          </Copy>
          <div className="flex flex-wrap gap-2">
            <Link href="/change-password" className={buttonVariants({ variant: 'default' })}>
              Change password
            </Link>
          </div>
        </StateCard>
      );

    case 'load-failed':
      return (
        <StateCard
          icon={
            <StateIcon tone="danger">
              <ShieldAlert size={22} />
            </StateIcon>
          }
          title="Could not load this request"
        >
          <Copy>{view.message}</Copy>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setView({ kind: 'loading' });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </div>
        </StateCard>
      );
  }
}
