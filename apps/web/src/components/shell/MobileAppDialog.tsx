'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Globe, ShieldCheck, Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  LATEST_MOBILE_APP,
  PAIR_STATUS_POLL_MS,
  pairFailureCopy,
  pairStatusCopy,
} from '@bookkeeprr/logic';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';
import {
  buildPairLink,
  formatCountdown,
  formatCountdownLong,
  normalizeServerUrl,
  PAIR_CODE_TTL_MS,
} from '@/lib/pair-link';

const STORAGE_KEY = 'bookkeeprr-pair-server-url';
const APP_STORE_URL = LATEST_MOBILE_APP.appStoreUrl;
const PLAY_STORE_URL = LATEST_MOBILE_APP.playStoreUrl;
const STATUS_POLL_MS = PAIR_STATUS_POLL_MS;
const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i;

export type PairPhase = 'loading' | 'waiting' | 'scanned' | 'done' | 'failed' | 'expired' | 'error';

type Pairing = { code: string; expiresAtMs: number };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function readStoredUrl(): string | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v !== null && normalizeServerUrl(v) !== null ? v : null;
  } catch {
    return null;
  }
}

function storeUrl(v: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, v);
  } catch {
    /* private mode: the address just is not remembered */
  }
}

/**
 * "bookkeeprr on your phone": store badges plus a single-use QR sign-in code.
 *
 * The QR encodes `buildPairLink(serverUrl, code)` and the phone redeems it at
 * POST /api/mobile/exchange, exactly as the shipped app expects. The dialog
 * follows the code through POST /api/mobile/pair-code/status: waiting (live
 * countdown), scanned (token being issued), done (device signed in) or
 * expired (codes are not silently renewed). "New code" is always offered:
 * it mints another and revokes the current one, valid or not.
 */
export function MobileAppDialog({ open, onOpenChange }: Props): React.JSX.Element {
  const [phase, setPhase] = useState<PairPhase>('loading');
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const [failReason, setFailReason] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState(PAIR_CODE_TTL_MS);
  const [serverUrl, setServerUrl] = useState('');
  const [editing, setEditing] = useState(false);
  const [draftUrl, setDraftUrl] = useState('');
  const [draftTouched, setDraftTouched] = useState(false);
  const mintingRef = useRef(false);
  const mountedRef = useRef(true);
  const codeRef = useRef<string | null>(null);
  const phaseRef = useRef<PairPhase>('loading');
  phaseRef.current = phase;

  // A code that is still waiting for a phone is a live credential: revoke it
  // when the user stops showing it. Fire and forget (`keepalive` lets it
  // finish while the page is going away); a scanned, done, failed or expired
  // code has nothing left to revoke.
  const revokeLiveCode = useCallback((): void => {
    const code = codeRef.current;
    if (code === null || phaseRef.current !== 'waiting') return;
    void apiFetch('/api/mobile/pair-code/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      keepalive: true,
    }).catch(() => {
      /* best effort: the code still expires on its own */
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const mint = useCallback(async (): Promise<void> => {
    if (mintingRef.current) return;
    mintingRef.current = true;
    setPhase('loading');
    setDevice(null);
    try {
      const replaces = codeRef.current;
      const res = await apiFetch(
        '/api/mobile/pair-code',
        replaces === null
          ? { method: 'POST' }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ replaces }),
            },
      );
      if (!mountedRef.current) return;
      if (!res.ok) {
        setPhase('error');
        return;
      }
      const body = (await res.json()) as { code: string; expires_at: string };
      if (!mountedRef.current) return;
      codeRef.current = body.code;
      const expiresAtMs = Date.parse(body.expires_at);
      setPairing({ code: body.code, expiresAtMs });
      setRemainingMs(expiresAtMs - Date.now());
      setPhase('waiting');
    } catch {
      if (mountedRef.current) setPhase('error');
    } finally {
      mintingRef.current = false;
    }
  }, []);

  // Open: seed the address and mint. Close: forget the code so a reopened
  // dialog starts fresh.
  useEffect(() => {
    if (!open) {
      revokeLiveCode();
      codeRef.current = null;
      setPairing(null);
      setQrDataUrl(null);
      setPhase('loading');
      setEditing(false);
      return;
    }
    setServerUrl(readStoredUrl() ?? window.location.origin);
    void mint();
  }, [open, mint, revokeLiveCode]);

  // Unmounted while open, or the page is hidden for good (tab closed, navigated away).
  useEffect(() => {
    window.addEventListener('pagehide', revokeLiveCode);
    return () => {
      window.removeEventListener('pagehide', revokeLiveCode);
      revokeLiveCode();
    };
  }, [revokeLiveCode]);

  // Live countdown; an unscanned code that runs out shows as expired.
  useEffect(() => {
    if (!open || pairing === null || phase !== 'waiting') return;
    function tick(): void {
      if (pairing === null) return;
      const left = pairing.expiresAtMs - Date.now();
      setRemainingMs(left);
      if (left <= 0) setPhase('expired');
    }
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [open, pairing, phase]);

  // Follow the code on the server while a phone may be using it. Skipped while
  // the tab is hidden; failures are ignored (the countdown still runs).
  useEffect(() => {
    if (!open || pairing === null || (phase !== 'waiting' && phase !== 'scanned')) return;
    let cancelled = false;
    async function poll(): Promise<void> {
      if (pairing === null || document.hidden) return;
      try {
        const res = await apiFetch('/api/mobile/pair-code/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: pairing.code }),
        });
        if (cancelled || !res.ok) return;
        const body = (await res.json()) as {
          status?: string;
          device?: string | null;
          reason?: string;
        };
        if (cancelled || codeRef.current !== pairing.code) return;
        if (body.status === 'scanned' || body.status === 'done') {
          setDevice(typeof body.device === 'string' ? body.device : null);
          setPhase(body.status);
        } else if (body.status === 'failed') {
          setDevice(typeof body.device === 'string' ? body.device : null);
          setFailReason(typeof body.reason === 'string' ? body.reason : 'error');
          setPhase('failed');
        } else if (body.status === 'expired') {
          setPhase('expired');
        }
      } catch {
        /* keep waiting */
      }
    }
    const id = window.setInterval(() => void poll(), STATUS_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [open, pairing, phase]);

  // Render the QR from the current address + code. Never mints.
  useEffect(() => {
    const normalized = normalizeServerUrl(serverUrl);
    if (pairing === null || normalized === null || phase === 'error') {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(buildPairLink(normalized, pairing.code), { margin: 2 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [serverUrl, pairing, phase]);

  const draftValid = normalizeServerUrl(draftUrl) !== null;
  const shownUrl = editing ? draftUrl : serverUrl;
  const isLocal = LOCAL_HOST.test(shownUrl.trim());
  const showDraftError = editing && draftTouched && !draftValid;

  function startEdit(): void {
    setDraftUrl(serverUrl);
    setDraftTouched(false);
    setEditing(true);
  }

  function applyDraft(): void {
    setDraftTouched(true);
    const normalized = normalizeServerUrl(draftUrl);
    if (normalized === null) return;
    setServerUrl(normalized);
    storeUrl(normalized);
    setEditing(false);
  }

  const done = phase === 'done';
  const minuteMs = Math.ceil(Math.max(0, remainingMs) / 60_000) * 60_000;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-[880px] flex-col gap-0 overflow-y-auto rounded-2xl border-border bg-card p-0">
        <div className="flex items-start gap-3.5 border-b border-border px-5 pb-4 pr-12 pt-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Smartphone className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="font-display text-[19px] font-semibold leading-tight text-foreground">
              bookkeeprr on your phone
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13.5px] text-muted-foreground">
              Read, listen and manage your library on the go. Install the app, then scan to sign in.
            </DialogDescription>
          </div>
        </div>

        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <section className="border-b border-border p-6 md:border-b-0 md:border-r">
            <StepHead n={1}>Get the app</StepHead>
            <p className="mt-2 text-[13.5px] text-muted-foreground">Free on iPhone and Android.</p>
            <div className="mt-4 flex flex-nowrap gap-2" data-testid="store-badges">
              <StoreBadge href={APP_STORE_URL} small="Download on the" big="App Store">
                <AppleMark />
              </StoreBadge>
              <StoreBadge href={PLAY_STORE_URL} small="Get it on" big="Google Play">
                <PlayMark />
              </StoreBadge>
            </div>
            <p className="mt-4 text-[12.5px] text-muted-foreground">
              Already have it? Go straight to step 2.
            </p>
          </section>

          <section className="p-6">
            <StepHead n={2}>Scan to sign in</StepHead>
            <p className="mt-2 text-[13.5px] text-muted-foreground">
              In the app, tap <span className="font-medium text-foreground">Scan QR code</span> and
              point your camera here.
            </p>

            <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <div className="relative size-[176px] shrink-0" data-testid="pair-qr">
                {done ? (
                  <div className="grid size-full place-items-center rounded-xl border border-border bg-[var(--color-elevated)] text-center">
                    <div>
                      <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--color-ok)] text-[var(--color-status-foreground)]">
                        <Check className="size-7" strokeWidth={3} aria-hidden />
                      </span>
                      <div className="mt-2 text-[13.5px] font-semibold text-foreground">
                        Signed in
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      className={cn(
                        'grid size-full place-items-center rounded-xl bg-[var(--color-qr-surface)]',
                        phase !== 'waiting' && qrDataUrl !== null && 'opacity-15 blur-[2px]',
                      )}
                    >
                      {qrDataUrl !== null ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qrDataUrl}
                          alt="Mobile sign-in QR code"
                          width={168}
                          height={168}
                        />
                      ) : (
                        <span className="px-2 text-center font-mono text-[10px] text-muted-foreground">
                          {phase === 'error' ? 'no code' : phase === 'loading' ? 'loading' : ''}
                        </span>
                      )}
                    </div>
                    {phase === 'scanned' && (
                      <div className="absolute inset-0 grid place-items-center text-center">
                        <div>
                          <span className="mx-auto mb-2 block size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                          <div className="text-[13px] font-semibold text-foreground">
                            Signing in...
                          </div>
                        </div>
                      </div>
                    )}
                    {(phase === 'expired' || phase === 'error' || phase === 'failed') && (
                      <div className="absolute inset-0 grid place-items-center text-center">
                        <div>
                          <div className="text-[13.5px] font-semibold text-foreground">
                            {phase === 'expired'
                              ? pairStatusCopy.expired
                              : phase === 'failed'
                                ? pairStatusCopy.failed
                                : 'No code'}
                          </div>
                          <button
                            type="button"
                            onClick={() => void mint()}
                            className="mt-2 h-8 rounded-lg bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground"
                          >
                            {phase === 'error' ? 'Try again' : 'New code'}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="min-w-0 flex-1 self-stretch text-[13.5px]">
                {(phase === 'waiting' || phase === 'loading') && (
                  <div>
                    <div className="flex items-baseline justify-between font-mono text-[12px] text-muted-foreground">
                      <span>Waiting for your phone</span>
                      <span className="tabular-nums text-foreground" data-testid="pair-countdown">
                        {formatCountdown(remainingMs)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear"
                        style={{
                          width: `${Math.max(0, Math.min(1, remainingMs / PAIR_CODE_TTL_MS)) * 100}%`,
                        }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                      <span>Works once, then a new code is needed.</span>
                      {phase === 'waiting' && (
                        <button
                          type="button"
                          onClick={() => void mint()}
                          title="Makes a new code and stops the current one working"
                          className="h-7 shrink-0 rounded-md px-2 text-[12px] font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
                        >
                          New code
                        </button>
                      )}
                    </div>
                    <span className="sr-only" aria-live="polite">
                      Code expires in about {formatCountdownLong(minuteMs)}
                    </span>
                  </div>
                )}
                {phase === 'scanned' && (
                  <div role="status">
                    <span className="font-semibold">{device ?? 'Your phone'}</span> scanned the
                    code. Finishing sign-in on the phone.
                  </div>
                )}
                {done && (
                  <div role="status">
                    <div>
                      <span className="font-semibold">{device ?? 'Your phone'}</span> is signed in.
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      Signing out in the app ends that sign-in.
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void mint()}
                        className="h-8 rounded-lg px-3 text-[12.5px] font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
                      >
                        Connect another
                      </button>
                    </div>
                  </div>
                )}
                {phase === 'failed' && (
                  <div role="alert" className="text-[var(--color-err)]">
                    <span className="font-semibold">{device ?? 'Your phone'}</span> scanned the
                    code, but was not signed in. {pairFailureCopy(failReason, 'the phone')}
                  </div>
                )}
                {phase === 'expired' && (
                  <div className="text-muted-foreground">{pairStatusCopy.expiredDetail}</div>
                )}
                {phase === 'error' && (
                  <div className="text-[var(--color-err)]">Could not create a sign-in code.</div>
                )}
              </div>
            </div>

            {!done && (
              <div className="mt-5">
                <div className="mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
                  Server address in the code
                </div>
                {editing ? (
                  <div>
                    <input
                      autoFocus
                      value={draftUrl}
                      onChange={(e) => {
                        setDraftUrl(e.target.value);
                        setDraftTouched(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') applyDraft();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditing(false);
                        }
                      }}
                      aria-label="Server address"
                      aria-invalid={showDraftError ? true : undefined}
                      spellCheck={false}
                      autoComplete="off"
                      className={cn(
                        'h-10 w-full min-w-0 rounded-lg border bg-[var(--color-sunken)] px-3 font-mono text-[13px] text-foreground outline-none focus:border-primary',
                        showDraftError ? 'border-[var(--color-err)]' : 'border-input',
                      )}
                    />
                    <div className="mt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!draftValid}
                        onClick={applyDraft}
                        className="h-8 rounded-lg bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-40"
                      >
                        Use this address
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="h-8 rounded-lg px-3 text-[12.5px] font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-10 items-center gap-2 rounded-lg border border-border bg-[var(--color-sunken)] pl-3 pr-1">
                    <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <code
                      className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground"
                      data-testid="pair-server-url"
                    >
                      {serverUrl}
                    </code>
                    <button
                      type="button"
                      onClick={startEdit}
                      aria-label="Change server address"
                      className="h-8 rounded-md px-2.5 text-[12.5px] font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground"
                    >
                      Change
                    </button>
                  </div>
                )}
                <div
                  data-testid="pair-url-hint"
                  className={cn(
                    'mt-1.5 text-[12px]',
                    showDraftError
                      ? 'text-[var(--color-err)]'
                      : isLocal
                        ? 'text-[var(--color-warn)]'
                        : 'text-muted-foreground',
                  )}
                >
                  {showDraftError
                    ? 'Enter a full address starting with http:// or https://'
                    : isLocal
                      ? "Your phone can't reach localhost. Use the address your phone would use, like your server's network name."
                      : 'Taken from this browser. Change it if your phone reaches the server another way, like over Tailscale.'}
                </div>
              </div>
            )}
          </section>
        </div>

        <div
          role="note"
          className="flex flex-wrap items-center gap-3 border-t border-border bg-[var(--color-elevated)] px-6 py-3.5"
        >
          <ShieldCheck className="size-4 shrink-0 text-[var(--color-warn)]" aria-hidden />
          <p className="min-w-0 flex-1 text-[12.5px] text-muted-foreground">
            Anyone who scans this code signs in as you. Only scan it with your own phone, and
            don&apos;t share screenshots of it.
          </p>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={cn(
              'h-8 rounded-lg px-3 text-[12.5px] font-semibold',
              done
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground',
            )}
          >
            {done ? 'Done' : 'Close'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StepHead({ n, children }: { n: number; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-6 place-items-center rounded-full bg-primary font-mono text-[12px] font-semibold text-primary-foreground">
        {n}
      </span>
      <h3 className="text-[15px] font-semibold text-foreground">{children}</h3>
    </div>
  );
}

/** Compact (40px) store badge: solid foreground chip with the real store mark. */
function StoreBadge({
  href,
  small,
  big,
  children,
}: {
  href: string;
  small: string;
  big: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${small} ${big}`}
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-foreground px-3 text-background transition hover:opacity-90"
    >
      {children}
      <span className="min-w-0 whitespace-nowrap leading-tight">
        <span className="block text-[9px] font-medium uppercase tracking-[0.04em] opacity-80">
          {small}
        </span>
        <span className="block text-[14px] font-semibold tracking-[-0.01em]">{big}</span>
      </span>
    </a>
  );
}

// Both marks are drawn with `currentColor` so they inherit the badge's text
// token. The marketing site renders Play in its brand colours; inside the app
// that would mean inline hex values, which the design system forbids.
function AppleMark(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.05 12.04c-.03-3.07 2.51-4.54 2.62-4.61-1.43-2.09-3.65-2.38-4.44-2.41-1.89-.19-3.69 1.11-4.65 1.11-.97 0-2.45-1.08-4.02-1.05-2.07.03-3.97 1.2-5.04 3.05-2.15 3.73-.55 9.24 1.54 12.27 1.04 1.48 2.27 3.14 3.88 3.08 1.56-.06 2.15-1.01 4.04-1.01s2.42 1.01 4.07.98c1.68-.03 2.74-1.5 3.77-3 1.19-1.72 1.68-3.39 1.71-3.48-.04-.02-3.28-1.26-3.31-4.93zM14.07 3.92c.85-1.03 1.43-2.47 1.27-3.92-1.23.05-2.71.81-3.59 1.83-.79.91-1.49 2.38-1.3 3.78 1.37.11 2.78-.7 3.62-1.69z" />
    </svg>
  );
}

function PlayMark(): React.JSX.Element {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M3.6 1.3c-.4.4-.6.9-.6 1.6v18.2c0 .7.2 1.3.6 1.6l.1.1 10.2-10.2v-.4L3.6 1.3z" />
      <path d="M17.3 15.6L14 12.3v-.4l3.3-3.3.1.1 4 2.3c1.1.6 1.1 1.7 0 2.3l-4 2.3z" />
      <path d="M17.4 15.5l-3.5-3.4L3.6 22.6c.4.4 1 .4 1.7.1l12.1-7.2z" />
      <path d="M17.4 8.5L5.3 1.4C4.6 1 4 1.1 3.6 1.5l10.3 10.3 3.5-3.3z" />
    </svg>
  );
}
